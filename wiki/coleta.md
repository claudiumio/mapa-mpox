# Coleta de notícias

O pipeline que transforma RSS em ocorrência com município, número e veredito. Código principal em
`worker/coletor.ts` (extração) e `worker/index.ts` (orquestração, HTTP e gravação).

## As 22 fontes

`listarFontes()` (`worker/coletor.ts`) monta 10 fontes fixas mais 12 consultas por município.

| Tipo | Quantas | O que cobre |
|---|---|---|
| RSS direto | 3 | Agência Brasil (Saúde), G1 Rio, CONASS |
| Bing News | 19 | 7 consultas temáticas + 12 municipais |

Consultas temáticas no Bing News RSS: estado (`Rio de Janeiro`), Brasil, grafia antiga
(`"varíola dos macacos"`), SES-RJ, Ministério da Saúde, Prefeitura do Rio e Fiocruz — as quatro
últimas por `site:`.

Consultas municipais: `bing-<código IBGE>`, restritas aos **12 primeiros** de
`MUNICIPIOS_PRIORITARIOS` (`worker/municipios.ts:381`): Rio, São Gonçalo, Duque de Caxias, Nova
Iguaçu, Niterói, Belford Roxo, Campos, São João de Meriti, Petrópolis, Volta Redonda, Magé e
Itaboraí. Macaé, Cabo Frio, Nova Friburgo, Barra Mansa, Angra, Maricá, Mesquita e Nilópolis
aparecem só quando a matéria chega por outra via.

O Google News RSS passou a devolver HTTP 503 sistematicamente para os IPs de saída da Cloudflare,
por isso todas as buscas de agregador migraram para o Bing News RSS. O parser desembrulha o
redirecionamento `apiclick.aspx` para gravar a URL canônica do veículo, lê `<News:Source>` como
nome da fonte, e `lerFonte` rejeita respostas HTTP 200 que não sejam XML RSS/Atom (como páginas de
captcha ou HTML de busca).

## Rotação

`fontesDaRodada()` (`worker/index.ts:76`):

- sempre: as 3 RSS + a primeira agregada (Bing estado) = 4 fontes;
- mais 4 agregadas rotativas, escolhidas por `Math.floor(agora / 3 h) % 5`.

São **8 fontes por rodada**, 8 rodadas por dia, ciclo completo em **5 rodadas = 15 horas**
(`FONTES_POR_RODADA = 10`, `AGREGADAS_POR_RODADA = 5`, `worker/index.ts:64-68`). Não há cursor no
banco: a rotação é derivada do relógio, e a idempotência vem de `ON CONFLICT DO NOTHING`.

Cada fetch tem `AbortSignal.timeout(12 s)` e `User-Agent: PainelMpoxRJ/1.0`. Status 429/503 são
repetidos até 2 vezes com espera de 3 s e 6 s (`worker/index.ts:109`). Falha de fonte vira
`erro` no resumo da rodada, nunca exceção da rodada. Entre fontes há 600 ms de pausa.

## Parsing

`interpretarFeed()` (`worker/coletor.ts:149`) não usa biblioteca: recorta `<item>`/`<entry>` por
regex, extrai título, link, descrição, data e veículo, e limpa HTML/CDATA/entidades. Item sem
título ou sem link é descartado; data inválida vira `publicadoEm: null`.

Entidade HTML é decodificada em `src/entidades.ts` (`decodificarEntidades`), usada pelo coletor e
pelo front: decimais (`&#231;`), hexadecimais (`&#xE7;`) e as nomeadas latinas e tipográficas
(`&ccedil;`, `&atilde;`, `&ldquo;`). A decodificação vem **antes** da remoção de tags, porque o
agregador escapa a própria marcação (`&lt;a href="…"&gt;`): só depois de decodificar o link vira
tag e pode ser removido. Entidade desconhecida fica como veio. Como a chave de deduplicação
(`titulo_chave`) nasce do título já limpo, título gravado sujo antes desta correção precisou de
`scripts/backfill-entidades.ts` — sem ele, a mesma matéria voltaria como nova.

