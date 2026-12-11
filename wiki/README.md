# Wiki do Painel Mpox RJ

Documentação de engenharia do projeto `claudiumio/mapa-mpox`: o que o site é, de onde vêm os
números, como o pipeline funciona e o que quebra quando algo quebra.

O público é quem vai mexer no código. Para a leitura pública do método, existe a página
`/metodologia` do próprio site; esta wiki é a versão de manutenção, com nomes de arquivo, linhas
e invariantes.

## Por onde começar

| Documento | Responde |
|---|---|
| [visao-geral.md](visao-geral.md) | O que o site faz, escopo, stack, arquitetura, deploy e limites de plano |
| [coleta.md](coleta.md) | As 22 fontes de notícias, a rotação, o parser, a extração, a IA e o juiz |
| [dados-oficiais.md](dados-oficiais.md) | Sincronização do e-SUS Sinan, série semanal, semana epidemiológica, população |
| [dados.md](dados.md) | O banco D1: cada tabela, cada migration, as invariantes |
| [api.md](api.md) | As seis rotas de `/api`, cache, rate limit, fallback de 24 h |
| [frontend.md](frontend.md) | As quatro páginas, os componentes, o polling e os estados de erro |
| [operacao.md](operacao.md) | Comandos, scripts, variáveis, runbook de incidentes, checklist de deploy |
| [armadilhas.md](armadilhas.md) | Comportamentos surpreendentes que já custaram tempo a alguém |

## Regra de ouro do projeto

O painel publica **três camadas de número** e nunca as mistura:

- **Estadual** — painel de mpox da SES-RJ (`worker/ses-rj.ts`), lido por navegador a cada 3 h.
  É a fonte preferencial dos totais do estado, dos casos por município de residência, da série
  semanal e dos perfis; publicada só depois de validada e retida por ano
  (`worker/publicacao-ses-rj.ts`).
- **Federal** — e-SUS Sinan, via API de Dados Abertos do Ministério da Saúde. É a fonte dos
  microdados e dos indicadores de vigilância; assume onde a publicação estadual não chega.
  A comparação com o último retrato íntegro fica gravada junto à publicação estadual — sem soma.
- **Noticiado** — extraído e auditado da imprensa (`worker/consolidacao.ts`). Por padrão fica
  na seção de notícias e no tooltip como contexto; o usuário pode ativar a camada opcional
  **Oficial + Notícias auditadas** no panorama para sobrepor sinais precoces (acumulados via `MAX`
  e incrementos posteriores ao último dado oficial, nunca duplicando boletins nem somando no total
  estadual da SES-RJ deltas de municípios fora da planilha). Sinais não confirmados após 21 dias
  expiram da camada ativa.

A publicação estadual só substitui a anterior se for mais recente; a diferença entre o total
estadual e a soma da planilha municipal não é atribuída a município. Ver
[dados-oficiais.md](dados-oficiais.md) e [coleta.md](coleta.md#portões-de-publicação).

## Estado do site em 26/11/2026

Verificado contra produção (`https://mpox.aeglelabs.dev`):

- `GET /` 200, SPA respondendo em todas as rotas; `GET /api/painel` 200 em ~0,5 s.
- 431 casos noticiados no ano, 112 confirmados oficiais, 508 notificações, 106 matérias,
  9 municípios com registro.
- Última coleta concluída em 25/11 21:17 UTC, 8 fontes lidas, 1 com erro (SES-RJ), 2 itens novos.
- Varredura Sinan em curso na página 75 de ~76.

O `COLLECT_TOKEN` está configurado em produção desde 09/12/2026. As rotas administrativas exigem
o cabeçalho `x-coletar-token` e respondem 401 sem ele. O cron não depende delas e segue
funcionando.
