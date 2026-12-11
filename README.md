# Painel Mpox — Rio de Janeiro

Painel de monitoramento de mpox nos 92 municípios fluminenses. Mapa coroplético e dashboard
alimentados **exclusivamente por coleta automática** de notícias e boletins — não há lançamento
manual de dados.

## Como funciona

```
Cron */3h ─ coleta de notícias
  22 fontes: Bing News RSS (estado, municípios e sites oficiais), Agência Brasil,
  G1 Rio e CONASS · filtra mpox + RJ · extrai município/casos/tipo
  (modelo de IA quando a heurística não acha) · grava no D1 sem duplicar

Cron */3h (minuto 37) ─ coleta do painel da SES-RJ (cisshiny.saude.rj.gov.br/mpox)
  abre a página num navegador e lê totais, série, perfis e a planilha municipal
  · valida tudo · publica no D1 só se for mais recente que a publicação vigente

Cron horária → sincronização oficial (e-SUS Sinan / Ministério da Saúde)
  4 páginas da API apidadosabertos.saude.gov.br por invocação,
  agregando os residentes do RJ; varredura completa (~76 páginas)
  fecha sozinha em cerca de um dia e recomeça

D1 ──► API (/api/painel) ──► Painel (React + Leaflet + Recharts, atualiza a cada 3 min)
```

No mapa, cada município mostra por padrão os casos confirmados da publicação estadual da
**SES-RJ** quando ela existe no ano escolhido; município fora da planilha estadual
fica tracejado, sem cor de caso — mesmo que o Sinan tenha casos, ausência de dado
não é zero. Sem publicação estadual no ano, a cor vem do e-SUS Sinan. Já os
cartões municipais caem para o Sinan município a município. Notícias auditadas ficam
na seção própria, no tooltip e podem ser sobrepostas via seletor **Oficial + Notícias auditadas**
(desligado por padrão), usando `MAX` para acumulados e somente incrementos posteriores ao
último boletim oficial (no cartão estadual com SES-RJ ativa, apenas deltas de municípios da
planilha entram para evitar dupla contagem).

## Regras de extração

Os dados reais expuseram armadilhas que o coletor trata explicitamente:

- **"Rio de Janeiro" é estado e capital.** O nome só é atribuído à capital quando nenhum outro
  município é citado e não há marcador de âmbito estadual ("estado soma", "todo o estado", "SES-RJ").
- **Totais regionais não pertencem a uma cidade.** "Niterói, São Gonçalo e Maricá somam 50 casos"
  vira ocorrência estadual, não de São Gonçalo.
- **Número de casos não é idade nem ano.** "homem de 28 anos" e "2026" são descartados; "confirma
  caso" conta como 1.
- **Sufixo do veículo não é lugar.** "… - Diário de Petrópolis" não faz a matéria ser de Petrópolis.
- **Notícia de outro estado é descartada.** O título precisa citar o Rio ou um município fluminense.

Na seção de notícias, cada município mostra o **maior** número noticiado, não a soma: boletins
sucessivos repetem o acumulado, e somar multiplicaria os mesmos casos.

## Rodando localmente

```bash
pnpm install
pnpm build
npx wrangler d1 migrations apply mpox-rj --local
npx wrangler dev --port 8787
```

Crie `.dev.vars` com uma linha `COLLECT_TOKEN=<valor>` para disparar a coleta sob
demanda. O arquivo é ignorado pelo git.

```bash
cabecalho="x-coletar-token: ${COLLECT_TOKEN}"
curl -X POST http://localhost:8787/api/coletar -H "$cabecalho"
```

O token nunca vai no comando, no código ou no repositório: em produção ele é
segredo do Worker (`wrangler secret put`), e localmente mora no `.dev.vars` que o
git ignora.

## Deploy

```bash
npx wrangler login
npx wrangler d1 create mpox-rj            # copie o database_id para wrangler.jsonc
npx wrangler d1 migrations apply mpox-rj --remote
npx wrangler secret put COLLECT_TOKEN     # protege a coleta sob demanda
pnpm deploy
```

Crons declarados em `wrangler.jsonc`: `17 */3 * * *` (notícias) e `5 * * * *`
(SINAN, 4 páginas por invocação para poupar créditos do Workers).

Observação: o Google News passou a responder 503 aos IPs do Cloudflare, então as
consultas de agregador usam Bing News RSS. Os feeds diretos (Agência Brasil, G1,
CONASS) rodam sempre; o cron tenta o agregador a cada 3 horas com backoff e
valida que o corpo retornado é XML RSS/Atom.

## API

| Método | Rota            | Descrição                                                      |
| ------ | --------------- | -------------------------------------------------------------- |
| GET    | `/api/painel`   | Agregados, ocorrências, status da última coleta e fontes        |
| GET    | `/api/decisions`| Trilha de auditoria dos números: veredito, confiança e motivo   |
| GET    | `/api/validacao`| Validação retrospectiva dos sinais da imprensa vs. dado oficial |
| GET    | `/api/execucoes`| Histórico das 20 últimas rodadas do coletor (token)             |
| POST   | `/api/coletar`  | Dispara uma coleta de notícias agora (token)                    |
| POST   | `/api/sincronizar-sinan` | Adianta a sincronização oficial (token, até 12 páginas) |

## Documentação

A wiki em [`wiki/`](wiki/README.md) é a documentação de engenharia: arquitetura, as 22 fontes e o
pipeline de extração, a sincronização oficial, o modelo de dados, a API, o frontend, o runbook de
operação e a lista de armadilhas conhecidas.

## Estrutura

```
worker/
  index.ts        Rotas, cron e orquestração da coleta
  coletor.ts      Fontes, parsing de RSS, extração de município/casos/tipo
  municipios.ts   92 municípios do IBGE + reconhecimento de nomes no texto
  tipos.ts        Tipos compartilhados
migrations/       Schema do D1
src/              Frontend (React + Vite + TypeScript)
public/           Malha municipal (GeoJSON do IBGE)
```

## Licenças e créditos

- **Código sob Apache-2.0** ([LICENSE](LICENSE)). A licença exige manter o aviso de copyright e o
  arquivo `NOTICE`, quando houver.
- **Textos e wiki sob [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**, com atribuição
  a este repositório.
- **Dados exibidos** vêm do painel da SES-RJ e do e-SUS Sinan (Ministério da Saúde), com atribuição
  aos produtores. Este repositório não é serviço oficial de nenhum dos dois.
- **Malha municipal** em [`public/rj-municipios.geojson`](public/rj-municipios.geojson): IBGE,
  malha territorial municipal.
- **Tiles do mapa** vêm de `tile.openstreetmap.org`, com a atribuição do OpenStreetMap que aparece
  no mapa ([MapaRJ.tsx](src/components/MapaRJ.tsx#L489)). O uso segue a
  [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) da OpenStreetMap
  Foundation.
- **Fontes** Inter e Source Serif 4 são instaladas via [Fontsource](https://fontsource.org/), sob
  SIL Open Font License 1.1.
- As demais dependências seguem as licenças registradas no `pnpm-lock.yaml`.

## Como citar

Use o [`CITATION.cff`](CITATION.cff), que o GitHub lê para montar a citação. Em texto:

ROCHA JUNIOR, Claudio. Painel Mpox — Rio de Janeiro. 2026. Disponível em
https://mpox.aeglelabs.dev.
