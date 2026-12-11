import { useEffect } from 'react';
import { Diagrama, Evento, Fluxo, Gateway, Nota, Raia, Tarefa } from '../components/bpmn';
import IndicePagina from '../components/IndicePagina';
import { useIdioma } from '../idioma';

/**
 * Metodologia do painel. A página descreve o que o código faz hoje: a coleta do
 * painel estadual em worker/ses-rj.ts, a validação e a retenção da publicação em
 * worker/publicacao-ses-rj.ts, a coleta federal em worker/sinan.ts e
 * worker/coletor.ts, a auditoria em worker/decisoes.ts, a segunda leitura em
 * worker/revisor.ts e as fórmulas em src/components/Indicadores.tsx. Se uma dessas
 * regras mudar, esta página muda na mesma alteração — ela é a versão legível do
 * pipeline, não uma descrição de intenção.
 */

type Par = readonly [string, string];

const INDICE: { id: string; titulo: Par }[] = [
  { id: 'principios', titulo: ['Princípios', 'Principles'] },
  { id: 'fontes', titulo: ['De onde vêm os dados', 'Data sources'] },
  { id: 'coleta-oficial', titulo: ['Coleta federal (e-SUS Sinan)', 'Federal data collection (e-SUS Sinan)'] },
  { id: 'coleta-estadual', titulo: ['Coleta estadual (SES-RJ)', 'State data collection (SES-RJ)'] },
  { id: 'coleta-noticias', titulo: ['Coleta de notícias', 'News collection'] },
  { id: 'processamento', titulo: ['Processamento', 'Processing'] },
  { id: 'estatistica', titulo: ['Análise estatística', 'Statistical analysis'] },
  { id: 'qualidade', titulo: ['Controle de qualidade', 'Quality control'] },
  { id: 'apresentacao', titulo: ['Apresentação', 'Presentation'] },
  { id: 'modelos', titulo: ['Modelos de IA', 'AI models'] },
  { id: 'limitacoes', titulo: ['Limitações', 'Limitations'] },
];

const FONTES: { fonte: Par; fornece: Par; ritmo: Par }[] = [
  {
    fonte: ['SES-RJ — Painel de Monitoramento de mpox', 'SES-RJ — Painel de Monitoramento de mpox'],
    fornece: [
      'Totais do estado no ano, casos por município de residência, série semanal e perfis publicados (faixa etária, raça/cor, orientação sexual, sintomas e clados).',
      'Year-to-date state totals, cases by municipality of residence, weekly counts, and published case profiles (age group, race or skin color, sexual orientation, symptoms, and clades).',
    ],
    ritmo: [
      'Lida a cada 3 horas, como o visitante vê; publicada só depois de validada',
      'Read every 3 hours as visitors see it; published only after validation',
    ],
  },
  {
    fonte: [
      'e-SUS Sinan — API de dados abertos do Ministério da Saúde',
      'e-SUS Sinan — Ministry of Health open data API',
    ],
    fornece: [
      'Microdados de notificação individual de mpox, com classificação final, evolução, internação e datas.',
      'Individual mpox notification records with final classification, outcome, hospitalization, and dates.',
    ],
    ritmo: [
      'Varredura contínua de 76 páginas de 1.000 registros',
      'Continuous scan of 76 pages of 1,000 records',
    ],
  },
  {
    fonte: ['22 fontes de notícia e boletim', '22 news and bulletin sources'],
    fornece: [
      'Menções à doença, totais citados por município e comunicados oficiais.',
      'Mentions of the disease, reported totals by municipality, and official announcements.',
    ],
    ritmo: [
      '8 fontes por rodada, a cada 3 horas; ciclo completo em 15 horas',
      '8 sources per run, every 3 hours; a full cycle takes 15 hours',
    ],
  },
  {
    fonte: ['IBGE — agregado 6579, variável 9324', 'IBGE — aggregate 6579, variable 9324'],
    fornece: [
      'População residente dos 92 municípios fluminenses, referência 2021.',
      'Resident population of Rio de Janeiro state’s 92 municipalities, 2021 reference year.',
    ],
    ritmo: ['Estática, usada como denominador fixo', 'Static, used as a fixed denominator'],
  },
  {
    fonte: ['IBGE — malha territorial municipal', 'IBGE — municipal boundaries'],
    fornece: [
      'Limites e centróides dos municípios para o mapa.',
      'Municipal boundaries and centroids for the map.',
    ],
    ritmo: ['Estática', 'Static'],
  },
  {
    fonte: ['OpenStreetMap', 'OpenStreetMap'],
    fornece: ['Mapa base, do estado até o nível de rua.', 'Basemap, from state to street level.'],
    ritmo: ['Tiles servidos sob demanda', 'Map tiles served on demand'],
  },
];

const FORMULAS: { indicador: Par; formula: Par; denominador: Par; serve: Par }[] = [
  {
    indicador: ['Incidência', 'Incidence'],
    formula: ['confirmados ÷ população × 100.000', 'confirmed cases ÷ population × 100,000'],
    denominador: ['População IBGE', 'IBGE population'],
    serve: [
      'Intensidade da doença no território, comparável entre municípios de tamanhos diferentes.',
      'Measures the intensity of disease and lets you compare municipalities of different sizes.',
    ],
  },
  {
    indicador: ['Letalidade', 'Case fatality'],
    formula: ['óbitos ÷ confirmados × 100', 'deaths ÷ confirmed cases × 100'],
    denominador: ['Casos confirmados', 'Confirmed cases'],
    serve: [
      'Gravidade entre quem adoeceu. Responde se o cuidado está chegando a tempo.',
      'Measures severity among those who became ill and helps assess whether they received care in time.',
    ],
  },
  {
    indicador: ['Mortalidade', 'Mortality'],
    formula: ['óbitos ÷ população × 100.000', 'deaths ÷ population × 100,000'],
    denominador: ['População IBGE', 'IBGE population'],
    serve: [
      'Impacto na população inteira, não apenas entre os doentes.',
      'Measures the impact on the entire population, not only on people who became ill.',
    ],
  },
  {
    indicador: ['Sem classificação', 'Unclassified'],
    formula: ['sem classificação ÷ notificações × 100', 'unclassified ÷ notifications × 100'],
    denominador: ['Notificações', 'Notifications'],
    serve: [
      'Qualidade do dado. Quanto maior, menos confiável é o retrato do território.',
      'Measures data quality. The higher the share, the less reliable the local picture.',
    ],
  },
  {
    indicador: ['Encerrados em 60 dias', 'Closed within 60 days'],
    formula: [
      'encerrados em até 60 dias ÷ encerrados × 100',
      'cases closed within 60 days ÷ closed cases × 100',
    ],
    denominador: ['Casos encerrados', 'Closed cases'],
    serve: [
      'Oportunidade da vigilância. Mede se o caso é fechado, não se foi notificado.',
      'Measures surveillance timeliness: when a case is closed, not whether it was reported.',
    ],
  },
  {
    indicador: ['Internações', 'Hospitalizations'],
    formula: ['hospitalizados ÷ confirmados × 100', 'hospitalized cases ÷ confirmed cases × 100'],
    denominador: ['Casos confirmados', 'Confirmed cases'],
    serve: [
      'Gravidade da doença na rede assistencial.',
      'Measures disease severity in the healthcare system.',
    ],
  },
];

