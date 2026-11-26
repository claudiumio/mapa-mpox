# Dados oficiais: SES-RJ e e-SUS Sinan

O [painel da SES-RJ](https://cisshiny.saude.rj.gov.br/mpox/) é a fonte preferencial
para os indicadores que publica no mesmo recorte. Um cron próprio, a cada três
horas, lê os cartões, a planilha municipal e os agregados dos gráficos após o painel
carregar. A publicação traz a data da fonte e compara os totais com o último
retrato íntegro da API pública do Sinan; não soma as duas contagens.

A publicação é atômica por ano. Dados incompletos, inválidos ou com data anterior
à publicação vigente não substituem o último retrato válido. O total estadual
vem do cartão oficial e o subtotal municipal vem da planilha por residência.
Quando os dois divergem, a diferença não é atribuída a um município. Gráficos
que não seguem o recorte anual ficam identificados como dados no recorte da
fonte. O Sinan continua disponível para recortes e indicadores sem dado estadual.

## API pública do e-SUS Sinan

A camada Sinan vem da API de Dados Abertos
do Ministério da Saúde, não de download de planilha, e tem um sincronizador próprio em
`worker/sinan.ts` (1.071 linhas — o maior arquivo do projeto).

```
GET https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox
    ?limit=1000&offset=<página>
```

## Por que uma varredura longa

A API entrega registros individuais de notificação, não agregados: são ~76 mil linhas nacionais
(`PAGINAS_APROX = 76`, `LIMITE_PAGINA = 1000`). O Worker tem teto de subrequests por invocação,
então cada execução lê **4 páginas** e guarda o progresso. A varredura completa fecha em ~19
invocações horárias.

O estado vive na linha única de `sinan_sync`:

| Campo | Papel |
|---|---|
| `passagem` | UUID da varredura corrente |
| `pagina` | offset da próxima leitura |
| `acumulado` | JSON por código de município de 6 dígitos |
| `por_ano`, `por_perfil` | acumuladores JSON por ano epidemiológico e por perfil |
| `notificacoes_rj`, `registros_lidos` | contadores da passagem |
| `tentativas`, `lacunas` | controle de falha |

Só registros do RJ são agregados; o resto serve para os totais nacionais que o painel exibe.

## Três guardas que existem por causa de incidente

1. **Trava de 240 s** (`TRAVA_SEGUNDOS`, `worker/sinan.ts:711`) na tabela `sinan_trava`. Sem ela,
   o cron horário e um `POST /api/sincronizar-sinan` simultâneos somaram a série duas vezes
   (2.061 → 4.238 confirmados), como registra o comentário de `migrations/0006_trava.sql`.
2. **Publicação atômica em tabelas `_nova`.** Durante a varredura, a série ficava zerada por ~19 h
   (`migrations/0007_serie_publicacao.sql`). Hoje os agregados são montados em
   `sinan_serie_nova`, `sinan_municipios_ano_nova`, `sinan_estado_ano_nova`, `sinan_perfil_nova` e
   trocados num único `env.DB.batch` no fechamento (`worker/sinan.ts:637`).
3. **Veto de encolhimento de 90%** (`FRACAO_MINIMA_PUBLICACAO = 0.9`, `worker/sinan.ts:411`). Se a
   passagem lê menos de 90% dos registros nacionais da anterior, o progresso é descartado
   (`DELETE FROM sinan_sync`) e o último dado íntegro continua publicado. Sem isso, uma origem
   truncada reescreveria o painel para baixo.

O fim da varredura é a página que volta **curta** (`< 1000`), não o número de páginas. Página com
erro **não avança** o ponteiro: incrementa `tentativas` e repete na invocação seguinte, porque
pular páginas publicou varredura incompleta no passado.

O transporte manda `Cache-Control: no-cache` em toda requisição: a CDN da origem já devolveu
página de offset errado a partir do cache.

## O que fica publicado

| Tabela | Grão | Usada em |
|---|---|---|
| `sinan_municipios` | município (92 linhas, inclusive zeros) | mapa, lista de municípios, indicadores |
| `sinan_estado` | linha única | cartões de estado, denominadores |
| `sinan_municipios_ano` | município + ano | drill-down recortado por ano |
| `sinan_estado_ano` | ano | série de anos disponíveis, estado por ano |
| `sinan_serie` | município + ano + semana | gráfico de tendência |
| `sinan_perfil` | município + ano + sexo + faixa | bloco "Perfil" |

Conferência de integridade no fechamento (`conferirIntegridade`, `worker/sinan.ts:688`) compara
soma da série, soma dos municípios e total do estado; divergência vai para o log, não derruba a
publicação.

## Semana epidemiológica

`worker/semana.ts` implementa a convenção do Sinan, **não** a ISO 8601:

- semana de **domingo a sábado**;
- a SE 1 é a semana que contém **4 de janeiro**;
- o ano epidemiológico é o da **quarta-feira** da semana — é esse dia que decide de que ano é a
  semana virada.

Para 2026, SE 1 vai de 04/01 a 10/01. A ISO começaria em 29/12/2025, jogando o domingo na semana
errada. O impacto é medido no código (`worker/sinan.ts:363`): 01 a 03/01/2026 pertencem à SE 53 de
2025, e usar ano civil dava 115 confirmados contra 112.

`scripts/verificar-semana.ts` (`pnpm test:semana`) confere a regra contra o calendário oficial
publicado pelo Sinan — 105 semanas, 735 dias, incluindo os casos de virada de ano.

## População

`worker/populacao.ts` traz a estimativa do IBGE (agregado 6579, variável 9324, referência 2021)
para os 92 municípios, somando 17.463.349 habitantes. Serve de denominador para incidência e
mortalidade por 100 mil; é persistida em `sinan_municipios.populacao` no fechamento da varredura.

Duas ressalvas: é estimativa de 2021, não o Censo 2022 — municípios de crescimento acelerado
(Maricá, Rio das Ostras, Itaboraí) tendem a ter denominador subestimado e taxa inflada; e não há
população por ano, então uma incidência de 2023 usa denominador de 2021.
