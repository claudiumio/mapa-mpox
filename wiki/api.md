# API

Todas as rotas vivem em `worker/index.ts`. Só `/api/*` chega ao Worker
(`run_worker_first` em `wrangler.jsonc`); qualquer outro caminho é servido pelos assets, com
fallback de SPA.

| Rota | Método | Auth | Limite |
|---|---|---|---|
| `/api/painel` | GET | pública | 120 req/min por IP, depois do cache |
| `/api/decisions` | GET | pública | 40 req/min |
| `/api/validacao` | GET | pública | 40 req/min |
| `/api/coletar` | POST | `x-coletar-token` | 6 req/min |
| `/api/sincronizar-sinan` | POST | `x-coletar-token` | 6 req/min |
| `/api/execucoes` | GET | `x-coletar-token` | sem contador |

Método errado devolve **405** com `Allow`. Caminho desconhecido sob `/api` devolve **404**
`{ "erro": "recurso não encontrado" }`. Não há CORS — a CSP do próprio painel fixa
`connect-src 'self'`.

## `GET /api/painel`

Parâmetros normalizados antes de virarem chave de cache:

- `municipio` — código IBGE; fora dos 92 válidos, o recorte vira estado inteiro.
- `ano` — `tudo` para o acumulado histórico, inteiro entre 2000 e ano corrente + 1; ausente ou
  inválido cai no **ano corrente**.

Resposta (campos principais):

| Campo | Origem |
|---|---|
| `totalCasos` | soma de `MAX(casos)` das notícias por município — **não** é confirmado oficial |
| `oficial.estado` | `sinan_estado_ano` (ou `sinan_estado` em `tudo`) |
| `oficial.perfil` | `sinan_perfil` |
| `oficial.progresso` | `sinan_sync.pagina` / `PAGINAS_APROX` |
| `serie`, `serieUltima` | `sinan_serie` da semana epidemiológica |
| `anos` | união dos anos de `sinan_estado_ano` e de `ses_rj_publicacao`, do mais recente ao mais antigo |
| `listaMunicipios` | os 92, com confirmados do ano escolhido |
| `noticias.confirmados/suspeitos` | camada consolidada da imprensa, ou o complemento manual |
| `estadualNoticiado`, `estadualSuspeitoNoticiado` | totais regionais noticiados, mostrados à part |
| `ocorrencias` | até 400 matérias, **sem recorte de ano** |
| `porMunicipio`, `porDia`, `porTipo` | agregados de notícia, sem recorte de ano |
| `ultimaExecucao`, `fontes`, `fontesPorRodada` | estado da coleta |
| `manual` | quando o complemento em arquivo está valendo: `em`, `ate`, `motivo` |

Cuidado ao consumir: `oficial`, `serie`, `listaMunicipios` e `noticias` respeitam `ano`;
`ocorrencias`, `porMunicipio`, `porDia`, `porTipo` e `totalCasos` são sempre globais. E `municipio`
não recorta o bloco `noticias`.

### Cache e fallback

Três cópias da mesma resposta:

1. **Cache API**, chave `${origin}/api/painel?<consulta normalizada>`, TTL **300 s**
   (`SEGUNDOS_CACHE_API`). Acerto não consome rate limit.
2. **Cópia de 24 h** em `${origin}/__ultimo-painel?<consulta>` — é o que responde quando qualquer
   etapa do caminho falha, com `X-Dados: ultimo-valido`.
3. **Navegador**: `Cache-Control: no-store`. Não é economia de banda, é correção: a borda da
   Cloudflare reescreve `max-age` curto para o Browser Cache TTL da zona (4 h) e o painel chegou a
   servir 7.663 notificações quando o banco já tinha 7.898.

Sem cópia de 24 h disponível, a falha vira **500** com `{ erro, referencia }`, onde `referencia` é
um código de 8 caracteres que aparece no log do Worker.

### Complemento manual

`public/sobrescrito-manual.json` é um override estático, lido via `env.ASSETS`, que **substitui**
o bloco `noticias` inteiro e injeta `perfil` em `oficial` enquanto `validoAte` não vence. Nasceu
para os períodos em que a escrita no D1 está com a cota esgotada (não há escrita nenhuma nesse
caminho). O arquivo é gerado por `scripts/gerar-override.mjs` e expira sozinho: passada a data, o
Worker o ignora sem erro e volta ao banco. Ele não é publicado no bundle normal — só existe em
`public/` durante uma emergência de cota.

