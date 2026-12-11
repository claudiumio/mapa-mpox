# Armadilhas

Comportamentos que já custaram tempo a alguém. Cada item é verificável no código citado ou no
payload de produção.

## Números

**`totalCasos` não é caso confirmado.** É a soma de `MAX(casos)` das **notícias** por município
(`worker/index.ts:1017`). O confirmado oficial está em `oficial.estado.confirmados`. Em 26/11/2026:
431 noticiado contra 112 oficial.

**O cartão principal não fecha com os outros blocos.** `Dashboard.tsx:41` soma oficial + excedente
noticiado; `Indicadores` e `Perfil` usam só o Sinan. A diferença é explicada em nota pequena — e o
número grande é o que fica na memória.

**`ano` filtra só metade do payload.** `oficial`, `serie`, `listaMunicipios` e `noticias` respeitam
o ano; `ocorrencias`, `porMunicipio`, `porDia`, `porTipo` e `totalCasos` são sempre globais. Com
`?ano=2022`, o total mostra o acervo de todos os anos ao lado de uma série de 2022.

**`municipio` não recorta notícias.** `consolidarNoticias` não recebe o foco
(`worker/index.ts:1043`): no drill-down, o bloco de notícias continua estadual.

**`com_lacunas` é um contador morto.** O campo existe em `sinan_sync` e é publicado em
`sinan_estado`, mas nada nunca incrementa `lacunas` — inicializa em 0 (`worker/sinan.ts:201`,
`:742`) e é gravado como está. Ler 0 como "cobertura completa" é ler errado.

**Interrupção entre a série e o ponteiro soma a página na série.** `sinan_serie_nova` faz
UPSERT somando (`worker/sinan.ts:825`), e o ponteiro da página só avança depois, em outro
comando. Se a execução morrer entre os dois, a próxima refaz a página e soma outra vez —
sem teto, uma por interrupção. Falha de rede não soma: a página nem é gravada. Município e
estado seguem certos; a série infla. `conferirIntegridade` registra a divergência no log e
`finalizar` publica assim mesmo.

**Suspeito nunca soma com confirmado.** Por desenho. Se um número da tela parecer baixo, confira de
qual bloco ele veio antes de suspeitar da coleta.

## Tempo

**A série só muda quando a varredura fecha.** Publicação atômica: durante ~19 h de varredura, o
gráfico mostra a passagem anterior. Antes de suspeitar do frontend, leia
`oficial.progresso.pagina`.

**A coleta de notícias roda 8 fontes por rodada, com ciclo de 15 h.** Não é "todas as fontes a
cada 3 horas". Um município do interior pode esperar o ciclo inteiro.

**O ano novo abre vazio.** O padrão do cliente é o ano civil; `sinan_estado_ano` do ano novo só
existe depois da primeira varredura completa publicada.

## Dados

**Homônimos viram município errado.** "Niterói" também é bairro de Divinópolis (MG); em
26/11/2026 havia duas matérias assim atribuídas a Niterói/RJ. Ambas com `casos = 0`, então não
mexeram em número — mas aparecem em `/noticias`.

**Nomes de município que são palavra comum**: Carmo, Mendes, Areal, Valença, Cambuci, Natividade.
Com uma única citação, a matéria vira municipal.

**"Rio de Janeiro" sozinho é a capital.** Só não é quando há marcador de estado ou outro município
citado. O desempate contra o oficial existe, mas só dispara com oficial ≥ 50 e noticiado > 3×.

**O título é a única porta do filtro do Rio.** `ehDoRio` lê só o título; matéria cujo título omite
o estado é descartada mesmo que a descrição cite um município fluminense.

**Dedupe por título pode comer matéria distinta.** `limparTitulo` corta o que vem depois de ` - `
com 2 a 40 caracteres; duas manchetes reduzidas ao mesmo radical colidem no índice único e a
segunda é descartada em silêncio.

**79 de 106 ocorrências têm `casos = 0`.** São evidência e suspeito, não soma. Consultar a tabela
sem esse filtro engana.

## Infraestrutura

**O complemento manual sobrescreve dado real enquanto vale.** Quando `public/sobrescrito-manual.json`
existe e está no prazo, ele substitui o bloco `noticias` inteiro e injeta o perfil,
independentemente de município e ano — o banco pode estar mais novo e o painel mostra o retrato do
arquivo. O único sinal na interface é a faixa `manual` do payload. O arquivo é ferramenta de
emergência de cota, não parte do build: se ficar no repositório, cada deploy republica o mesmo
retrato do noticiário até a validade passar.

**O rate limiter escreve no D1 no caminho de leitura.** Cada requisição não cacheada de
`/api/painel` faz `INSERT … ON CONFLICT` em `limites` — exatamente o recurso que a cota esgotada
bloqueia. Falha do contador é fail-open.

**A borda reescreve `max-age`.** Foi assim que o site serviu 7.663 notificações quando o banco já
tinha 7.898: TTL curto de resposta é substituído pelo Browser Cache TTL da zona. Por isso a
resposta ao navegador é `no-store` e o cache bom é o da Cache API.

**O cron decide pelo texto.** `if (controller.cron === '5 * * * *')` (`worker/index.ts:1338`).
Qualquer cron novo em `wrangler.jsonc` vira coleta de notícias, sem aviso.

**Comentários com números velhos.** `worker/index.ts:1185` fala em "60 s é seguro" (o TTL é 300 s);
`worker/seguranca.ts:5` fala em "sete consultas" (~16 reais); `README.md` diz 23 fontes, 30 s de
atualização e 75 páginas. A wiki é a versão conferida.

**`pnpm test:fallback` sai com código 1 depois de imprimir OK.** A rejeição vem de uma promessa de
`waitUntil` que falha com o D1 simulado depois que o script termina. Não é regressão de
comportamento, mas não use o exit code como gate.

**A extração por IA depende de chave externa, não do binding.** `subq-savant-1.4` e a reserva
`llama-4-scout` não são modelos Workers AI: roteiam por HTTP para `api.cheaperinference.com` e
exigem `JUIZ_API_KEY`. Só nomes com prefixo `@cf/` usam `env.AI`.