## Filtros de relevância

Dois cortes, aplicados em pontos diferentes:

1. **É sobre mpox?** — `ehSobreMpox` testa os quatro termos (`mpox`, `varíola dos macacos`,
   `monkeypox`, `varíola símia`) sobre **título + descrição**.
2. **É do Rio?** — `ehDoRio` (`worker/coletor.ts:194`) testa **só o título**: aceita `rio de
   janeiro`, `rj`, `fluminense`, `carioca`, `niteroi` ou qualquer município fluminense citado.

A assimetria é intencional (barra noticiário nacional), mas é um ponto cego: matéria cujo título
omite o estado e cuja descrição cita um município fluminense é descartada.

## Atribuição de município

`acharMunicipio()` (`worker/municipios.ts:515`) normaliza o texto (sem acento, minúsculas) e
testa os 91 municípios não-capitais por fronteira de palavra, do nome mais longo para o mais
curto, para que "Rio das Ostras" não seja lido como "Rio". Regras, nesta ordem:

1. Qualquer um dos 12 `MARCADORES_ESTADO` (`estado soma`, `no estado`, `todo o estado`, `ses-rj`,
   `municípios fluminenses`, …) → **estadual**.
2. Mais de um município citado → **estadual** (total regional não pertence a uma cidade).
3. Exatamente um município citado → **municipal**.
4. Só "Rio de Janeiro", sem outro município e sem marcador → **municipal na capital**.
5. Nada citado → **estadual** com `citados: 0`.

Nomes que também são palavras comuns (`Carmo`, `Mendes`, `Areal`, `Valença`, `Cambuci`) e
homônimos de bairros de outros estados são a fonte de erro conhecida: em 26/11/2026 havia duas
matérias sobre o bairro Niterói em **Divinópolis (MG)** atribuídas a Niterói/RJ. Ambas tinham
`casos = 0`, então não alteraram número publicado — mas aparecem na lista de notícias.

## Extração de números

| Função | O que lê | Guardas |
|---|---|---|
| `extrairNovos` | "N novos casos", "N casos novos", "casos novos … N", "primeiro caso", "1º caso" | dígito ou número por extenso até vinte |
| `extrairCasos` | confirmados/notificados/registrados, `N confirmações`, verbos (`soma`, `totaliza`, `chega a`), `N casos` (aceita `-` de título em slug), `N registra casos` | rejeita `n < 1`, `n > 50000`, anos 1900–2100, sufixos `anos`, `meses`, `dias`, `%`, `mil`, `mortes`, `óbitos` |
| `extrairSuspeitos` | 5 padrões de suspeita | devolve o primeiro valor válido |

Atalho importante: `/confirma(m|do|da)?\s+caso\b/` (e `registra caso`) devolve **1** na hora —
"confirma caso" sem número é notícia de um caso.

"`N registros`" e "já tem N" ficaram de fora de propósito: a matéria real que os motivou
("SP lidera casos… com mais de 400 registros; RJ já tem 395") cita dois números de recortes
diferentes, e cravar um deles erraria o valor. Essa leitura fica para o modelo.

`classificarTipo` marca `boletim` por expressões como `boletim`, `secretaria de saúde`,
`nota técnica`, `painel epidemiológico`; o resto vira `noticia`.

`classificarNatureza` checa **negação antes de confirmação** (`não confirmado`, `descartado`) e,
sem marcador, assume **confirmado**. A decisão é justificada no código: 76 de 86 matérias com
número não traziam classificação explícita.

## Quando a IA entra

`refinarComIA()` (`worker/coletor.ts:615`) é chamado quando a heurística **não** resolveu:
município ausente, total ausente, ou suspeitos citados. Ele sai imediatamente se o item já tem
município e casos e nenhum suspeito.

