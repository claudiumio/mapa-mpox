# Frontend

React 19 + Vite 7 + TypeScript, SPA servida pelo mesmo `index.html` em todos os caminhos. Sem
framework de UI: CSS próprio em `src/styles.css`.

## Rotas

| Rota | Página | O que mostra |
|---|---|---|
| `/` | `src/paginas/PainelRJ.tsx` | relógios da coleta, panorama, mapa, indicadores, perfil, série, confiança, status |
| `/noticias` | `src/paginas/Noticias.tsx` | lista de matérias com busca, filtro e veredito |
| `/prevencao` | `src/paginas/Prevencao.tsx` | orientação de prevenção, só de fonte oficial |
| `/metodologia` | `src/paginas/Metodologia.tsx` | a versão legível do pipeline, com diagramas |

Fora do React: `public/llms.txt` e `public/llms-full.txt` descrevem o site para agentes, e o
`index.html` tem um bloco `noscript` — o caminho para robô que não executa JavaScript.

## Estado

Um único provedor (`src/store.tsx`) guarda `painel`, `geojson`, `erro`, `carregando`,
`municipioFoco` e `ano`. As páginas leem do contexto; ninguém busca por conta própria, exceto
`Confianca`, que chama `/api/decisions` uma vez.

- `municipioFoco` é limpo ao sair da rota `/`, para `/noticias` sempre listar o estado inteiro.
- `ano` começa no ano civil corrente e pode virar `null` ("Tudo"), que a API recebe como
  `?ano=tudo`. Sem esse parâmetro explícito, a API aplicaria o padrão anual.

## Busca de dados

`src/usePainel.ts`:

- um `GET /api/painel` por variação de `municipio`/`ano`, mais o `rj-municipios.geojson` uma vez;
- **polling de 180 s** (`INTERVALO_ATUALIZACAO_MS`), pausado quando a aba está oculta;
- 429 → respeita `Retry-After`, com teto de 900 s (`INTERVALO_MAXIMO_MS`);
- qualquer outra falha → recuo exponencial até o mesmo teto, com mensagem fixa na tela.

Três minutos, e não dez segundos, é decisão de custo: cada chamada consome uma requisição do plano
e a fonte oficial muda de hora em hora.

## Componentes do painel

`src/components/Dashboard.tsx` — quatro cartões: total (oficial + excedente noticiado, com a
parcela explicada no detalhe), suspeitos à parte, municípios com caso entre os 92, e
notificações/prováveis. Quando um município está em foco, o cartão passa a mostrar só ele.

`src/components/MapaRJ.tsx` — Leaflet sobre a malha do IBGE. Coroplético em seis faixas, com
precedência **oficial sobre noticiado** no preenchimento e no rótulo. Acima do zoom 12 o
preenchimento vira tint e o contorno assume. Nomes são `divIcon` com disputa de espaço em sete
deslocamentos, ordenados por casos; clicar no polígono ou no rótulo seleciona o município.

`src/components/Indicadores.tsx` — seis métricas com numerador e denominador explícitos:
incidência e mortalidade por 100 mil, letalidade, % sem classificação, % encerrados em 60 dias e
% de internações. Com município em foco, cada cartão compara com o estado e ganha semáforo; base
pequena (menos de 5 no numerador ou 30 no denominador) vira "base pequena para comparar" em vez
de percentual absurdo.

`src/components/Perfil.tsx` — sexo e faixa etária, **sempre** da base oficial; nota na tela avisa
que o total ali é o do Sinan, não o do cartão principal.

`src/components/SerieTemporal.tsx` — área por semana epidemiológica, eixo com "SE 36" em cima e o
ano embaixo (o formato `SE 36/26` era lido como fração). Dois botões de janela: ano corrente e
série completa. Avisa quando a última semana publicada tem mais de 30 dias.

`src/components/TopMunicipios.tsx`, `Confianca.tsx`, `StatusColeta.tsx`, `SeletorAno.tsx`,
`IndicePagina.tsx` — ranking, leitura de `/api/decisions`, estado das fontes da última rodada,
seletor de ano e índice da página.

## SEO

O `index.html` da raiz é o template sem canonical fixo. No build, `scripts/gerar-paginas-estaticas.ts` gera `dist/index.html`, as 5 rotas editoriais, as 92 páginas em `dist/municipio/*.html` (cada uma com título, descrição, canonical próprio, JSON-LD e `<noscript>`) e `dist/404.html` (`noindex, nofollow` e sem canonical), além de copiar `dist/_redirects`. O `wrangler.jsonc` usa `not_found_handling: "404-page"` para responder 404 real em rotas desconhecidas. Os slugs publicados ficam congelados por código IBGE em `SLUG_POR_CODIGO` (`src/municipios.ts`), com `REDIRECIONAMENTOS_SLUG` para preservar URLs antigas via 301. Na navegação client-side, `src/seo.ts` mantém `title`, `description`, `canonical` e `robots` alinhados.

Complementos estáticos em `public/`: `sitemap.xml`, `robots.txt`, `_headers`, `_redirects` e os dois `llms.txt`.

## Utilidades

| Arquivo | Papel |
|---|---|
| `src/geometria.ts` | centroides, projeção e enquadramento da malha |
| `src/format.ts` | números e datas no padrão brasileiro |
| `src/texto.ts` | limpeza de HTML/entidades dos trechos do feed |
| `src/types.ts` | tipos do payload de `/api/painel`, espelhando `worker/tipos.ts` |