const REGRAS: Par[] = [
  [
    'Total acima da população do município: rejeitada.',
    'Total exceeds the municipality’s population: reject.',
  ],
  [
    'Total acima de 5 milhões de casos: rejeitada, por incompatibilidade com a escala do agravo.',
    'Total exceeds 5 million cases: reject, as it is inconsistent with the scale of the disease.',
  ],
  [
    'Matéria sobre dengue, zika, chikungunya, influenza, covid ou sarampo que não menciona mpox: rejeitada.',
    'Article about dengue, Zika, chikungunya, influenza, COVID, or measles that does not mention mpox: reject.',
  ],
  ['Número com formato de ano, entre 1990 e 2100: revisar.', 'Number looks like a year, between 1990 and 2100: review.'],
  [
    'Número que não aparece em dígitos no texto, só por extenso ou inferido: revisar — com exceção de caso único explícito ("confirma caso", "comunica diagnóstico") e de ordinais parciais ("primeiro caso", "1º caso"), que seguem para confirmação pelo modelo.',
    'Number is not written in digits, only spelled out or inferred: review — except explicit single-case reports ("confirms case", "reports diagnosis") and partial ordinals ("first case"), which still go to the decision model for confirmation.',
  ],
  [
    'Número que aparece associado a doses de vacina, e não a casos: revisar.',
    'Number refers to vaccine doses rather than cases: review.',
  ],
  [
    'Título que cita um ano diferente do ano da matéria: revisar.',
    'Headline cites a different year from the article’s publication year: review.',
  ],
  [
    'Total abaixo da metade do maior já noticiado para o município: revisar, porque pode ser um recorte parcial — salvo quando o texto já declara recorte temporal explícito (como "no mês de…" ou "em dois meses"), caso em que o modelo decide.',
    'Total is less than half the highest previously reported for the municipality: review, as it may cover only part of the cases — unless the text states an explicit time window (such as "in September" or "in two months"), in which case the model decides.',
  ],
  [
    'Total igual ao maior já registrado: confirmada, porque é assim que boletins acumulados repetem o número.',
    'Total matches the highest on record: confirm, since cumulative bulletins repeat the count.',
  ],
];

const MODELOS: { papel: Par; modelo: string; laboratorio: Par; faz: Par }[] = [
  {
    papel: ['Ler a notícia', 'Read the news article'],
    modelo: 'subq-savant-1.4',
    laboratorio: ['subquadratic', 'subquadratic'],
    faz: [
      'Recebe título e resumo e devolve município, total, casos novos, suspeitos, natureza e escopo em JSON. Escolhido por benchmark de 14 casos reais, em que concordou com a leitura em produção em 13, sem inventar número, e omitiu uma contagem.',
      'Takes the headline and summary and returns the municipality, total, new cases, suspected cases, count type, and geographic scope as JSON. Selected by a benchmark of 14 real cases. It agreed with production extraction on 13, invented no number, and missed one count.',
    ],
  },
  {
    papel: ['Reserva da leitura', 'Fallback for reading'],
    modelo: 'llama-4-scout',
    laboratorio: ['Meta (modelo gratuito)', 'Meta (free model)'],
    faz: [
      'Assume a mesma tarefa quando o modelo principal não devolve JSON utilizável.',
      'Takes over when the primary model returns no usable JSON.',
    ],
  },
  {
    papel: ['Auditar o número', 'Audit the number'],
    modelo: 'd1.3-ultra',
    laboratorio: ['Liquid AI', 'Liquid AI'],
    faz: [
      'Responde, com uma probabilidade por pergunta tipada, se a matéria é sobre mpox, se o número confere e se é o acumulado do município.',
      'Answers each typed question with a probability, including whether the article is about mpox, whether the number matches, and whether it is the municipality’s cumulative total.',
    ],
  },
  {
    papel: ['Reserva da auditoria', 'Fallback for auditing'],
    modelo: 'clef-flash',
    laboratorio: ['Cloudflare', 'Cloudflare'],
    faz: [
      'Atende pelo binding de IA da Cloudflare e assume a auditoria quando o provedor HTTP não responde.',
      'Runs on the Cloudflare AI binding and takes over the audit when the HTTP provider does not respond.',
    ],
  },
  {
    papel: ['Reserva final da auditoria', 'Final fallback for auditing'],
    modelo: 'llama-3.3-70b-instruct-fp8-fast',
    laboratorio: ['Meta', 'Meta'],
    faz: [
      'Responde por chat, em JSON, quando nem o provedor HTTP nem o modelo de decisão do binding devolvem parecer.',
      'Answers in a chat call, returning JSON, when neither the HTTP provider nor the binding decision model returns an opinion.',
    ],
  },
  {
    papel: ['Segunda leitura', 'Second reading'],
    modelo: 'clef-flash',
    laboratorio: ['Cloudflare', 'Cloudflare'],
    faz: [
      'Relê o que o modelo de decisão mandou para revisão e registra, em linha separada, se corrobora a dúvida ou diverge dela. Não altera o veredito.',
      'Re-reads what the decision model sent to review and records, in a separate row, whether it corroborates the doubt or diverges from it. It does not change the verdict.',
    ],
  },
];