- Modelo padrão: `subq-savant-1.4`, reserva `llama-4-scout` (`worker/coletor.ts`, `MODELO_EXTRACAO`).
  Reversão: voltar a var `MODELO_EXTRACAO` para `llama-4-scout` e redeployar.
- Roteamento pelo prefixo (`worker/coletor.ts`, `lerExtracao`): modelo `@cf/...` usa o binding `env.AI`;
  qualquer outro nome vai por HTTP para `https://api.cheaperinference.com/v1/chat/completions`
  com `JUIZ_API_KEY` e temperatura 0.
- O prompt é fechado e pede JSON com `municipio`, `casos`, `casos_novos`, `casos_suspeitos`,
  `natureza`, `escopo`. A resposta é validada campo a campo; valor fora de faixa cai para o
  resultado heurístico.
- Teto de **3 chamadas por rodada** (`MAX_CHAMADAS_IA`). O contador é incrementado antes da
  chamada, então itens que não precisariam de IA consomem cota.

Consequência prática, verificável em produção: `subq-savant-1.4` **não** é modelo Workers AI, então
sem `JUIZ_API_KEY` a extração por IA simplesmente não acontece — o binding `env.AI` sozinho não
basta. Vale igual para a reserva `llama-4-scout`. Em 26/11/2026, 2 de 106 ocorrências tinham
`metodo = 'ia'`.

## O juiz (curadoria)

Toda ocorrência com número passa por `julgar()` (`worker/decisoes.ts`) e gera uma linha em
`decisoes` com veredito `confirmada`, `revisar` ou `rejeitada`, confiança e motivo.

1. **Regras primeiro** (`avaliarPorRegras`): população do município, escala do agravo, coerência
   com o acumulado já publicado, número ausente. Grande parte dos vereditos morre aqui, com
   `modelo = 'regras'` e sem custo.
2. **Modelo depois**, quando há como chamar: `JUIZ_API_KEY` (HTTP, modelo `d1.3-ultra` em
   `JUIZ_URL`) ou binding `env.AI` (`@cf/cloudflare/clef-flash`). Se nenhum dos dois existe, a
   decisão das regras fica valendo. O modelo HTTP vem do `wrangler.jsonc` (`JUIZ_MODELO`) e só muda
   depois do deploy; a prova de que trocou é `decisoes.modelo = 'regras+d1.3-ultra'`. Reversão: voltar
   `JUIZ_MODELO` para `d1.2-ultra` e redeployar.
3. O veredito e a confiança são gravados por ocorrência; a última decisão é a que vale
   (`SELECT MAX(id)` na leitura).

A reconciliação (`worker/index.ts:277`) relê com a heurística atual as ocorrências já gravadas e
rejulga até 10 por rodada, para que uma regra nova se aplique ao acervo antigo sem migração.

## Segundo revisor

A fila de `revisar` não ficava parada por falta de gente, e sim por falta de segunda leitura.
`revisarPendentes()` (`worker/revisor.ts`) roda ao fim de cada coleta, com teto de 5 por rodada, e
olha apenas a decisão vigente de cada ocorrência com veredito `revisar`.

- O modelo é `@cf/cloudflare/clef-flash` pelo binding `env.AI`, fora da cadeia do juiz (que em
  produção responde por `d1.3-ultra` no provedor HTTP). As perguntas são as `PERGUNTAS` do próprio
  juiz, importadas de `worker/decisoes.ts`, para as duas leituras serem comparáveis. Sem `env.AI`,
  ou sem parecer válido, nada é gravado.
- A saída é uma linha nova em `decisoes` com `escopo = 'revisao'`, `referencia` igual ao id da
  decisão revisada e `dados.revisadoDe` com o mesmo id. Nenhuma linha do juiz é alterada, e nem
  `UPDATE` nem `DELETE` acontecem.
