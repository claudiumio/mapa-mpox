# Operação

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm dev` | Vite em modo desenvolvimento (só frontend, sem Worker nem API) |
| `pnpm dev:worker` | `wrangler dev` local com D1, assets e API |
| `pnpm build` | gera `./dist` |
| `pnpm preview` | build + `wrangler dev` |
| `pnpm typecheck` | `tsc --noEmit` sobre `src`, `worker` e `scripts` |
| `pnpm test:semana` | confere a regra de semana epidemiológica contra o calendário oficial |
| `pnpm test:fallback` | prova que o painel serve a cópia de 24 h quando o D1 falha |
| `pnpm test:entidades` | prova que entidade HTML de feed sai decodificada do parser até a tela |
| `pnpm test:extracao` | prova, com títulos reais, que a extração lê a contagem e devolve zero sem contagem |
| `pnpm db:migrate:local` | aplica migrations no D1 local |
| `pnpm deploy` | build + `wrangler deploy` |
| `pnpm auditar [url]` | auditoria de invariantes contra produção |

Não existe CI: nenhum desses gates roda sozinho. `typecheck`, `build` e os `test:*` são os que
valem antes de qualquer merge; `auditar` só faz sentido depois de um deploy.

## Scripts de manutenção

| Script | Quando usar |
|---|---|
| `scripts/auditar-painel.ts` | depois de deploy; 14 grupos de invariantes (soma municípios = estado, série = estado, semana 1…53, `serieUltima` coerente, drill-down fechando, rotas administrativas recusando) |
| `scripts/conferir-2026.ts` | reconta os confirmados direto da API do Ministério e compara semana a semana com o painel |
| `scripts/gerar-override.mjs` | gera `public/sobrescrito-manual.json` só por leitura, quando a escrita no D1 está bloqueada por cota |
| `scripts/backfill-natureza.ts` | preenche `natureza` de ocorrências antigas — **escreve em produção** |
| `scripts/backfill-entidades.ts` | decodifica entidades em `titulo`/`trecho` e regrava `titulo_chave`; ensaio por padrão, escreve com `--aplicar` — **escreve em produção** |
| `scripts/verificar-semana.ts` | gate da regra de semana (usado por `test:semana`) |
| `scripts/verificar-fallback.ts` | gate do fallback de 24 h |
| `scripts/resolvedor.mjs` | hook ESM que resolve imports sem extensão do Worker no Node |
| `scripts/tabela-oficial.ts` | calendário oficial de semanas, fonte de verdade do teste |

## Variáveis e segredos

| Nome | Onde | Para quê |
|---|---|---|
| `COLLECT_TOKEN` | segredo do Worker | habilita `/api/coletar`, `/api/sincronizar-sinan` e `/api/execucoes` |
| `JUIZ_API_KEY` | segredo do Worker | chave do catálogo externo; usada pelo juiz **e** pela extração por HTTP |
| `EXTRACAO_URL` | var/segredo | sobrescreve o endpoint de chat da extração |
| `JUIZ_URL`, `JUIZ_MODELO` | vars em `wrangler.jsonc` | endpoint e modelo do juiz por HTTP |
| `MODELO_EXTRACAO`, `MODELO_DECISAO` | vars em `wrangler.jsonc` | troca de modelo sem deploy de código |

Estado verificado em 26/11/2026: `COLLECT_TOKEN` **não** está configurado em produção (as rotas
administrativas respondem 403); `JUIZ_API_KEY` está, porque houve extração por IA na última
rodada. Para habilitar coleta sob demanda:

```bash
pnpm exec wrangler secret put COLLECT_TOKEN
```

## Deploy

```bash
git pull
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test:semana && pnpm test:entidades && pnpm test:extracao
pnpm exec wrangler d1 migrations apply mpox-rj --remote
pnpm deploy
pnpm auditar
```

Ordem importa: migration antes do deploy. A migração 0012 cria a tabela usada
para publicar o último retrato válido da SES-RJ. Não é necessário configurar
um segredo novo: o extrator usa a vinculação `SES_BROWSER` (Cloudflare Browser Run).
O cron SES-RJ roda às 00h37, 03h37, 06h37 etc. em UTC, separado do Sinan e das
notícias. Após o primeiro disparo, confira `sesRj.atualizadoEm`, `sesRj.totais`
e `sesRj.decisao` em `/api/painel`. Em caso de falha, os logs do cron mostram o
erro e a última publicação válida permanece no D1.

## Ambiente Capy (máquinas do projeto)

O projeto tem Setup de máquina configurado (versão 4, tamanho **small**), com snapshot já gerado:

- **initialize** — `pnpm install --frozen-lockfile`, carimbo dos inputs de instalação em
  `node_modules/.capy-install-stamp`, `pnpm build` e migrations locais.
- **refresh** — reinstala só quando `package.json`, `pnpm-lock.yaml` ou `pnpm-workspace.yaml`
  mudam; depois rebuild e migrations.
- **startup `painel`** — `wrangler dev --local --port 8787`, servindo painel e API na mesma porta.
- **comandos** — `typecheck`, `build`, `test:semana`, `test:fallback`, `db:migrate:local`.

Notas de ambiente: `pnpm-workspace.yaml` declara `allowBuilds` para `esbuild` e `workerd` (o
placeholder antigo quebrava instalação limpa); sem `--local`, `wrangler dev` tenta proxy remoto por
causa do binding `AI` e exige `CLOUDFLARE_API_TOKEN`; o binding `AI` não funciona em modo local.

## Runbook

**"O painel não muda de número."**
Olhe `oficial.progresso` no payload: se `pagina` está subindo, a varredura está em curso e a série
só é publicada no fim (~19 h). Se `pagina` está travada na mesma posição, há uma linha em
`sinan_trava` segurando a varredura — ela expira em 240 s.

**"A coleta não traz item novo."**
`ultimaExecucao` mostra `fontes_ok` e `fontes_erro`. O texto do erro não vai mais na resposta
pública: ele fica em `execucoes.erro` no D1 e no log da invocação (`[coleta] fonte <id> falhou`).
Os erros recorrentes: Google News devolvendo 503 para IPs da Cloudflare, e o painel da SES-RJ
recebido pela metade — o app Shiny desenha os totais por socket depois do `load`, e a leitura
recusa a página incompleta em vez de adivinhar o número. A coleta recarrega em sessão nova até
três vezes, com espera de 4 s e 12 s (`worker/ses-rj.ts`, classe `PainelIncompleto`); falha que não
é de render sobe na primeira tentativa, e o diagnóstico separa as duas: elemento ausente é layout
alterado (`Layout do painel SES-RJ sem #…`), elemento presente sem valor é render incompleto. Se as
três falharem, o retrato vigente permanece: a publicação nunca desce.

