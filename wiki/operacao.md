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
| `pnpm test:saude` | roda o `pnpm saude` contra um painel falso e prova que progresso ausente logo após publicação aceita não é alarme |
| `pnpm db:migrate:local` | aplica migrations no D1 local |
| `pnpm deploy` | build + `wrangler deploy` |
| `pnpm auditar [url]` | auditoria de invariantes contra produção |
| `pnpm saude [url] [--json]` | vigília de produção por HTTP: 10 checagens, código 1 se alguma crítica falha |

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

## Saúde do painel (`pnpm saude`)

Vigília de produção sem credencial: nenhum token, nenhuma consulta ao D1, nenhum import do Worker.
Dois requests HTTP em paralelo, 15 s de espera em cada um, ~2,5 s no total. É o comando que a
vigília de 2 h roda — e o único critério dela é o código de saída.

```bash
pnpm saude                    # relatório legível, saída 0/1
pnpm saude --json             # o mesmo resultado como objeto
pnpm saude http://localhost:8787   # contra o `wrangler dev` local
```

A saída é uma linha por checagem, com o valor medido e o veredito:

```
saúde do painel — https://mpox.aeglelabs.dev
verificado em 2026-11-26T21:54:53.401Z

  OK       1. site         200 · 9,9 kB de HTML
  OK       2. api          200 · JSON · 9 chaves de contrato
  OK       3. municípios   92 municípios
  OK       4. coleta       coleta finalizada 21:19 UTC · 0,6 h atrás (limite 4 h)
  OK       5. ses-rj       SES-RJ conferida 21:37 UTC · 0,3 h atrás (limite 4 h) · retrato da fonte de 21/11, 11:00
  OK       6. sinan        Sinan atualizado 21:05 UTC · 0,8 h atrás (limite 3 h)
  OK       7. fontes       4 ok / 4 erro = 50,0% de erro (limite 50%)
  CRÍTICO  8. títulos      13 de 107 matérias com &#… (ex.: "Refor&#231;o e preven&#231;&#227;o: …")
  OK       9. coerência    totalCasos 427 · SES-RJ 450 confirmados

resultado: 8 ok, 1 crítica — há falha crítica (saída 1)
```

Com `--json` sai `{ url, verificadoEm, ok, codigoSaida, totais, checagens[] }`, cada checagem com
`id`, `nome`, `nivel` (`ok` | `aviso` | `critico` | `pulado`) e `medido`.

| # | Checagem | Mede | Falha quando |
|---|---|---|---|
| 1 | site | `GET /` — status, `content-type`, tamanho | não é 200 HTML ou tem ≤ 5 kB |
| 2 | api | `GET /api/painel` — status, JSON, chaves | não é 200, não é JSON ou falta chave do contrato |
| 3 | municípios | `listaMunicipios.length` | diferente de 92 |
| 4 | coleta | `ultimaExecucao.finalizada_em` — rodada aberta conta pelo `iniciada_em` | mais de 4 h, ou ausente |
| 5 | ses-rj | `sesRj.conferidoEm` | mais de 4 h, ou ausente |
| 6 | sinan | `oficial.progresso.atualizadoEm`, com `oficial.estado.concluidaEm` como respaldo | mais de 3 h, data ilegível, ou ausente com a última publicação aceita há mais de 48 h |
| 7 | publicação Sinan | `oficial.estado.concluidaEm` — data da última publicação **aceita** | sem camada oficial para o ano corrente, ou mais de 48 h |
| 8 | fontes | `fontes_erro / (fontes_ok + fontes_erro)` da última rodada | aviso acima de 50%; crítico se `fontes_ok === 0`; não verificado com rodada aberta |
| 9 | títulos | `ocorrencias[].titulo` com `&#` | qualquer ocorrência — defeito visível de dado |
| 10 | coerência | `totalCasos`, `sesRj.totais.confirmados` | `totalCasos` zerado, ou confirmados ausentes com `sesRj` presente |

Código de saída **0** quando tudo passa ou só há aviso; **1** quando qualquer checagem crítica
falha — inclusive quando a rede cai ou o site não responde, que é o pior caso: aí as checagens que
dependem de `/api/painel` saem como `PULADO`, e 1 e 2 já reprovam. O comando nunca imprime stack
trace: a mensagem diz qual endpoint falhou e o motivo (`fetch failed (ENOTFOUND)`, `sem resposta
em 15 s`, `GET / devolveu 503`).

### O que fazer quando falha

**1. site.** Produção fora do ar ou asset quebrado. Confira `curl -I https://mpox.aeglelabs.dev` e
o log do Worker. Se for logo depois de um deploy, volte para a versão anterior em Workers & Pages.