export default function Metodologia() {
  const { t } = useIdioma();
  const texto = (p: Par) => t(p[0], p[1]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="pagina metodologia">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">{t('Metodologia', 'Methodology')}</p>
        <h1>{t('Como este painel é feito', 'How this dashboard works')}</h1>
        <p className="abertura-lede">
          {t(
            'Da notificação individual no e-SUS Sinan ao número que aparece no mapa, cada etapa segue uma regra escrita. Esta página mostra as regras, as fórmulas e o que o painel deliberadamente não faz.',
            'From the individual e-SUS Sinan notification to the number on the map, every step follows a documented rule. This page explains those rules, the formulas, and what the dashboard deliberately leaves out.',
          )}
        </p>
        <div className="met-resumo">
          <div>
            <strong>3</strong>
            <span>{t('camadas de dado: SES-RJ, Sinan e noticiosa', 'data layers: SES-RJ, Sinan, and news')}</span>
          </div>
          <div>
            <strong>22</strong>
            <span>{t('fontes de notícia monitoradas', 'news sources monitored')}</span>
          </div>
          <div>
            <strong>92</strong>
            <span>{t('municípios com denominador populacional', 'municipalities with a population denominator')}</span>
          </div>
          <div>
            <strong>6</strong>
            <span>{t('indicadores com fórmula declarada', 'indicators with published formulas')}</span>
          </div>
        </div>
      </section>

      <IndicePagina
        itens={INDICE.map((s) => ({ id: s.id, titulo: texto(s.titulo) }))}
        rotulo={t('Seções desta página', 'Sections on this page')}
      />

      <section className="doc-secao" id="principios" aria-labelledby="principios-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            01
          </span>
          <h2 id="principios-titulo">{texto(INDICE[0].titulo)}</h2>
        </header>
        <ul className="doc-lista">
          <li>
            {t(
              'Nenhum número é digitado à mão. Tudo entra por coleta automática, e a origem fica gravada junto.',
              'No numbers are entered manually. Data is collected automatically and stored with its source.',
            )}
          </li>
          <li>
            {t(
              'Todo número é rastreável até o registro que o originou ou até a matéria que o citou.',
              'Every number can be traced to the original record or the article that cited it.',
            )}
          </li>
          <li>
            {t(
              'A inteligência artificial não decide o que é verdade. Ela audita, e só pode reduzir a confiança de um número.',
              'AI does not decide what is true. It audits the data and can only lower confidence in a number.',
            )}
          </li>
          <li>
            {t(
              'O que não é medido não é estimado. Não há imputação, projeção ou correção por modelo.',
              'The dashboard does not estimate what it cannot measure. It does not impute, project, or adjust values with a model.',
            )}
          </li>
          <li>
            {t(
              'O dado oficial é do município de residência, não do local de infecção. O painel diz isso onde a diferença importa.',
              'Official data is grouped by municipality of residence, not place of infection. The dashboard flags that distinction where it matters.',
            )}
          </li>
        </ul>
      </section>

      <section className="doc-secao" id="fontes" aria-labelledby="fontes-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            02
          </span>
          <h2 id="fontes-titulo">{texto(INDICE[1].titulo)}</h2>
        </header>
        <p>
          {t(
            'O painel combina três camadas com pesos diferentes, e nunca as mistura num mesmo total.',
            'The dashboard uses three data layers with different weights and never combines them into a single total.',
          )}
        </p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">{t('Fonte', 'Source')}</th>
                <th scope="col">{t('O que fornece', 'What it provides')}</th>
                <th scope="col">{t('Ritmo', 'Update frequency')}</th>
              </tr>
            </thead>
            <tbody>
              {FONTES.map((f) => (
                <tr key={f.fonte[0]}>
                  <th scope="row">{texto(f.fonte)}</th>
                  <td>{texto(f.fornece)}</td>
                  <td>{texto(f.ritmo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="doc-nota">
          {t(
            'O número preferencial de cada indicador vem da SES-RJ quando ela publica o mesmo recorte. O Sinan assume onde a publicação estadual não chega, como o histórico municipal acumulado e os indicadores de vigilância. Por padrão, as notícias auditadas ficam em uma camada separada; no topo do panorama, o usuário pode ativar a visão opcional "Oficial + Notícias auditadas" para sobrepor sinais precoces antes da próxima atualização oficial, com rótulo e origem explícitos.',
            'The dashboard prefers SES-RJ for each indicator when it publishes the same breakdown. Sinan fills gaps in state coverage, such as cumulative municipal history and surveillance indicators. By default, audited news stays in a separate layer; at the top of the overview, users can enable the optional "Official + Audited news" view to overlay early signals ahead of the next official update, with explicit labels and provenance.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="coleta-oficial" aria-labelledby="coleta-oficial-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            03
          </span>
          <h2 id="coleta-oficial-titulo">{texto(INDICE[2].titulo)}</h2>
        </header>
        <p>
          {t(
            'A API do Ministério da Saúde entrega cerca de 75 mil notificações nacionais em 76 páginas de mil registros. Ela não aceita filtro por unidade federativa e não devolve nada agregado. Baixar tudo de uma vez não cabe no limite de sub-requisições de uma execução, então a varredura é contínua: cada hora o sistema lê quatro páginas, agrega em memória apenas os residentes do Rio de Janeiro e grava o progresso. Uma passagem completa leva cerca de 19 horas.',
            'The Ministry of Health API provides about 75,000 nationwide notifications in 76 pages of 1,000 records. It does not filter by state or return aggregates. Downloading everything at once would exceed the subrequest limit for a single run, so the scan runs continuously: each hour the system reads four pages, aggregates only Rio de Janeiro residents in memory, and saves its progress. A full scan takes about 19 hours.',
          )}
        </p>

        <Diagrama
          altura={400}
          titulo={t(
            'Figura 1 — Ingestão dos microdados oficiais, uma página por vez',
            'Figure 1 — Importing official records one page at a time',
          )}
          descricao={t(
            'Fluxo em três raias. O Ministério da Saúde fornece a API. A coleta agendada lê uma página de mil registros por hora, descarta quem não reside no Rio de Janeiro, agrega os residentes ao acumulado do município e grava a série com o progresso. Quando a página volta com menos de mil registros, a varredura termina e os totais são publicados.',
            'The flow has three lanes. The Ministry of Health provides the API. The scheduled collector reads one page of 1,000 records per hour, drops non-residents of Rio de Janeiro, adds residents to their municipality’s running total, and saves the series and progress. When a page contains fewer than 1,000 records, the scan ends and the totals are published.',
          )}
        >
          <Raia y={0} altura={92} titulo={t('Origem', 'Source')} />
          <Raia y={92} altura={208} titulo={t('Coleta agendada', 'Scheduled collection')} />
          <Raia y={300} altura={100} titulo={t('Publicação', 'Publication')} />

          <Tarefa
            x={206}
            y={20}
            w={136}
            h={52}
            linhas={[t('API de dados', 'Open data API'), 'e-SUS Sinan']}
            tipo="servico"
          />
          <Nota
            x={392}
            y={42}
            linhas={[
              t('~75 mil notificações nacionais', '~75,000 nationwide notifications'),
              t('76 páginas de 1.000 registros', '76 pages of 1,000 records'),
              t('sem filtro por UF, sem agregação', 'no state filter or aggregation'),
            ]}
          />

          <Evento cx={124} cy={170} tipo="timer" rotulo={t('a cada hora', 'hourly')} />
          <Tarefa x={206} y={143} w={156} linhas={[t('Ler 1 página', 'Read 1 page'), t('(1.000 registros)', '(1,000 records)')]} tipo="servico" />
          <Gateway cx={424} cy={170} rotulo={t('Residente no RJ?', 'Resides in RJ?')} rotuloAbaixo={false} />
          <Tarefa
            x={506}
            y={143}
            linhas={[t('Acumular no', 'Add to the'), t('município', 'municipal total')]}
            tipo="regra"
          />
          <Tarefa x={656} y={143} linhas={[t('Gravar série', 'Save series'), t('e progresso', 'and progress')]} tipo="dados" />
          <Gateway cx={874} cy={170} rotulo={t('Varredura completa?', 'Scan complete?')} rotuloAbaixo={false} />

          <Tarefa
            x={760}
            y={324}
            w={170}
            linhas={[t('Publicar totais', 'Publish totals'), t('e zerar progresso', 'and reset progress')]}
            tipo="dados"
          />
          <Evento cx={970} cy={351} tipo="fim" />

          <Fluxo pontos={[[274, 72], [274, 143]]} tracejado />
          <Fluxo pontos={[[141, 170], [206, 170]]} />
          <Fluxo pontos={[[362, 170], [403, 170]]} />
          <Fluxo pontos={[[445, 170], [506, 170]]} rotulo={t('sim', 'yes')} rotuloEm={[475, 160]} />
          <Fluxo pontos={[[424, 191], [424, 235]]} rotulo={t('não', 'no')} rotuloEm={[447, 232]} />
          <Evento cx={424} cy={252} tipo="fim" rotulo={t('descartar', 'discard')} />
          <Fluxo pontos={[[642, 170], [656, 170]]} />
          <Fluxo pontos={[[792, 170], [853, 170]]} />
          <Fluxo
            pontos={[[874, 149], [874, 120], [124, 120], [124, 153]]}
            rotulo={t('não · próxima hora', 'no · next hour')}
            rotuloEm={[500, 112]}
          />
          <Fluxo pontos={[[874, 191], [874, 324]]} rotulo={t('sim', 'yes')} rotuloEm={[900, 258]} />
          <Fluxo pontos={[[930, 351], [953, 351]]} />
        </Diagrama>

        <p>
          {t(
            'Página que falha não é pulada: a execução termina, a próxima tenta a mesma página e a passagem só publica quando chega ao fim — uma varredura parcial nunca substitui a anterior, então o painel pode ficar desatualizado, mas não menor do que a realidade. O processo é retomável: uma interrupção no meio faz a próxima execução refazer a página atual. Município e estado seguem certos, porque o acumulado e o ponteiro são gravados juntos; se a execução morrer entre a gravação da série e a do ponteiro, a próxima refaz a página e soma de novo, quantas vezes isso se repetir — a conferência de integridade acusa no log, mas não bloqueia a publicação. Falha de rede não soma nada: a página não é gravada.',
            'A failed page is not skipped. The run ends, the next run retries that page, and results are published only when the scan finishes. A partial scan never replaces the previous one, so the dashboard can become outdated but never understates the real figures. If interrupted, the next run reprocesses the current page. Municipal and state totals remain consistent because the running total and cursor are saved together. If the run stops between saving the series and saving the cursor, the next run processes the page and counts it again each time this happens. The integrity check logs the problem but does not block publication. A network failure adds nothing because the page is not saved.',
          )}
        </p>
        <p className="doc-subtitulo">{t('Por que não somar tudo de uma vez', 'Why not aggregate everything at once?')}</p>
        <p>
          {t(
            'Uma execução tem limite de sub-requisições e de tempo de processamento. Em vez de tentar baixar 76 páginas de uma vez e falhar, o sistema lê uma por invocação, grava o estado no banco e continua na hora seguinte. O efeito colateral é uma latência de até 19 horas entre a publicação do dado pelo Ministério e a sua atualização no painel — o que é aceitável, porque os microdados de origem são atualizados com periodicidade mensal.',
            'Each run has limits on subrequests and processing time. Instead of trying to download all 76 pages at once and failing, the system reads one per invocation, saves its state in the database, and resumes the following hour. As a result, the dashboard can take up to 19 hours to reflect a Ministry release, which is acceptable because the source records are updated monthly.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="coleta-estadual" aria-labelledby="coleta-estadual-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            04
          </span>
          <h2 id="coleta-estadual-titulo">{texto(INDICE[3].titulo)}</h2>
        </header>
        <p>
          {t(
            'O painel da Secretaria Estadual de Saúde publica o retrato oficial do estado: os totais do ano, os casos por município de residência, a série semanal e os perfis dos casos. Ele não tem API — os totais são textos que a página atualiza, as séries são gráficos e a planilha municipal é um download. A coleta, então, abre a página num navegador a cada três horas e lê o que o site entregaria a qualquer visitante, sem recalcular nada do que a fonte publica.',
            'The State Health Department dashboard publishes the official state figures: annual totals, cases by municipality of residence, weekly counts, and case profiles. It has no API: the totals appear as text, the series as charts, and the municipal spreadsheet as a download. Every three hours the collector opens the page in a browser and reads what any visitor would see, without recalculating the published figures.',
          )}
        </p>
        <p className="doc-subtitulo">{t('Nada entra sem passar pelas verificações', 'Every update must pass validation')}</p>
        <ul className="doc-lista">
          <li>
            {t(
              'Os totais precisam fechar com as classificações publicadas: confirmados, descartados, prováveis e em investigação somam as notificações, e os óbitos não ultrapassam os confirmados.',
              'The totals must reconcile with the published classifications: confirmed, ruled out, probable, and under investigation must add up to all notifications, and deaths cannot exceed confirmed cases.',
            )}
          </li>
          <li>
            {t(
              'Município existe na malha do IBGE, sem duplicata, com população e incidência coerentes com os casos publicados.',
              'Each municipality must exist in the IBGE map data and appear only once, with population and incidence consistent with the published cases.',
            )}
          </li>
          <li>
            {t(
              'A série semanal não repete semana, e cada perfil publica valores na unidade que a própria fonte declara.',
              'The weekly series cannot repeat a week, and each profile must use the unit declared by the source.',
            )}
          </li>
          <li>
            {t(
              'A data de atualização é legível e compatível com o relógio, e o ano não publicado é recusado com a lista dos anos disponíveis.',
              'The update date must be readable and consistent with the current time. A year that has not been published is rejected, and the available years are listed.',
            )}
          </li>
        </ul>
        <p>
          {t(
            'A publicação é atômica por ano: o retrato validado só substitui o anterior se for mais recente, e uma captura que falha em qualquer verificação deixa a última publicação válida no ar. Junto ao retrato ficam gravadas a comparação com o último Sinan íntegro — as duas bases nunca são somadas — e a diferença entre o total estadual e a soma da planilha municipal, que não é atribuída a nenhum município.',
            'Each year’s snapshot is published atomically: a validated snapshot replaces the previous one only if it is newer, and a capture that fails any check leaves the last valid publication in place. The snapshot also records the comparison with the last complete Sinan data — the two are never added together — and the gap between the state total and the sum of the municipal spreadsheet, which is not assigned to any municipality.',
          )}
        </p>
        <p className="doc-nota">
          {t(
            'A planilha municipal da SES-RJ cobre parte dos 92 municípios — 23 no recorte de novembro de 2026. Município fora dela aparece no mapa sem cor de caso, não como zero: ausência de dado não é ausência de caso.',
            'The SES-RJ municipal spreadsheet covers only part of the 92 municipalities — 23 in the November 2026 snapshot. Municipalities outside it appear on the map without case shading, not as zero: missing data does not mean there were no cases.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="coleta-noticias" aria-labelledby="coleta-noticias-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            05
          </span>
          <h2 id="coleta-noticias-titulo">{texto(INDICE[4].titulo)}</h2>
        </header>
        <p>
          {t(
            'Vinte e duas fontes são monitoradas, entre agregadores, veículos e canais oficiais. Cada rodada lê oito: os três feeds diretos, a consulta estadual e quatro fontes que giram a cada execução. Assim todas são varridas em cinco rodadas, ou quinze horas, sem estourar o limite de uma execução.',
            'The dashboard monitors 22 sources, including aggregators, news outlets, and official channels. Each run reads eight: the three direct feeds, the statewide query, and four sources that rotate between runs. That covers every source in five runs, or 15 hours, without exceeding the limit for a single run.',
          )}
        </p>

        <Diagrama
          altura={470}
          titulo={t(
            'Figura 2 — Da notícia ao veredito, com as regras antes do modelo',
            'Figure 2 — From news to verdict, with rules applied before the model',
          )}
          descricao={t(
            'Fluxo em três raias. As fontes de notícia alimentam uma coleta a cada três horas, que lê oito fontes, descarta o que não fala de mpox no Rio, extrai por heurística e, quando falta município ou total, chama um modelo de linguagem. Depois deduplica por título. Na curadoria, regras determinísticas avaliam o número, um modelo de decisão confirma ou contesta, e o resultado é registrado como confirmada, para revisão ou rejeitada.',
            'The flow has three lanes. News sources feed a collector that runs every three hours, reading eight sources, dropping anything not about mpox in Rio, extracting data with heuristics, and calling a language model when the municipality or total is missing. It then removes duplicate headlines. During review, deterministic rules assess the number, a decision model confirms or challenges it, and the outcome is recorded as confirmed, for review, or rejected.',
          )}
        >
          <Raia y={0} altura={84} titulo={t('Fontes', 'Sources')} />
          <Raia y={84} altura={216} titulo={t('Coleta automática', 'Automated collection')} />
          <Raia y={300} altura={170} titulo={t('Curadoria', 'Review')} />

          <Tarefa x={206} y={16} w={136} h={52} linhas={[t('22 fontes', '22 news'), t('de notícia', 'sources')]} tipo="servico" />
          <Nota
            x={392}
            y={38}
            linhas={[
              'Bing News (19) · RSS diretos (3)',
              'Agência Brasil · G1 Rio · CONASS',
              t('8 por rodada, a cada 3 horas', '8 per run, every 3 hours'),
            ]}
          />

          <Evento cx={124} cy={182} tipo="timer" rotulo={t('a cada 3 h', 'every 3 h')} />
          <Tarefa x={206} y={155} linhas={[t('Ler 8 fontes', 'Read 8 sources'), t('da rodada', 'for this run')]} tipo="servico" />
          <Gateway cx={424} cy={182} rotulo={t('É sobre mpox e o Rio?', 'Mpox in Rio?')} rotuloAbaixo={false} />
          <Tarefa x={506} y={155} linhas={[t('Extração por', 'Extract using'), t('heurística', 'heuristics')]} tipo="regra" />
          <Gateway
            cx={724}
            cy={182}
            rotulo={t('Faltou município ou total?', 'Municipality or total missing?')}
            rotuloAbaixo={false}
          />
          <Tarefa
            x={656}
            y={234}
            w={136}
            h={52}
            linhas={[t('Modelo de IA', 'AI model'), t('devolve JSON', 'returns JSON')]}
            tipo="servico"
          />
          <Tarefa
            x={806}
            w={160}
            y={155}
            linhas={[t('Deduplicar por', 'Deduplicate by'), t('título e URL', 'URL and title')]}
            tipo="dados"
          />

          <Tarefa
            x={56}
            y={358}
            w={176}
            linhas={[t('Regras fixas', 'Fixed rules'), t('9 verificações', '9 checks')]}
            tipo="regra"
          />
          <Gateway cx={302} cy={385} rotulo={t('Reprovada?', 'Rejected?')} rotuloAbaixo={false} />
          <Tarefa
            x={372}
            y={358}
            w={176}
            linhas={[t('Modelo de decisão', 'Decision model'), t('avalia o número', 'checks the number')]}
            tipo="servico"
          />
          <Gateway cx={618} cy={385} rotulo={t('Contradiz a regra?', 'Conflicts with rules?')} rotuloAbaixo={false} />
          <Tarefa x={688} y={335} w={150} h={50} linhas={[t('Confirmada', 'Confirmed')]} tipo="dados" />
          <Tarefa x={688} y={394} w={150} h={50} linhas={[t('Para revisão', 'For review')]} tipo="dados" />
          <Evento cx={900} cy={385} tipo="fim" rotulo={t('trilha de auditoria', 'audit trail')} />

          <Fluxo pontos={[[274, 68], [274, 155]]} tracejado />
          <Fluxo pontos={[[141, 182], [206, 182]]} />
          <Fluxo pontos={[[342, 182], [403, 182]]} />
          <Fluxo pontos={[[445, 182], [506, 182]]} rotulo={t('sim', 'yes')} rotuloEm={[475, 172]} />
          <Fluxo pontos={[[424, 203], [424, 235]]} rotulo={t('não', 'no')} rotuloEm={[446, 232]} />
          <Evento cx={424} cy={256} tipo="fim" rotulo={t('fora do escopo', 'out of scope')} />
          <Fluxo pontos={[[642, 182], [703, 182]]} />
          <Fluxo pontos={[[745, 182], [806, 182]]} rotulo={t('não', 'no')} rotuloEm={[776, 172]} />
          <Fluxo pontos={[[724, 203], [724, 234]]} rotulo={t('sim', 'yes')} rotuloEm={[742, 228]} />
          <Fluxo pontos={[[792, 260], [874, 260], [874, 209]]} />
          <Fluxo pontos={[[900, 209], [900, 320], [144, 320], [144, 358]]} />
          <Fluxo pontos={[[232, 385], [281, 385]]} />
          <Fluxo pontos={[[323, 385], [372, 385]]} rotulo={t('não', 'no')} rotuloEm={[348, 375]} />
          <Fluxo pontos={[[302, 406], [302, 431]]} rotulo={t('sim', 'yes')} rotuloEm={[322, 424]} />
          <Evento cx={302} cy={448} tipo="fim" />
          <Fluxo pontos={[[548, 385], [597, 385]]} />
          <Fluxo pontos={[[639, 385], [660, 385], [660, 360], [688, 360]]} rotulo={t('não', 'no')} rotuloEm={[672, 375]} />
          <Fluxo pontos={[[618, 406], [618, 419], [688, 419]]} rotulo={t('sim', 'yes')} rotuloEm={[650, 434]} />
          <Fluxo pontos={[[838, 360], [900, 360], [900, 368]]} />
          <Fluxo pontos={[[838, 419], [900, 419], [900, 402]]} />
        </Diagrama>

        <p>
          {t(
            'Nenhum total noticiado é somado indiscriminadamente. Para acumulados (“município chega a N casos”), o painel usa o maior valor (MAX) já citado — boletins subsequentes repetem o acumulado e somar multiplicaria os mesmos casos. Para incrementos (“N novos casos”), eles só entram na camada opcional quando publicados após a data do último boletim oficial, usando o máximo na janela aberta e expirando automaticamente na próxima atualização oficial. No cartão estadual, quando a SES-RJ está ativa, apenas deltas de municípios listados na planilha estadual são somados, para não duplicar casos que já compõem o resíduo estadual sem município. Sem a camada ligada, cartões e cores usam somente os dados oficiais.',
            'Reported totals are never summed blindly. For cumulative reports (“municipality reaches N cases”), the dashboard uses the highest count (MAX) cited — later bulletins repeat cumulative totals and adding them would double-count cases. For increments (“N new cases”), they only enter the optional layer when published strictly after the latest official bulletin date, taking the window maximum and expiring automatically on the next official update. On the statewide card when SES-RJ is active, only deltas from municipalities listed in the SES-RJ spreadsheet are added so cases already included in the unattributed state residual are never counted twice. With the layer off, cards and map colors use official data only.',
          )}
        </p>
        <p className="doc-subtitulo">{t('O que a heurística resolve antes do modelo', 'What the heuristics handle before the model')}</p>
        <p>
          {t(
            'Reconhecer município, números e natureza no título e no resumo é barato e determinístico. Cada matéria rende até três números: o total acumulado, os casos novos anunciados (inclusive por extenso, como “dois novos casos”, ou por ordinal, como “1º caso”) e os suspeitos. A contagem é lida na forma como a imprensa a nomeia — “396 casos”, “396 confirmações”, “o município 50 registram casos” —, não só na palavra “casos”. O modelo só é chamado quando a regra não encontra o município, o total ou os suspeitos. Isso mantém a maior parte das leituras reprodutível e reduz o custo por decisão.',
            'Recognizing municipalities, counts, and count types in headlines and summaries is inexpensive and deterministic. Each article yields up to three figures: the cumulative total, newly announced cases (spelled-out ones such as “two new cases” included, as are ordinals such as “first case”), and suspected cases. Counts are read in the words the press uses — “396 cases”, “396 confirmations”, “the city 50 report cases” — not only in the word “cases”. The model is called only when the rules cannot find the municipality, the total, or the suspected cases. This keeps most extractions reproducible and lowers the cost per decision.',
          )}
        </p>
        <p className="doc-subtitulo">{t('Linha estadual', 'Statewide totals')}</p>
        <p>
          {t(
            'Matéria de âmbito estadual (“o estado soma 418 casos”) não tem município e, por isso, nunca entra em nenhum município — ela forma uma linha própria, o total estadual noticiado, exibido à parte com fonte e data. Somar um total estadual dentro de um município seria atribuir casos a quem não os tem.',
            'A statewide article (“the state totals 418 cases”) has no municipality and therefore never counts toward one. It forms its own line, the reported statewide total, shown separately with its source and date. Adding a statewide total to a municipality would attribute cases to places that do not have them.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="processamento" aria-labelledby="processamento-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            06
          </span>
          <h2 id="processamento-titulo">{texto(INDICE[5].titulo)}</h2>
        </header>
        <p>
          {t(
            'Cada registro individual é traduzido em contagens por município. As regras de tradução são as que mudam o resultado, então estão todas declaradas aqui.',
            'Each individual record is translated into counts by municipality. The translation rules are what change the result, so all of them are declared here.',
          )}
        </p>
        <div className="doc-duas-colunas">
          <div>
            <h3>{t('Vínculo municipal', 'Municipality matching')}</h3>
            <p>
              {t(
                'O código de residência de seis dígitos é convertido para o código IBGE de sete. Registro cujo código não pertence aos 92 municípios fluminenses continua contando nas notificações do estado, mas não entra em nenhum município.',
                'The six-digit municipality-of-residence code is converted to the seven-digit IBGE code. A record whose code does not belong to one of the 92 municipalities of Rio de Janeiro state still counts toward state notifications, but it is not assigned to any municipality.',
              )}
            </p>
            <h3>{t('Classificação final', 'Final classification')}</h3>
            <p>
              {t(
                'Um é caso confirmado, dois é descartado, três é provável. Os códigos quatro, cinco, seis e oito entram como sem classificação. Nada é reclassificado pelo painel.',
                'One means confirmed, two discarded, three probable. Codes four, five, six, and eight count as unclassified. The dashboard reclassifies nothing.',
              )}
            </p>
          </div>
          <div>
            <h3>{t('Óbito, internação e UTI', 'Death, hospitalization, and ICU')}</h3>
            <p>
              {t('Óbito é apenas a evolução um, óbito pelo agravo. Óbito por outra causa não conta. Internação e UTI são contadas ', 'Death is only outcome one, death from the disease. Death from another cause does not count. Hospitalization and ICU admission are counted ')}
              <strong>{t('somente entre casos confirmados', 'only among confirmed cases')}</strong>
              {t(
                ': incluir descartados inflava a taxa de 5,2% para 19%, um número que não compara com a literatura.',
                ': including discarded cases inflated the rate from 5.2% to 19%, a number that does not compare with the literature.',
              )}
            </p>
            <h3>{t('Oportunidade e semana epidemiológica', 'Timeliness and epidemiological week')}</h3>
            <p>
              {t(
                'A diferença entre notificação e conclusão define se o caso foi encerrado e se foi em até 60 dias. Sem data de conclusão, o caso é contado como em aberto.',
                'The interval between notification and closure determines whether the case was closed and whether it was closed within 60 days. Without a closure date, the case counts as open.',
              )}
            </p>
            <p>
              {t(
                'A semana epidemiológica segue a convenção publicada no calendário de notificação do Sinan, do Ministério da Saúde, que diz literalmente: “por convenção internacional as semanas epidemiológicas são contadas de domingo a sábado. A primeira semana do ano é aquela que contém o maior número de dias de janeiro e a última a que contém o maior número de dias de dezembro”.',
                'Epidemiological weeks follow the convention in the Sinan notification calendar published by the Ministry of Health, which states: “by international convention, epidemiological weeks run from Sunday to Saturday. The first week of the year is the one containing the most days in January, and the last is the one containing the most days in December.”',
              )}
            </p>
            <p>{t('Daí decorrem três consequências que costumam ser lidas errado:', 'Three consequences follow, and they are often misread:')}</p>
            <ul className="doc-lista">
              <li>
                {t('O ano tem ', 'A year has ')}
                <strong>{t('52 ou 53 semanas', '52 or 53 weeks')}</strong>
                {t(
                  '. Em 2025 são 53 (a última vai de 28/12/2025 a 03/01/2026); em 2026 são 52.',
                  '. In 2025 there are 53 (the last runs from December 28, 2025, to January 3, 2026); in 2026 there are 52.',
                )}
              </li>
              <li>
                {t('A numeração ', 'The numbering ')}
                <strong>{t('não é a da semana ISO 8601', 'is not the ISO 8601 week')}</strong>
                {t(
                  ', que começa na segunda-feira. Em 2026, a SE 1 vai de 04/01 a 10/01, enquanto a semana ISO 1 vai de 29/12/2025 a 04/01/2026.',
                  ', which starts on Monday. In 2026, epidemiological week 1 runs from January 4 to 10, while ISO week 1 runs from December 29, 2025, to January 4, 2026.',
                )}
              </li>
              <li>
                {t(
                  'Como a semana atravessa o ano, os primeiros dias de janeiro podem pertencer à última semana do ano anterior: 01 a 03/01/2026 são SE 53 de 2025, não SE 1 de 2026.',
                  'Because a week crosses the year boundary, the first days of January can belong to the previous year’s last week: January 1 to 3, 2026, are epidemiological week 53 of 2025, not week 1 of 2026.',
                )}
              </li>
            </ul>
            <p>
              {t(
                'A semana é calculada a partir da data dos primeiros sintomas, com a data de notificação como reserva. A regra é conferida, dia a dia, contra as datas publicadas pelo Ministério da Saúde para 2025 e 2026, e a verificação roda junto com o projeto.',
                'The week is calculated from the symptom onset date, falling back to the notification date. The rule is checked day by day against the dates published by the Ministry of Health for 2025 and 2026, and the check runs with the project.',
              )}
            </p>
          </div>
        </div>
      </section>

      <section className="doc-secao" id="estatistica" aria-labelledby="estatistica-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            07
          </span>
          <h2 id="estatistica-titulo">{texto(INDICE[6].titulo)}</h2>
        </header>
        <p>
          {t(
            'Seis indicadores, cada um com numerador e denominador explícitos. A escolha segue o painel de vigilância descrito em Ferraz et al., ',
            'Six indicators, each with an explicit numerator and denominator. The choice follows the surveillance dashboard described in Ferraz et al., ',
          )}
          <em>Ciência &amp; Saúde Coletiva</em> 2024.
        </p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">{t('Indicador', 'Indicator')}</th>
                <th scope="col">{t('Fórmula', 'Formula')}</th>
                <th scope="col">{t('Para que serve', 'What it is for')}</th>
              </tr>
            </thead>
            <tbody>
              {FORMULAS.map((f) => (
                <tr key={f.indicador[0]}>
                  <th scope="row">{texto(f.indicador)}</th>
                  <td>
                    <code>{texto(f.formula)}</code>
                    <span className="met-denominador">{texto(f.denominador)}</span>
                  </td>
                  <td>{texto(f.serve)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="doc-subtitulo">{t('Regras de leitura', 'Reading rules')}</p>
        <div className="doc-ressalvas">
          <div>
            <strong>{t('Base pequena não vira percentual', 'A small base does not become a percentage')}</strong>
            {t(
              'Quando o numerador é menor que 5 ou o denominador menor que 30, a comparação com o estado é substituída por um aviso de base insuficiente. Sem isso, um óbito em 67 casos apareceria como “515% acima do estado”, que lê como alarme e não como incerteza.',
              'When the numerator is below 5 or the denominator below 30, the comparison with the state is replaced by an insufficient-base notice. Otherwise one death in 67 cases would appear as “515% above the state”, which reads as an alarm rather than as uncertainty.',
            )}
          </div>
          <div>
            <strong>{t('Cada métrica tem um sentido', 'Each metric has a direction')}</strong>
            {t(
              'Incidência, letalidade, mortalidade e casos sem classificação são melhores quando menores. Encerramento em 60 dias é melhor quando maior. Internação é apresentada sem juízo de valor. A cor segue o sentido, não a direção da seta.',
              'Incidence, case fatality, mortality, and unclassified cases are better when lower. Closure within 60 days is better when higher. Hospitalization is shown without a value judgment. Color follows the direction of better, not the direction of the arrow.',
            )}
          </div>
          <div>
            <strong>{t('Nada é estimado', 'Nothing is estimated')}</strong>
            {t(
              'Não há imputação de caso faltante, suavização de série, correção por atraso de notificação nem projeção. Um valor ausente aparece como ausente.',
              'There is no imputation of missing cases, no series smoothing, no correction for reporting delay, and no projection. A missing value appears as missing.',
            )}
          </div>
        </div>
        <p>
          {t(
            'A população é a do Censo de referência de 2021, usada como denominador fixo. O painel não corrige crescimento populacional nem ajusta por faixa de idade, o que significa que incidência e mortalidade são brutas, comparáveis entre si dentro do estado, mas não com coeficientes ajustados de publicações epidemiológicas.',
            'Population comes from the 2021 reference census and is used as a fixed denominator. The dashboard does not correct for population growth or adjust by age group, which means incidence and mortality are crude figures: comparable to each other within the state, but not to adjusted coefficients from epidemiological publications.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="qualidade" aria-labelledby="qualidade-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            08
          </span>
          <h2 id="qualidade-titulo">{texto(INDICE[7].titulo)}</h2>
        </header>
        <p>
          {t(
            'Todo número extraído de notícia passa por duas instâncias antes de ser publicado. Primeiro as regras determinísticas, que barram o que é impossível. Depois o modelo de decisão, que não escreve texto. Ele responde perguntas tipadas, como se o texto trata de mpox, se o número aparece associado a casos e se é o acumulado do município, e devolve uma probabilidade para cada uma.',
            'Every number extracted from news passes two instances before publication. First the deterministic rules, which block what is impossible. Then the decision model, which writes no text. It answers typed questions, such as whether the text is about mpox, whether the number appears tied to cases, and whether it is the municipality’s cumulative total, and returns a probability for each one.',
          )}
        </p>
        <ol className="doc-passos">
          {REGRAS.map((r) => (
            <li key={r[0]}>{texto(r)}</li>
          ))}
        </ol>
        <p className="doc-subtitulo">{t('O limite do modelo', 'The limit on the model')}</p>
        <p>
          {t(
            'A confiança final é a média entre a avaliação das regras e a probabilidade que o modelo devolve para cada pergunta, acrescida de um pequeno bônus de concordância e limitada a 95%. O modelo nunca promove um número acima do que as regras permitiram. Se ele discordar, o veredito cai para revisão com confiança de no máximo 50%, e o motivo fica registrado. A lógica é assimétrica de propósito: uma alucinação não pode transformar dado ruim em dado confiável.',
            'Final confidence is the mean of the rule score and the probability the model returns for each question, plus a small agreement bonus, capped at 95%. The model never raises a number above what the rules allowed. If it disagrees, the verdict falls to review with confidence of at most 50%, and the reason is recorded. The logic is asymmetric on purpose: a hallucination cannot turn bad data into reliable data.',
          )}
        </p>
        <p className="doc-subtitulo">{t('Segunda leitura', 'Second reading')}</p>
        <p>
          {t(
            'Itens que o modelo de decisão marca para revisão entram numa fila de segunda leitura, lida ao fim de cada coleta com teto de cinco itens por rodada e restrita a ocorrências com total, casos novos ou suspeitos acima de zero. O parecer vem de um segundo modelo e entra na trilha como uma linha própria, fora da cadeia da ocorrência e referenciando a decisão revisada, com confiança limitada a 50%. Ele apenas informa se corrobora a dúvida do modelo de decisão ou diverge dela. Promover, rejeitar ou fechar o item continua sendo trabalho de revisão humana. O veredito publicado vem só da cadeia oficial de decisões, nunca da segunda leitura. Falha do modelo não bloqueia a fila, apenas deixa o item para a rodada seguinte. Quando o próprio modelo de decisão caiu para o clef-flash, a linha registra que a segunda leitura não é independente.',
            'Items the decision model marks for review enter a second-reading queue, read at the end of each collection with a cap of five items per run and restricted to occurrences with a total, new, or suspected count above zero. The opinion comes from a second model and enters the trail as its own row, outside the occurrence chain and referencing the decision under review, with confidence capped at 50%. It only states whether it corroborates the decision model’s doubt or diverges from it. Promoting, rejecting, or closing the item remains human review work. The published verdict comes only from the official decision chain, never from the second reading. A model failure does not block the queue, it only leaves the item for the next run. When the decision model itself fell back to clef-flash, the row records that the second reading is not independent.',
          )}
        </p>
        <p>
          {t(
            'Cada decisão guarda escopo, referência, veredito, confiança, motivo e qual modelo a produziu. A trilha é exposta em ',
            'Each decision stores the scope, reference, verdict, confidence, reason, and which model produced it. The audit trail is exposed at ',
          )}
          <code>/api/decisions</code>
          {t(
            ' e alimenta a seção de confiança dos dados no painel. Além disso, cada sinal precoce é acompanhado contra atualizações oficiais posteriores em ',
            ' and feeds the dashboard’s data confidence section. In addition, each early signal is tracked against subsequent official updates at ',
          )}
          <code>/api/validacao</code>
          {t(
            ', medindo precisão e antecedência (o tempo até o cron registrar a confirmação oficial; a amostra inclui apenas sinais acima da base oficial na detecção, e sinais não confirmados em 21 dias saem da camada ativa).',
            ', measuring precision and lead time (time until the scheduled check detects official confirmation; the sample only includes signals above the official baseline at detection, and signals unconfirmed after 21 days leave the active layer).',
          )}
        </p>
        <p className="doc-subtitulo">{t('Auditoria constante', 'Continuous auditing')}</p>
        <p>
          {t(
            'A cada coleta, o painel relê as matérias recentes com a extração atual e corrige o que mudou — a extração evolui, e uma leitura antiga não pode ficar errada para sempre. Também roda checagens cruzadas que não dependem de matéria nova: matérias gravadas com zero que trazem contagem de casos no próprio texto, que a releitura ainda vai corrigir. Matéria sem contagem nenhuma — vacinação, óbito, percentual — não é achado: é característica do material, e o painel não a trata como falha de leitura. Cada achado vira uma decisão de auditoria registrada, de modo que a seção de confiança mostra que a vigilância é contínua, não pontual.',
            'On every collection run, the dashboard re-reads recent articles with the current extraction and corrects what changed — extraction improves, and an old reading cannot stay wrong forever. It also runs cross-checks that do not depend on new articles: rows stored as zero whose own text carries a case count, which the re-read will fix. An article with no count at all — vaccination, deaths, percentages — is not a finding: it is a property of the material, and the dashboard does not treat it as an extraction failure. Each finding becomes a recorded audit decision, so the confidence section shows that monitoring is continuous, not occasional.',
          )}
        </p>
        <p className="doc-subtitulo">{t('Perfil dos casos', 'Case profile')}</p>
        <p>
          {t(
            'Sexo e faixa etária vêm só do registro oficial, agregados por município e ano. Notícia não traz esses campos, então a camada de notícias fica de fora desse recorte — forçar a divisão criaria números que não fecham com os cartões. O bloco de perfil declara a origem no título. Ao lado dele, o bloco de indicadores da SES-RJ reproduz os agregados como a própria fonte os publica, sem recálculo; cada grupo que é um painel estático do boletim aparece marcado como recorte da fonte, porque não acompanha o filtro de ano.',
            'Sex and age group come only from official records, aggregated by municipality and year. News does not carry those fields, so the news layer stays out of this breakdown — forcing the split would create numbers that do not add up to the cards. The profile block names its source in the heading. Next to it, the SES-RJ indicator block reproduces aggregates exactly as the source publishes them, without recalculation; every group that is a static bulletin panel is marked as a source snapshot because it does not follow the year filter.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="apresentacao" aria-labelledby="apresentacao-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            09
          </span>
          <h2 id="apresentacao-titulo">{texto(INDICE[8].titulo)}</h2>
        </header>
        <p>
          {t(
            'A interface não recalcula nada. Toda agregação acontece no servidor, e o navegador recebe o painel já montado, com filtro opcional por município. Clicar em um município refaz a consulta no servidor em vez de filtrar no cliente, o que mantém uma única fonte de verdade para os números.',
            'The interface recalculates nothing. All aggregation happens on the server, and the browser receives the dashboard already assembled, with an optional municipality filter. Clicking a municipality issues a new server query instead of filtering on the client, which keeps a single source of truth for the numbers.',
          )}
        </p>
        <p>
          {t(
            'Os cartões do panorama mostram um número por indicador, cada um com a fonte e a data ao lado, preferindo a publicação da SES-RJ. Abaixo deles, a nota de cobertura diz quantos municípios a planilha estadual resolve, quanto ela soma do total e quantos casos ficam sem município atribuível; um registro de fontes mostra a idade da última captura e avisa quando ela passa de 48 horas.',
            'The overview cards show one number per indicator, each with its source and date alongside, preferring the SES-RJ publication. Below them, the coverage note says how many municipalities the state spreadsheet resolves, how much of the total it sums, and how many cases remain without an attributable municipality; a source log shows the age of the last capture and warns when it passes 48 hours.',
          )}
        </p>
        <div className="doc-duas-colunas">
          <div>
            <h3>{t('Mapa', 'Map')}</h3>
            <p>
              {t(
                'Por padrão, os municípios são preenchidos apenas pelos casos confirmados oficiais em cinco faixas: a publicação da SES-RJ quando existe, o e-SUS Sinan caso contrário, sempre identificados na legenda, e município ausente da planilha estadual fica tracejado sem cor de caso. Quando o usuário ativa a camada opcional "Oficial + Notícias auditadas", os sinais auditados também entram na legenda e no preenchimento municipal — identificados no tooltip e na nota da camada —, enquanto notícias ficam fora das cores no modo oficial padrão. Os nomes são desenhados pelo próprio painel, com detecção de colisão, e o rótulo de cada município é posicionado no centro do maior círculo inscrito na sua área — o que evita, por exemplo, que o rótulo da capital caia dentro da baía de Guanabara.',
                'By default, municipalities are shaded solely by official confirmed cases in five bands: the SES-RJ publication when available, e-SUS Sinan otherwise, always identified in the legend, while a municipality missing from the state spreadsheet receives a dashed outline with no case shading. When the user enables the optional "Official + Audited news" layer, audited signals also update the legend and municipal shading — clearly labeled in tooltips and the layer summary — whereas news stays out of map colors in the default official mode. Names are drawn by the dashboard itself, with collision detection, and each municipality label sits at the center of the largest circle inscribed in its area — which prevents, for example, the capital’s label from falling inside Guanabara Bay.',
              )}
            </p>
          </div>
          <div>
            <h3>{t('Custo e resiliência', 'Cost and resilience')}</h3>
            <p>
              {t(
                'As respostas da API ficam em cache de borda por cinco minutos e o cliente consulta a cada três minutos, pausando quando a aba está oculta e recuando progressivamente em caso de falha. Página e arquivos estáticos não passam pelo servidor de aplicação, então o painel continua abrindo mesmo se a cota de requisições se esgotar — nesse caso apenas os números param de atualizar até o dia seguinte.',
                'API responses are cached at the edge for five minutes and the client polls every three minutes, pausing while the tab is hidden and backing off progressively on failure. The page and static files bypass the application server, so the dashboard keeps loading even if the request quota runs out — in that case only the numbers stop updating until the next day.',
              )}
            </p>
          </div>
        </div>
      </section>

      <section className="doc-secao" id="modelos" aria-labelledby="modelos-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            10
          </span>
          <h2 id="modelos-titulo">{texto(INDICE[9].titulo)}</h2>
        </header>
        <p>
          {t(
            'Três papéis usam modelos de linguagem, todos de leitura, não de redação. Nenhum texto publicado no painel é escrito por modelo, e nenhum número é definido por ele.',
            'Three roles use language models, all for reading, not writing. No text published on the dashboard is written by a model, and no number is set by one.',
          )}
        </p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">{t('Papel', 'Role')}</th>
                <th scope="col">{t('Modelo', 'Model')}</th>
                <th scope="col">{t('Laboratório', 'Lab')}</th>
                <th scope="col">{t('O que faz', 'What it does')}</th>
              </tr>
            </thead>
            <tbody>
              {MODELOS.map((m) => (
                <tr key={m.papel[0]}>
                  <th scope="row">{texto(m.papel)}</th>
                  <td>
                    <code>{m.modelo}</code>
                  </td>
                  <td>{texto(m.laboratorio)}</td>
                  <td>{texto(m.faz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {t(
            'O modelo de decisão em uso é o d1.3-ultra, servido por HTTP por um provedor externo. Quando ele não responde, a auditoria tenta o clef-flash pelo binding de IA da Cloudflare e, por último, um modelo de chat pelo mesmo binding, o llama-3.3-70b-instruct. A decisão registra qual dos três respondeu, e a segunda leitura da fila de revisão usa sempre o clef-flash.',
            'The decision model in use is d1.3-ultra, served over HTTP by an external provider. When it does not respond, the audit tries clef-flash on the Cloudflare AI binding and, as a last resort, a chat model on the same binding, llama-3.3-70b-instruct. The decision records which of the three answered, and the second reading of the review queue always uses clef-flash.',
          )}
        </p>
        <p className="doc-nota">
          {t(
            'Os modelos de reserva existem porque a indisponibilidade de um modelo não pode interromper a coleta de um painel de saúde pública. Quando todos falham, a coleta continua com o resultado das regras, e o campo que registra qual modelo decidiu mostra exatamente isso.',
            'Fallback models exist because a model outage cannot interrupt collection for a public health dashboard. When all of them fail, collection continues with the rules’ result, and the field that records which model decided shows exactly that.',
          )}
        </p>
      </section>

      <section className="doc-secao" id="limitacoes" aria-labelledby="limitacoes-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            11
          </span>
          <h2 id="limitacoes-titulo">{texto(INDICE[10].titulo)}</h2>
        </header>
        <p>
          {t(
            'O que o painel não faz é parte da metodologia, não uma omissão.',
            'What the dashboard does not do is part of the methodology, not an omission.',
          )}
        </p>
        <ul className="doc-lista">
          <li>
            <strong>{t('Não há recorte por bairro.', 'There is no neighborhood breakdown.')}</strong>{' '}
            {t(
              'Os microdados oficiais trazem apenas o município de residência. Ao ampliar até o nível de rua, o mapa mostra bairros do OpenStreetMap como referência geográfica, sem cor por casos.',
              'The official records carry only the municipality of residence. When zoomed to street level, the map shows OpenStreetMap neighborhoods as geographic reference, with no case shading.',
            )}
          </li>
          <li>
            <strong>{t('Residência não é local de infecção.', 'Residence is not the place of infection.')}</strong>{' '}
            {t(
              'Um caso notificado no Rio pode ter sido infectado em outro município ou em outro estado.',
              'A case notified in Rio may have been infected in another municipality or another state.',
            )}
          </li>
          <li>
            <strong>{t('Notícia não é fonte oficial.', 'News is not an official source.')}</strong>{' '}
            {t(
              'A camada noticiosa tem veredito e confiança próprios: no modo oficial padrão não altera nenhum total e só sobrepõe sinais precoces quando o usuário ativa a camada opcional "Oficial + Notícias auditadas".',
              'The news layer has its own verdicts and confidence: in the default official mode it never alters any total and only overlays early signals when the user enables the optional "Official + Audited news" view.',
            )}
          </li>
          <li>
            <strong>
              {t(
                'A planilha municipal da SES-RJ não cobre o estado inteiro.',
                'The SES-RJ municipal spreadsheet does not cover the whole state.',
              )}
            </strong>{' '}
            {t(
              'Município fora dela aparece sem cor de caso, e a diferença entre o total estadual e a soma municipal fica sem atribuição.',
              'A municipality outside it appears without case shading, and the difference between the state total and the municipal sum stays unassigned.',
            )}
          </li>
          <li>
            <strong>{t('Parte dos painéis do boletim é estática.', 'Some bulletin panels are static.')}</strong>{' '}
            {t(
              'Os grupos marcados como recorte da fonte não acompanham o filtro de ano.',
              'Groups marked as source snapshots do not follow the year filter.',
            )}
          </li>
          <li>
            <strong>
              {t('Subnotificação e atraso de digitação existem.', 'Underreporting and reporting delays exist.')}
            </strong>{' '}
            {t(
              'O painel reflete o que foi digitado no sistema oficial, não a ocorrência real.',
              'The dashboard reflects what was entered in the official system, not what actually occurred.',
            )}
          </li>
          <li>
            <strong>{t('A varredura leva cerca de 19 horas.', 'A scan takes about 19 hours.')}</strong>{' '}
            {t(
              'Entre a publicação do dado pelo Ministério e a atualização no painel há essa defasagem.',
              'That lag sits between the Ministry’s release and the dashboard update.',
            )}
          </li>
          <li>
            <strong>{t('A série é substituída a cada varredura.', 'The series is replaced on every scan.')}</strong>{' '}
            {t(
              'O painel guarda o retrato mais recente, não um histórico de versões do mesmo dado.',
              'The dashboard keeps the most recent snapshot, not a version history of the same data.',
            )}
          </li>
          <li>
            <strong>{t('Incidência e mortalidade são brutas.', 'Incidence and mortality are crude.')}</strong>{' '}
            {t(
              'Não há ajuste por idade nem padronização, o que limita a comparação com coeficientes de publicações epidemiológicas.',
              'There is no age adjustment or standardization, which limits comparison with coefficients from epidemiological publications.',
            )}
          </li>
        </ul>
      </section>

      <section className="doc-fontes" aria-labelledby="referencias-titulo">
        <h2 id="referencias-titulo">{t('Referências', 'References')}</h2>
        <ul>
          <li>
            <a
              href="https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox"
              target="_blank"
              rel="noopener"
            >
              Mpox
            </a>
            <span>{t('Ministério da Saúde', 'Ministry of Health')}</span>
          </li>
          <li>
            <a
              href="https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox"
              target="_blank"
              rel="noopener"
            >
              {t('API de dados abertos — vigilância de mpox', 'Open data API — mpox surveillance')}
            </a>
            <span>{t('Ministério da Saúde', 'Ministry of Health')}</span>
          </li>
          <li>
            <a href="https://cisshiny.saude.rj.gov.br/mpox/" target="_blank" rel="noopener">
              {t('Painel de Monitoramento de mpox', 'Painel de Monitoramento de mpox')}
            </a>
            <span>
              {t(
                'Secretaria de Estado de Saúde do Rio de Janeiro',
                'Rio de Janeiro State Health Department',
              )}
            </span>
          </li>
          <li>
            <a
              href="https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/2024/nota-tecnica-no-29-2024-dathi-svsa-ms.pdf"
              target="_blank"
              rel="noopener"
            >
              {t(
                'Nota Técnica nº 29/2024-DATHI/SVSA/MS',
                'Technical Note No. 29/2024-DATHI/SVSA/MS (in Portuguese)',
              )}
            </a>
            <span>{t('Ministério da Saúde', 'Ministry of Health')}</span>
          </li>
          <li>
            <span className="met-referencia">
              Ferraz et al. Indicadores de vigilância da mpox. <em>Ciência &amp; Saúde Coletiva</em>,
              2024;29:e04142024.
            </span>
          </li>
          <li>
            <a href="https://www.ibge.gov.br/" target="_blank" rel="noopener">
              {t('População residente e malha municipal', 'Resident population and municipal boundaries')}
            </a>
            <span>IBGE</span>
          </li>
        </ul>
        <p className="doc-rodape">
          {t(
            'Esta página descreve o comportamento do sistema em produção. Quando uma regra de coleta, cálculo ou auditoria muda, ela muda aqui na mesma alteração.',
            'This page describes how the system behaves in production. When a collection, calculation, or audit rule changes, it changes here in the same edit.',
          )}
        </p>
      </section>
    </div>
  );
}