## `GET /api/decisions`

`?limite` é arredondado para múltiplo de 20 e preso entre 20 e 60 — o arredondamento limita o
número de entradas de cache. Resposta `{ itens, resumo }`, com `resumo.total`, contagem por
veredito e `confiancaMedia`. Cache público de 300 s com `stale-while-revalidate=300`.

Cada item traz `veredito`, `confianca`, `motivo`, `modelo` (`regras`, um nome de LLM, ou
`insercao_manual_ses_rj`), `referencia` e o `dados` que sustentou a decisão. Decisão de `coleta`
sai com `dados: null`: aquele bloco é diagnóstico interno do coletor e a rota é pública. O painel
da confiança usa só veredito, motivo e data para essas.

Os itens são a janela recente (`limite` decisões de ocorrência) **mais** as decisões vigentes em
`revisar`, até 40, mesmo as antigas: sem isso a segunda opinião de uma matéria que saiu da janela
desaparecia da trilha. `confirmada` e `rejeitada` antigas continuam fora. O resumo não muda, e
nenhuma dessas linhas entra em portão de publicação.

Item de origem com segunda opinião traz `revisao`: `veredito`, `confianca` (teto 0,5), `motivo`,
`modelo` (`revisor+@cf/cloudflare/clef-flash`), `dados` e `criadaEm`. Em `dados`, `revisadoDe` é o
id da decisão revisada e `concordaComJuiz` diz se o outro modelo corrobora a dúvida ou diverge
dela.

## `GET /api/validacao`

Resumo da validação retrospectiva dos sinais precoces detectados pela imprensa contra as
atualizações subsequentes de SES-RJ / e-SUS Sinan (`worker/validacao.ts`). Devolve contagem
global e quebrada por `tipo_sinal` (`acumulado` vs. `incremento`), precisão (PPV),
`leadTimeMedioDias` e os 30 itens mais recentes de `sinais_validacao`. Cache público de 300 s
com `stale-while-revalidate=300`.

## `POST /api/coletar`

Dispara uma rodada de notícias fora do cron. Exige `x-coletar-token` igual a `COLLECT_TOKEN`
(comparação em tempo constante). Sem o segredo configurado, a rota devolve **403**
`{ "erro": "Recurso desabilitado: defina o segredo COLLECT_TOKEN …" }` — não é degradação, é o
desenho: sem token, a rota não existe.

Devolve `{ execucaoId, fontes[], itensLidos, itensRelevantes, itensNovos, decisoes }`.

## `POST /api/sincronizar-sinan`

Corpo opcional `{ "paginas": n }`, preso entre 1 e 12. Roda a sincronização oficial antecipada e
devolve `{ resultados: [...] }` com o resultado de cada página. Respeita a trava de 240 s: se a
varredura do cron está em curso, responde sem fazer nada.

## `GET /api/execucoes`

As 20 últimas linhas de `execucoes`, só campos de estado (sem texto de erro de fonte, sem URL
interna — a versão pública antiga vazava isso). Token obrigatório.

## Cabeçalhos de segurança

Aplicados a toda resposta, inclusive assets e respostas vindas de cache (`comSeguranca`,
`worker/seguranca.ts:38`):

- CSP `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` (Leaflet aplica
  estilo inline), `img-src` liberando só os tiles do OpenStreetMap, `connect-src 'self'`,
  `frame-ancestors 'none'`;
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`;
- `Permissions-Policy` fechando geolocalização, microfone, câmera e pagamento;
- `Strict-Transport-Security: max-age=15552000; includeSubDomains`.

## Rate limit

Janela fixa por `ip|rota|janela`, contada em D1. O IP vem de `CF-Connecting-IP`; ausente, todas as
requisições caem no mesmo balde `desconhecido`. Estouro devolve **429** com `Retry-After`, que o
frontend respeita (ver [frontend.md](frontend.md)).

Efeito colateral que importa quando a cota de escrita aperta: cada requisição não cacheada de
`/api/painel` **escreve** no D1 para contar o próprio limite.
