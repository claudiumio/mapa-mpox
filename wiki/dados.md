# Modelo de dados

Banco: Cloudflare D1 (SQLite). 20 tabelas, 14 migrations escritas à mão em `migrations/`, sem
chaves estrangeiras, datas em TEXT ISO-8601 e `PRIMARY KEY` compostas onde o grão é composto.

Três famílias:

- **Notícias e validação** — `ocorrencias`, `execucoes`, `decisoes`, `snapshots_oficiais`, `sinais_validacao`
- **Oficial** — `ses_rj_publicacao`, `ses_rj_conferencia`, `sinan_municipios`, `sinan_estado`,
  `sinan_serie`, `sinan_*_ano`, `sinan_perfil` (mais as gêmeas `_nova` de preparo), `sinan_sync`,
  `sinan_trava`
- **Infraestrutura** — `limites`

## Migrations

| Arquivo | O que acrescentou |
|---|---|
| `0001_init.sql` | `ocorrencias` (id, município, escopo, tipo, casos, título, fonte, URL, trecho, datas, método) com índice único em `url`; `execucoes` com contadores de rodada |
| `0002_dedupe_titulo.sql` | `ocorrencias.titulo_chave` + índice único — o agregador entrega a mesma matéria com URLs diferentes |
| `0003_sinan.sql` | `sinan_municipios`, `sinan_estado` (linha única) e `sinan_sync` (cursor da varredura) |
| `0004_indicadores.sql` | Colunas de desfecho e qualidade em `sinan_municipios`/`sinan_estado` (descartados, óbitos, internados, encerrados, …), `sinan_serie` e `decisoes` |
| `0005_limites.sql` | `limites`: contador de requisições por `chave` com `expira_em` |
| `0006_trava.sql` | `sinan_trava`: mutex da varredura (incidente da série dobrada) |
| `0007_serie_publicacao.sql` | `sinan_serie_nova`: tabela de preparo para publicar a série de uma vez |
| `0008_por_ano.sql` | Agregados por ano epidemiológico (`sinan_municipios_ano`, `sinan_estado_ano`) e as gêmeas `_nova`; `sinan_sync.por_ano` |
| `0009_natureza.sql` | `ocorrencias.natureza` (confirmado/suspeito) + índice por natureza e município |
| `0010_perfil.sql` | `sinan_perfil` por município/ano/sexo/faixa e `sinan_perfil_nova` |
| `0011_novos_suspeitos.sql` | `ocorrencias.casos_novos` e `casos_suspeitos` |
| `0012_ses_rj.sql` | `ses_rj_publicacao`: último retrato estadual válido por ano da SES-RJ |
| `0013_ses_rj_conferencia.sql` | `ses_rj_conferencia`: registro de cada conferência do painel SES-RJ |
| `0014_validacao_retrospectiva.sql` | `snapshots_oficiais` (fotos diárias do oficial) e `sinais_validacao` (rastreamento de precisão e lead time dos sinais precoces) |

Padrões que se repetem e valem para toda mudança nova:

- **Preparo + troca** — qualquer agregado caro ganha uma tabela `_nova` com a mesma PK e é
  publicado num único `batch`. A leitura pública nunca vê meio caminho.
- **Compatibilidade por `try/catch`** — não há constante de versão de schema. Coluna ou tabela que
  pode faltar é lida dentro de `try`, com queda para a consulta antiga (`worker/index.ts:906`).
  Uma migration pendente degrada o painel, não o derruba.
- **Sem FK** — `decisoes.referencia` aponta para `ocorrencias.id` por convenção; a decisão
  vigente é a de maior `id`.

## `ocorrencias`

Uma linha por matéria aceita.

| Coluna | Nota |
|---|---|
| `id` | `oc_<hash>` derivado do conteúdo |
| `titulo_chave` | `t_<hash>` do título normalizado; chave de dedupe |
| `municipio_codigo` / `municipio_nome` | nulos quando `escopo = 'estadual'` |
| `escopo` | `municipal` ou `estadual` |
| `tipo` | `noticia` ou `boletim` |
| `natureza` | `confirmado`, `suspeito` ou `indefinido` |
| `casos` | acumulado citado; 0 quando a matéria não traz total |
| `casos_novos` / `casos_suspeitos` | complementares da migration 0011 |
| `metodo` | `heuristica`, `ia`, `insercao_manual_ses_rj` |
| `publicado_em` / `coletado_em` | a data da matéria e a da coleta |

Índices: único em `url`, único em `titulo_chave`, município e data de publicação.

## `decisoes`

Trilha append-only da curadoria: `escopo` (`ocorrencia` ou `coleta`), `referencia`, `veredito`,
`confianca`, `motivo`, `modelo`, `dados` em JSON, `criada_em`. O `/api/decisions` lê daqui e
devolve `{ itens, resumo }` com a contagem por veredito e a confiança média.

## `snapshots_oficiais` e `sinais_validacao`

`snapshots_oficiais` guarda um retrato diário por `(dia, ano, municipio_codigo)` da base oficial
usada como referência (`ses-rj` ou `sinan`). `sinais_validacao` registra cada sinal precoce
detectado na camada de notícias (`acumulado` ou `incremento`), o valor oficial no momento da
detecção e se atualizações posteriores do oficial confirmaram o sinal ou o expiraram após 21 dias
(`nao_confirmado`), alimentando `GET /api/validacao`.

## `execucoes`

Uma linha por rodada de coleta: início, fim, status, `fontes_ok`, `fontes_erro`, `itens_lidos`,
`itens_relevantes`, `itens_novos`, `erro` textual da fonte que falhou. O `ultimaExecucao` do painel
lê daqui, mas só os campos de estado — o `erro` não sai em rota pública, porque o texto nomeia
seletor, arquivo e URL interna. Para ver a mensagem, consulte a tabela ou o log da invocação.

## `limites`

`chave` (PK) = `ip|rota|janela`, `contagem`, `expira_em`. Janela fixa; `UPSERT … RETURNING`
resolve incremento e leitura numa só ida (`worker/seguranca.ts:79`). Faxina oportunista em 2% das
requisições remove chaves vencidas. Falha do contador é **fail-open**: sem rate limit, o painel
continua no ar.

## Invariantes que valem teste

O script `scripts/auditar-painel.ts` verifica estas contra produção:

- soma dos municípios = total do estado, tanto no acumulado quanto por ano;
- soma da série = total do estado;
- toda semana em 1…53;
- `serieUltima` é o último ponto da série;
- confirmados ≤ notificações;
- os 92 municípios têm população > 0;
- drill-down por município fecha com o valor do município no estado;
- código inválido cai no estado inteiro (não em 404 nem em cache novo);
- rotas administrativas recusam sem token.