**2. api.** 500 significa que a cópia de 24 h do fallback também não respondeu; o corpo traz
`referencia`, o código de 8 caracteres que casa com o log da invocação. 429 é rate limit — improvavel
para uma requisição por rodada.

**3. municípios.** A lista só tem os 92 quando a malha e o D1 estão inteiros; menos que isso é
migration ou seed faltando, ou falha no meio da montagem da resposta.

**4. coleta.** O cron é `17 */3`. Cheque `execucoes` (com token) para ver se a rodada abriu e
não fechou. Duas linhas por tick eram o Worker duplicado `mapa-mpox`, apagado em 26/11/2026: daqui
em diante é uma linha por rodada.

A última linha de `execucoes` pode ser uma rodada **aberta**: `/api/painel` pega a mais recente por
`iniciada_em` sem filtrar status, e a linha nasce com `status='em_andamento'` e `finalizada_em`
nulo. Nesse caso a checagem 4 mede o frescor pelo `iniciada_em` ("rodada em andamento desde") e a
checagem 8 sai como `PULADO`, porque os contadores de fonte só são gravados no fim. Uma rodada que
fica aberta além do limite continua crítica: é aí que ela está travada de verdade.

**5. ses-rj.** O cron é `37 */3`. Quatro erros, quatro significados. `Painel SES-RJ não desenhou …` é
render incompleto (o Shiny desenha por socket), já repetido três vezes em sessão nova antes de sair.
`Sessão do painel SES-RJ caiu antes de desenhar e o socket do Shiny não voltou` é a queda do socket:
`$allowReconnect` é falso neste painel, então o cliente zera `$socket` no `onclose` e não recria
sozinho — a rodada chama `reconnect()` até três vezes antes de desistir, e cada queda recuperada
custa segundos em vez do prazo inteiro. `Layout do painel SES-RJ sem #…` é elemento que não existe
mais, e aí o HTML mudou de verdade — o extrator recusa a leitura em vez de adivinhar o número.
`Painel SES-RJ não respondeu à sondagem em … s` é a sondagem que não devolveu retrato nenhum:
leitura que falhou não é leitura, e sem nenhuma leitura o retrato não sai — antes ela era lida como
página pronta, que é o mesmo erro do socket morto um andar acima. Nos quatro casos a última
publicação válida continua no D1. Veja `sesRj.decisao` no payload.

A linha mede **duas** idades, e a diferença importa: `SES-RJ conferida … h atrás` é a última
conferência bem-sucedida (`ses_rj_publicacao.conferido_em`), e `retrato da fonte de …` é a data que
a própria SES-RJ publica (`atualizado_em`). O limite de 4 h vale para a conferência, não para o
retrato — a fonte publica quando quer, e em 27/11 ficou 6 h sem publicar nada: o alerta era de
conferência perdida, não de dado velho. Quando a rodada mais recente não fechou bem, a mesma linha
diz a hora e a etapa, com um resumo fixo por etapa (`rodada das 03:37 UTC falhou em coleta: o painel
da SES-RJ não abriu ou não desenhou os totais`) — `a rodada não terminou` quando a linha ficou
aberta, que é o caso da rodada morta pelo runtime.

O texto cru do erro **não** sai no `/api/painel`, que é público: ele fica em
`ses_rj_conferencia.mensagem`, onde nomeia seletor, URL e erro de D1 sem expor nada a visitante —
mesma regra que tirou o texto de erro de `execucoes`. Para ler a mensagem exata de uma falha,
consulte a tabela (`wrangler d1 execute mpox-rj --remote --command "SELECT … FROM ses_rj_conferencia
ORDER BY iniciada_em DESC LIMIT 5"`).

Toda rodada abre uma linha em `ses_rj_conferencia` (ano, início, fim, `status`, `etapa`,
`mensagem`, `publicado`) **antes** de coletar, com `status = 'em_andamento'`, e a fecha no fim;
`etapa` em `coleta`, `oficial`, `julgamento` ou `publicacao`. Isso é o que faz a rodada morta pelo
runtime — que nunca chega ao fim do `try` — deixar rastro e contar para o teto da janela. A falha é
registrada e engolida: quem decide nova tentativa é o cron de 15 min (`*/15 * * * *`), que só age
quando a última rodada da janela não terminou em sucesso, ela tem mais de 20 min e a janela ainda
tem orçamento — duas rodadas por janela, contadas por `iniciada_em`. Sem essas três condições ele
não abre sessão de Browser Run. Uma falha isolada, portanto, aparece em `ses_rj_conferencia` e é
tentada de novo dentro da mesma janela, em vez de esperar 3 h.

