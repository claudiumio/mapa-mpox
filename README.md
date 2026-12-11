# Painel Mpox — Rio de Janeiro

[English version](README.en.md)

Painel de monitoramento de mpox nos 92 municípios fluminenses, publicado em
https://mpox.aeglelabs.dev. O número que aparece no mapa vem de três camadas de dado
coletadas automaticamente: o painel estadual da Secretaria de Estado de Saúde do Rio de
Janeiro (SES-RJ), os microdados do e-SUS Sinan do Ministério da Saúde e uma camada de
notícias auditadas. Nenhum número é digitado à mão.

## As três fontes de dado

```
Cron 17 */3h ─── notícias e boletins (8 das 22 fontes por rodada, ciclo de 15 h)
Cron 37 */3h ─── painel da SES-RJ (nova tentativa a cada 15 min quando a rodada falha)
Cron 5 * * * ─── e-SUS Sinan (4 páginas de 1.000 registros por hora)
                  D1 ──► API (/api/painel) ──► Painel (React + Leaflet + Recharts)
```

### SES-RJ, o retrato oficial do estado

O [painel da SES-RJ](https://cisshiny.saude.rj.gov.br/mpox/) publica os totais do ano, os
casos confirmados por município de residência, a série semanal por semana epidemiológica e
os perfis dos casos (faixa etária, raça/cor, orientação sexual, sintomas e clados). É a
fonte preferencial para todo indicador que ela publica no mesmo recorte.

A página não tem API. A cada três horas o Worker abre o painel num navegador e lê o que
qualquer visitante veria, sem recalcular nada. Antes de publicar, os totais precisam fechar
com as classificações (confirmados, descartados, prováveis e em investigação somam as
notificações, e óbitos não ultrapassam confirmados), cada município precisa existir na
malha do IBGE sem duplicata, com população e incidência coerentes, e o subtotal municipal
não pode passar do total estadual.

A publicação é atômica por ano. Retrato incompleto, inválido ou com data anterior ao
vigente não substitui o último retrato válido. A data da fonte aparece na tela. Quando o
total estadual e a soma dos municípios divergem, a diferença não é atribuída a nenhuma
cidade.

### e-SUS Sinan, os microdados federais

A API de dados abertos do Ministério da Saúde entrega notificações individuais de mpox, com
classificação final, evolução, internação e datas, e não aceita filtro por unidade da
federação. São cerca de 76 mil registros nacionais em 76 páginas de 1.000, e uma execução
do Worker não cabe baixar tudo de uma vez. Por isso a varredura é contínua: a cada hora o
sistema lê 4 páginas, agrega apenas os residentes do Rio de Janeiro e grava o progresso. A
passagem completa fecha em cerca de 19 horas e só então publica os totais, de uma vez.

Três guardas existem por causa de incidente. Uma trava de 240 segundos impede duas
varreduras simultâneas. Página com erro não avança o ponteiro, para uma varredura não ser
publicada incompleta. E uma passagem que lê menos de 90% dos registros nacionais da
anterior é descartada, para uma origem truncada não reescrever o painel para baixo.

O resultado são totais municipais inclusive para municípios sem caso, a série por semana
epidemiológica, os perfis e os indicadores de vigilância (encerramento, internação, UTI). O
Sinan assume sempre que a publicação estadual não cobre o recorte.

### Notícias e boletins, a camada auditada

São 22 fontes: buscas do Bing News RSS (estado, os 12 municípios mais populosos e os sites
oficiais da SES-RJ, do Ministério da Saúde, da Prefeitura do Rio e da Fiocruz), mais os
feeds diretos da Agência Brasil, do G1 Rio e do CONASS. Cada rodada lê 8 fontes e o ciclo
completo leva 15 horas. O Google News responde 503 aos IPs da Cloudflare, então o agregador
usado é o Bing News RSS.

A extração procura município, total, casos novos, suspeitos, natureza e escopo em cada
matéria. A heurística roda primeiro; quando ela não acha, um modelo de linguagem lê o
título e o resumo. Todo número extraído passa pela auditoria descrita abaixo.

Esta camada não é fonte oficial e não entra em total oficial. Ela fica na seção de
notícias, no tooltip do mapa e numa sobreposição opcional que o leitor liga quando quiser.

## O que o mapa mostra

Por padrão, cada município pinta os casos confirmados da publicação da SES-RJ quando ela
existe no ano escolhido. Sem publicação estadual no ano, a cor vem do e-SUS Sinan. Os
cartões municipais caem para o Sinan município a município.

Município fora da planilha estadual fica tracejado, sem cor de caso, mesmo que o Sinan
tenha casos para ele. Ausência de dado não é zero.

A camada opcional **Oficial + Notícias auditadas** vem desligada. Quando o leitor liga, os
sinais auditados entram no mapa e no panorama com rótulo e origem explícitos, usando
`MAX` para acumulados e somente incrementos publicados depois do último boletim oficial. No
cartão estadual com SES-RJ ativa, apenas deltas de municípios presentes na planilha entram,
para evitar dupla contagem com o resíduo estadual. Confirmados e suspeitos vivem em blocos
separados e nunca são somados um no outro.

## A auditoria de cada número

Cada número extraído de notícia passa por duas instâncias: um conjunto de regras
determinísticas, que barra o que é impossível, e um modelo de decisão, que verifica se o
trecho realmente afirma aquele total para aquele município. O resultado vira uma decisão
com veredito, confiança e motivo, gravada na tabela `decisoes` e exposta em
`/api/decisions`.

### Regras determinísticas

Rejeitam o que não pode ser verdade:

- total acima da população do município;
- total acima de 5 milhões de casos;
- matéria sobre dengue, zika, chikungunya, influenza, covid ou sarampo que não menciona
  mpox;
- texto sem total numérico.

Mandam para revisão o que pode estar certo, mas precisa de olho humano:

- número com formato de ano, entre 1990 e 2100;
- número que só aparece por extenso ou inferido, salvo caso único explícito ("confirma
  caso") e ordinais parciais ("primeiro caso"), que seguem para o modelo;
- número associado a doses de vacina, não a casos;
- título que cita ano diferente do ano da matéria;
- total abaixo da metade do maior já noticiado para o município, salvo quando o texto
  declara um recorte temporal explícito;
- número que parece casos novos quando se esperava o acumulado, ou o contrário.

Confirmam o caso esperado: total igual ao maior já registrado, que é como boletins
acumulados repetem o número.

### Modelo de decisão

O modelo lê título e trecho e responde se a matéria é sobre mpox, se o número aparece
associado a casos, se é o acumulado do município, se é do mesmo ano, se há atribuição a
órgão oficial e se o número é parcial ou acumulado. Ele só pode rebaixar a confiança ou
marcar para revisão. Nunca promove acima do que as regras permitem, para uma alucinação não
transformar dado ruim em dado confiável.

Uma notícia só entra na camada consolidada quando todas as condições valem: tem caso,
caso novo ou suspeito maior que zero; a decisão mais recente é `confirmada`; a confiança é
de pelo menos 0,7; e a ocorrência não foi marcada como `nao_confirmado` depois de 21 dias
na validação retrospectiva contra o dado oficial.

### A segunda opinião

A fila de `revisar` recebe uma segunda leitura de um modelo que não faz parte da cadeia do
juiz. Ela é gravada como uma linha nova, com escopo próprio e referência à decisão de
origem. A linha do juiz não é alterada, e nada é promovido ou rebaixado.

A segunda opinião nasce sempre em `revisar`, com confiança limitada a 0,5, e registra em
`concordaComJuiz` se o outro modelo corrobora a dúvida (`true`) ou diverge dela e sustenta
o número (`false`). Quem decide continua sendo o juiz e, depois dele, a revisão humana.
Cada rodada processa até 5 itens da fila, e um índice único impede a mesma segunda opinião
de ser gravada duas vezes pelos dois Workers que rodam o mesmo cron. Quando o juiz caiu no
modelo reserva, a linha registra que a segunda opinião não veio de um modelo independente.

## Regras de extração

Os dados reais expuseram armadilhas que o coletor trata explicitamente:

- **"Rio de Janeiro" é estado e capital.** O nome só é atribuído à capital quando nenhum
  outro município é citado e não há marcador de âmbito estadual ("estado soma", "todo o
  estado", "SES-RJ").
- **Totais regionais não pertencem a uma cidade.** "Niterói, São Gonçalo e Maricá somam 50
  casos" vira ocorrência estadual, não de São Gonçalo.
- **Número de casos não é idade nem ano.** "homem de 28 anos" e "2026" são descartados;
  "confirma caso" conta como 1.
- **Sufixo do veículo não é lugar.** "… - Diário de Petrópolis" não faz a matéria ser de
  Petrópolis.
- **Notícia de outro estado é descartada.** O título precisa citar o Rio ou um município
  fluminense.
- **Notícia não se soma entre jornais.** Na seção de notícias, cada município mostra o
  maior número noticiado, não a soma: boletins sucessivos repetem o acumulado.

## Limitações conhecidas

O que o painel não faz é parte da metodologia, não uma omissão.

- **Não há recorte por bairro.** Os microdados oficiais trazem apenas o município de
  residência.
- **Residência não é local de infecção.** Um caso notificado no Rio pode ter sido
  infectado em outro município ou em outro estado.
- **A planilha municipal da SES-RJ não cobre o estado inteiro.** Município fora dela
  aparece sem cor, e a diferença entre o total estadual e a soma municipal fica sem
  atribuição.
- **Subnotificação e atraso de digitação existem.** O painel reflete o que foi digitado no
  sistema oficial, não a ocorrência real.
- **A varredura do Sinan leva cerca de 19 horas.** Entre a publicação do Ministério e a
  atualização no painel há essa defasagem. Os microdados de origem são atualizados com
  periodicidade mensal.
- **A série é substituída a cada varredura.** O painel guarda o retrato mais recente, não
  um histórico de versões do mesmo dado.
- **O ano novo abre vazio.** O filtro padrão é o ano civil, e o recorte do ano só existe
  depois da primeira varredura completa publicada.
- **O ciclo de notícias leva 15 horas.** Um município do interior pode esperar o ciclo
  inteiro por uma matéria.
- **Incidência e mortalidade são brutas.** Não há ajuste por idade nem padronização, o que
  limita a comparação com coeficientes de publicações epidemiológicas.
- **Parte dos painéis do boletim é estática.** Grupos marcados como recorte da fonte não
  acompanham o filtro de ano.
- **Homônimos viram município errado.** "Niterói" também é bairro em Minas Gerais. Essas
  matérias podem aparecer em `/noticias`, mas com zero casos não mexem em número.
- **Nomes de município que são palavra comum**, como Carmo, Mendes, Areal, Valença,
  Cambuci e Natividade, viram município com uma única citação.
- **O título é a única porta do filtro do Rio.** Matéria cujo título omite o estado é
  descartada mesmo que a descrição cite um município fluminense.
- **O dedupe por título pode comer matéria distinta.** Duas manchetes reduzidas ao mesmo
  radical colidem no índice único e a segunda é descartada.
- **A maior parte das ocorrências não soma.** Na amostra de 26/11/2026, 79 de 106
  ocorrências tinham `casos = 0`. Elas existem como evidência e para o suspeito.
- **O Google News responde 503 aos IPs da Cloudflare**, por isso o agregador é o Bing News
  RSS. Os feeds diretos rodam sempre.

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

Crons declarados em `wrangler.jsonc`: `17 */3 * * *` (notícias), `37 */3 * * *`
(SES-RJ), `*/15 * * * *` (nova tentativa da SES-RJ quando a rodada falha) e
`5 * * * *` (Sinan, 4 páginas por invocação para poupar créditos do Workers).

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

A wiki em [`wiki/`](wiki/README.md) é a documentação de engenharia: arquitetura, as 22
fontes e o pipeline de extração, a sincronização oficial, o modelo de dados, a API, o
frontend, o runbook de operação e a lista de armadilhas conhecidas.

## Estrutura

```
worker/
  index.ts        Rotas, cron e orquestração da coleta
  coletor.ts      Fontes, parsing de RSS, extração de município/casos/tipo
  sinan.ts        Sincronização dos microdados do Ministério da Saúde
  ses-rj.ts       Leitura do painel estadual no navegador
  decisoes.ts     Regras determinísticas e modelo de decisão
  revisor.ts      Segunda opinião sobre a fila de revisão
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
