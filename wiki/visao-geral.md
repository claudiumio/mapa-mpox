# Visão geral

Painel de monitoramento de mpox nos **92 municípios do Rio de Janeiro**, publicado em
`https://mpox.aeglelabs.dev`. Todo o dado entra por coleta automática: não há lançamento manual.

## Escopo

O painel responde três perguntas:

1. **Quantos casos e onde** — mapa coroplético por município, com o acumulado oficial e o
   noticiado como reserva.
2. **Como está a tendência** — série semanal por semana epidemiológica do Sinan, com janela do
   ano corrente ou histórica.
3. **De onde vem cada número** — página de metodologia, trilha de decisões (`/api/decisions`) e o
   estado de cada fonte na última rodada.

Fora de escopo, hoje: outros agravos, dados por bairro, upload manual de planilha, autenticação
de leitor (o dado é público) e qualquer escrita pelo navegador.

## Stack

| Camada | Tecnologia |
|---|---|
| Runtime | Cloudflare Workers (compatibilidade `2025-11-01`), um único Worker |
| Banco | Cloudflare D1 (SQLite), 12 tabelas |
| Estáticos | assets do Worker, servidos de `./dist` com fallback SPA |
| Frontend | React 19 + Vite 7 + TypeScript 5.9, React Router 7 |
| Mapa | Leaflet 1.9 + react-leaflet 5, malha do IBGE em `public/rj-municipios.geojson` |
| Gráficos | Recharts 3 |
| IA | catálogo externo por HTTP (`api.cheaperinference.com`) e, opcionalmente, Workers AI |
| Domínio | `mpox.aeglelabs.dev`, custom domain do Worker (`workers_dev: false`) |

## Arquitetura

```mermaid
flowchart LR
  subgraph fontes[Fontes externas]
    A[22 feeds de notícia<br/>Bing News RSS, RSS direto]
    B[API Dados Abertos MS<br/>e-SUS Sinan]
  end

  subgraph worker[Worker: worker/index.ts]
    C[cron 17 */3 * * *<br/>executarColeta]
    D[cron 5 * * * *<br/>sincronizarVarias 4 páginas]
    E[extrator: heurística + IA]
    F[juiz: regras + modelo]
    G[consolidador]
  end

  H[(D1<br/>ocorrencias, decisoes,<br/>sinan_*)]
  I[/api/painel<br/>cache 300 s + cópia 24 h/]
  J[React SPA<br/>polling 180 s]

  A --> C --> E --> F --> H
  B --> D --> H
  H --> G --> I --> J
  G --> J
```

Dois cronômetros independentes:

- **Notícias** — `17 */3 * * *`, oito vezes por dia. Cada rodada lê 8 das 22 fontes, extrai,
  deduplica e registra decisões.
- **Oficial** — `5 * * * *`, de hora em hora. Cada invocação lê 4 páginas de 1.000 registros da
  API do Ministério; a varredura completa (~76 páginas) fecha em ~19 h e publica de uma vez.

O handler distingue os dois **pelo texto do cron** (`worker/index.ts:1338`): se o valor for
`5 * * * *` sincroniza o Sinan, qualquer outro valor cai na coleta de notícias. Um cron novo
adicionado em `wrangler.jsonc` sem ajustar essa comparação vira coleta silenciosamente.

## Caminho de uma requisição

`GET /api/painel` (`worker/index.ts:1152`):

1. Normaliza `?municipio` (precisa ser um dos 92 códigos IBGE) e `?ano` (`tudo`, 2000…ano+1,
   padrão ano corrente).
2. Consulta a Cache API (`caches.default`), TTL 300 s. Acerto responde `no-store` ao navegador e
   **não** consome rate limit.
3. Rate limit 120 req/min por IP, contado em D1 (`worker/seguranca.ts`).
4. Executa ~16 consultas D1, consolida notícias, aplica o complemento manual se válido.
5. Grava duas cópias no cache: a de 300 s e a de 24 h em `/__ultimo-painel`.
6. Responde com `Cache-Control: no-store` — a borda da Cloudflare reescreve `max-age` curto para
   o Browser Cache TTL da zona (4 h), e isso já serviu número velho no passado.

Qualquer exceção no caminho inteiro cai na cópia de 24 h, com o cabeçalho `X-Dados:
ultimo-valido`. Sem cópia, 500 com uma `referencia` de 8 caracteres que casa com o log.

## Deploy

```bash
pnpm build                                   # gera ./dist
pnpm exec wrangler d1 migrations apply mpox-rj --remote
pnpm deploy                                  # build + wrangler deploy
```

O Worker serve `./dist` como assets; sem `pnpm build` antes do deploy, o site publica bundle
velho (o `deploy` do `package.json` já encadeia os dois). Os crons são declarados em
`wrangler.jsonc` e passam a valer no deploy.

## Limites do plano que moldam o código

O plano gratuito do Workers impõe três restrições que aparecem em quase toda decisão de design:

- **Subrequests por invocação** — por isso 8 fontes por rodada e no máximo 3 chamadas de IA.
- **Requisições por dia** — por isso o cache de borda de 300 s, o `no-store` no navegador e o
  polling de 3 min que para com a aba oculta.
- **Linhas escritas no D1** — por isso o rate limiter é a única escrita no caminho de leitura, e
  por isso existe o complemento manual em arquivo estático quando a cota se esgota.