**"Apareceu caso em município errado."**
Confira o título em `/api/painel` → `ocorrencias`. Homônimos (o bairro Niterói de Divinópolis/MG)
e nomes que são palavra comum (Carmo, Mendes, Valença) são a causa. O número só entra no mapa se a
decisão for `confirmada` com confiança ≥ 0,7 e `casos > 0`.

**"A cota de escrita do D1 estourou."**
O remédio é um arquivo estático que substitui a camada de notícias e o perfil enquanto a escrita
está bloqueada. Ele **não** fica no repositório em regime normal: gerado para a emergência,
removido quando ela passa.

1. `node scripts/gerar-override.mjs` — grava `public/sobrescrito-manual.json` só com leitura.
   Prazo padrão de 48 h; para outro prazo, `VALIDO_ATE=<ISO-8601>` no ambiente. O script recusa
   data no passado, porque o Worker ignora arquivo vencido em silêncio (`worker/index.ts:1065`).
   `ANO` escolhe o recorte e o padrão é o ano corrente.
2. Confira `validoAte` no JSON gerado **antes** do deploy.
3. `pnpm deploy`, com o arquivo ainda não versionado ou versionado junto — o Worker só o lê se
   estiver em `public/` no bundle publicado.
4. Quando a escrita voltar, apague `public/sobrescrito-manual.json` e faça deploy. Se não apagar,
   ele expira sozinho na data gravada e o Worker volta ao banco; o risco de deixar é cada deploy
   republicar um retrato antigo do noticiário até lá.

**"O painel abriu vazio no começo do ano."**
O ano padrão é o civil corrente e `sinan_estado_ano` desse ano não existe até a primeira varredura
completa publicar. Até lá, `oficial.estado` vem `null` e as páginas mostram zero.

**"A série dobrou."**
Já aconteceu com cron e sincronização simultâneos. A trava de 240 s existe para isso; se houver
suspeita de número dobrado, compare `sinan_estado.confirmados` com a soma de `sinan_serie` via
`pnpm auditar`.

## Pendências conhecidas do repositório

- `pnpm test:fallback` imprime o OK e sai com código 1: a promessa de `waitUntil` que falha com o
  D1 simulado vira rejeição não tratada depois que o script termina. O teste valida o
  comportamento, mas não serve como gate de exit code.
- Não há CI (`.github/` ausente), então nada disso roda automaticamente em PR.
- `README.md` e a página `/metodologia` ainda repetem dois números antigos (fontes por rodada e
  intervalo de atualização); a wiki é a fonte atualizada.