**6. sinan.** O cron é `5 * * * *`, quatro páginas por vez; a varredura completa leva ~19 h, então
3 h sem atualização é cron parado ou `sinan_trava` segurando (expira em 240 s). A API de Dados
Abertos do Ministério também cai sozinha de vez em quando.

**7. publicação Sinan.** A checagem 6 vigia a varredura em curso, que continua fresca mesmo quando
a guarda do Worker recusa toda publicação; esta vigia o que o painel mostra de fato. `sem camada
oficial publicada para o ano corrente` é a camada anual do Sinan ausente — o recorte padrão é o ano
corrente e, sem ela, o mapa usa a SES-RJ. Mais de 48 h desde a última publicação aceita é a guarda
de publicação do Worker recusando passagem atrás de passagem: procure `[publicacao] varredura
descartada` no log do Worker, que traz as contagens medidas e a faixa aceita (90%..110% do
publicado), e confira a fonte antes de mexer em `sinan_estado`. O limite é julgamento operacional —
uma varredura completa leva ~19 h, então 48 h cobre dois ciclos inteiros com folga.

**8. fontes.** `PULADO` é rodada de coleta em andamento, não falha — os contadores só existem no
fim da rodada, e a checagem 4 vigia o relógio. O Google News foi substituído pelo Bing News RSS por
devolver 503 sistemático aos IPs da Cloudflare; respostas HTML com HTTP 200 também são marcadas como
erro no resumo da coleta.
Acima de 50% de erro, veja quais fontes falharam em `execucoes.erro` (o texto do erro é interno e
não vai na resposta pública). Zero fonte ok é rede ou DNS do lado da Cloudflare.

**9. títulos.** Entidade HTML crua (`&#231;`) no título é defeito de dado, não de exibição: a
decodificação pertence ao parser, no ponto em que o título é gravado. O comando só acusa; corrigir
exige mexer no coletor e reprocessar as ocorrências antigas.

**10. coerência.** `totalCasos` é a soma da camada de notícias por município — zerado quer dizer que
a consolidação não rodou. `sesRj` sem `totais.confirmados` é publicação incompleta: compare com a
última linha válida de `ses_rj_publicacao`.

## Variáveis e segredos

| Nome | Onde | Para quê |
|---|---|---|
| `COLLECT_TOKEN` | segredo do Worker | habilita `/api/coletar`, `/api/sincronizar-sinan` e `/api/execucoes` |
| `JUIZ_API_KEY` | segredo do Worker | chave do catálogo externo; usada pelo juiz **e** pela extração por HTTP |
| `EXTRACAO_URL` | var/segredo | sobrescreve o endpoint de chat da extração |
| `JUIZ_URL`, `JUIZ_MODELO` | vars em `wrangler.jsonc` | endpoint e modelo do juiz por HTTP |
| `MODELO_EXTRACAO`, `MODELO_DECISAO` | vars em `wrangler.jsonc` | troca de modelo sem deploy de código |
| `POLITICA_INCREMENTOS` | var opcional no Worker | `somar_na_janela` (padrão, opção 2) ou `apenas_alerta` (fallback conservador, opção 1) |

Estado em 11/12/2026: `COLLECT_TOKEN` está configurado em produção desde 09/12/2026; as rotas
administrativas respondem 401 sem o cabeçalho `x-coletar-token`. O `JUIZ_API_KEY` estava
configurado em 26/11/2026, quando a última rodada teve extração por IA. Para trocar o token:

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
para publicar o último retrato válido da SES-RJ, e a 0013 cria `ses_rj_conferencia`,
o registro de cada rodada da conferência (ano, horário, etapa, mensagem). Não é
necessário configurar um segredo novo: o extrator usa a vinculação `SES_BROWSER`
(Cloudflare Browser Run). O cron SES-RJ roda às 00h37, 03h37, 06h37 etc. em UTC,
separado do Sinan e das notícias, e o cron de 15 min só tenta de novo quando a
rodada da janela falhou. Após o primeiro disparo, confira `sesRj.atualizadoEm`,
`sesRj.totais`, `sesRj.decisao` e `sesRj.conferencia` em `/api/painel`. Em caso de
falha, a linha de `ses_rj_conferencia` diz a etapa e a mensagem, e a última
publicação válida permanece no D1.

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
Os erros recorrentes: timeout pontual de RSS (como CONASS) ou bloqueio/HTML em agregador, e o painel da SES-RJ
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