- A revisão não decide nada. Nasce sempre em `revisar`, com confiança limitada a 0,5, e
  `dados.concordaComJuiz` diz se o outro modelo corrobora a dúvida (`true`) ou diverge dela e
  sustenta o número (`false`). Promover para `confirmada` continua sendo trabalho de humano.
- `/api/decisions` devolve a revisão anexada ao item de origem (`revisao`), mas o resumo e os
  portões de publicação continuam lendo só a cadeia `ocorrencia`.
- `confirmada` e `rejeitada` nunca entram na fila.
- Idempotente em dois níveis: a consulta da fila descarta decisão que já tem segunda opinião, e a
  migração `0015` cria índice único em `(referencia) WHERE escopo = 'revisao'`, que protege contra
  os dois Workers que rodam o mesmo cron.
- `dados.modeloIndependente` fica falso quando o próprio juiz caiu no clef-flash. Nesse caso a
  segunda opinião é o mesmo modelo perguntando de novo, e a linha diz isso em vez de fingir
  independência.

## Portões de publicação

Uma notícia só entra na camada consolidada se todas as condições valerem
(`worker/index.ts` + `worker/consolidacao.ts`):

- `casos > 0` **ou** `casos_novos > 0` **ou** `casos_suspeitos > 0`;
- a decisão mais recente da ocorrência é `confirmada` (após regras determinísticas e os 5
  predicados do juiz, incluindo `mesmoAno` e `atribuidoAFonteOficial`);
- confiança ≥ **0,7**;
- a ocorrência não foi marcada como `nao_confirmado` após 21 dias na validação retrospectiva.

E, no consolidado anti-duplicação por município (`worker/consolidacao.ts`):

- acumulados noticiados usam `MAX(oficial, noticiado)` (nunca somam entre jornais);
- incrementos (`casos_novos`) só valem se `publicado_em` for estritamente posterior ao dia do
  último boletim oficial (ou se `POLITICA_INCREMENTOS=apenas_alerta`, caem para alerta sem somar),
  usando `MAX` na janela aberta;
- se o oficial do município é ≥ 50 e o noticiado passa de **3×** esse valor, o noticiado é
  descartado e fica o oficial (caso real: a capital apareceu com totais de estado);
- no recorte por ano, contagem acima do acumulado histórico do Sinan desde 2022 é descartada.

Detalhe que confunde na leitura do banco: 79 das 106 ocorrências de 26/11 tinham `casos = 0`.
Elas existem como evidência e para o suspeito, não para somar.

## Deduplicação

Duas chaves únicas em `ocorrencias`:

- `url` (`0001_init.sql`);
- `titulo_chave` (`0002_dedupe_titulo.sql`) — `t_<hash>` do título normalizado depois de cortar o
  sufixo " - Veículo" (2 a 40 caracteres após ` - `).

O agregador entrega a mesma matéria com URLs diferentes; o título resolve isso. O efeito
colateral é que duas manchetes distintas reduzidas ao mesmo radical colidem, e a segunda é
descartada em silêncio pelo `ON CONFLICT DO NOTHING`.

## Suspeitos e camada opcional no mapa

Boletins sucessivos repetem o acumulado. Somar notícias multiplicaria o mesmo caso. Por isso:

- por padrão os cartões e cores usam apenas os dados oficiais; quando o usuário liga a camada
  opcional **Oficial + Notícias auditadas**, os deltas auditados entram de forma explicada no
  panorama municipal e no mapa (no cartão estadual com SES-RJ ativa, apenas deltas de municípios
  presentes na planilha municipal entram, evitando dupla contagem com o resíduo estadual);
- confirmado e suspeito vivem em blocos separados e **nunca** são somados um no outro;
- o total noticiado do estado (`estadualNoticiado`) é mostrado à parte quando supera a soma dos
  municípios — é total regional, não pertence a nenhuma cidade.
