import { useEffect } from 'react';
import { Diagrama, Evento, Fluxo, Gateway, Nota, Raia, Tarefa } from '../components/bpmn';
import IndicePagina from '../components/IndicePagina';

/**
 * Metodologia do painel. A página descreve o que o código faz hoje: a coleta do
 * painel estadual em worker/ses-rj.ts, a validação e a retenção da publicação em
 * worker/publicacao-ses-rj.ts, a coleta federal em worker/sinan.ts e
 * worker/coletor.ts, a auditoria em worker/decisoes.ts e as fórmulas em
 * src/components/Indicadores.tsx. Se uma dessas regras mudar, esta página muda na
 * mesma alteração — ela é a versão legível do pipeline, não uma descrição de intenção.
 */

const INDICE = [
  { id: 'principios', titulo: 'Princípios' },
  { id: 'fontes', titulo: 'De onde vêm os dados' },
  { id: 'coleta-oficial', titulo: 'Coleta federal (e-SUS Sinan)' },
  { id: 'coleta-estadual', titulo: 'Coleta estadual (SES-RJ)' },
  { id: 'coleta-noticias', titulo: 'Coleta de notícias' },
  { id: 'processamento', titulo: 'Processamento' },
  { id: 'estatistica', titulo: 'Análise estatística' },
  { id: 'qualidade', titulo: 'Controle de qualidade' },
  { id: 'apresentacao', titulo: 'Apresentação' },
  { id: 'modelos', titulo: 'Modelos de IA' },
  { id: 'limitacoes', titulo: 'Limitações' },
];

const FONTES = [
  {
    fonte: 'SES-RJ — Painel de Monitoramento de mpox',
    fornece: 'Totais do estado no ano, casos por município de residência, série semanal e perfis publicados (faixa etária, raça/cor, orientação sexual, sintomas e clados).',
    ritmo: 'Lida a cada 3 horas, como o visitante vê; publicada só depois de validada',
  },
  {
    fonte: 'e-SUS Sinan — API de dados abertos do Ministério da Saúde',
    fornece: 'Microdados de notificação individual de mpox, com classificação final, evolução, internação e datas.',
    ritmo: 'Varredura contínua de 76 páginas de 1.000 registros',
  },
  {
    fonte: '24 fontes de notícia e boletim',
    fornece: 'Menções à doença, totais citados por município e comunicados oficiais.',
    ritmo: '8 fontes por rodada, a cada 3 horas; ciclo completo em 15 horas',
  },
  {
    fonte: 'IBGE — agregado 6579, variável 9324',
    fornece: 'População residente dos 92 municípios fluminenses, referência 2021.',
    ritmo: 'Estática, usada como denominador fixo',
  },
  {
    fonte: 'IBGE — malha territorial municipal',
    fornece: 'Limites e centróides dos municípios para o mapa.',
    ritmo: 'Estática',
  },
  {
    fonte: 'OpenStreetMap',
    fornece: 'Mapa base, do estado até o nível de rua.',
    ritmo: 'Tiles servidos sob demanda',
  },
];

const FORMULAS = [
  {
    indicador: 'Incidência',
    formula: 'confirmados ÷ população × 100.000',
    denominador: 'População IBGE',
    serve: 'Intensidade da doença no território, comparável entre municípios de tamanhos diferentes.',
  },
  {
    indicador: 'Letalidade',
    formula: 'óbitos ÷ confirmados × 100',
    denominador: 'Casos confirmados',
    serve: 'Gravidade entre quem adoeceu. Responde se o cuidado está chegando a tempo.',
  },
  {
    indicador: 'Mortalidade',
    formula: 'óbitos ÷ população × 100.000',
    denominador: 'População IBGE',
    serve: 'Impacto na população inteira, não apenas entre os doentes.',
  },
  {
    indicador: 'Sem classificação',
    formula: 'sem classificação ÷ notificações × 100',
    denominador: 'Notificações',
    serve: 'Qualidade do dado. Quanto maior, menos confiável é o retrato do território.',
  },
  {
    indicador: 'Encerrados em 60 dias',
    formula: 'encerrados em até 60 dias ÷ encerrados × 100',
    denominador: 'Casos encerrados',
    serve: 'Oportunidade da vigilância. Mede se o caso é fechado, não se foi notificado.',
  },
  {
    indicador: 'Internações',
    formula: 'hospitalizados ÷ confirmados × 100',
    denominador: 'Casos confirmados',
    serve: 'Gravidade da doença na rede assistencial.',
  },
];

const REGRAS = [
  'Total acima da população do município: rejeitada.',
  'Total acima de 5 milhões de casos: rejeitada, por incompatibilidade com a escala do agravo.',
  'Matéria sobre dengue, zika, chikungunya, influenza, covid ou sarampo que não menciona mpox: rejeitada.',
  'Número com formato de ano, entre 1990 e 2100: revisar.',
  'Número que não aparece em dígitos no texto, só por extenso ou inferido: revisar.',
  'Número que aparece associado a doses de vacina, e não a casos: revisar.',
  'Título que cita um ano diferente do ano da matéria: revisar.',
  'Total abaixo da metade do maior já noticiado para o município: revisar, porque pode ser um recorte parcial.',
  'Total igual ao maior já registrado: confirmada, porque é assim que boletins acumulados repetem o número.',
];

const MODELOS = [
  {
    papel: 'Ler a notícia',
    modelo: 'llama-4-scout',
    laboratorio: 'Meta (modelo gratuito)',
    faz: 'Recebe título e resumo e devolve município, total, casos novos, suspeitos, natureza e escopo em JSON. Escolhido por acertar os três casos reais que falharam antes, em ~1,5 s por chamada.',
  },
  {
    papel: 'Reserva da leitura',
    modelo: 'ampersand-v0.1',
    laboratorio: 'humansand (modelo gratuito)',
    faz: 'Assume a mesma tarefa quando o modelo principal não responde.',
  },
  {
    papel: 'Auditar o número',
    modelo: 'd1.2-ultra',
    laboratorio: 'Liquid AI',
    faz: 'Responde, com probabilidade calibrada, se a matéria é sobre mpox, se o número confere e se é o acumulado do município.',
  },
  {
    papel: 'Reserva da auditoria',
    modelo: 'clef-flash',
    laboratorio: 'Cloudflare',
    faz: 'Cumpre o mesmo papel da auditoria quando o modelo principal está indisponível.',
  },
];

export default function Metodologia() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="pagina metodologia">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">Metodologia</p>
        <h1>Como este painel é feito</h1>
        <p className="abertura-lede">
          Da notificação individual no e-SUS Sinan ao número que aparece no mapa, cada etapa segue
          uma regra escrita. Esta página mostra as regras, as fórmulas e o que o painel
          deliberadamente não faz.
        </p>
        <div className="met-resumo">
          <div>
            <strong>3</strong>
            <span>camadas de dado: SES-RJ, Sinan e noticiosa</span>
          </div>
          <div>
            <strong>24</strong>
            <span>fontes de notícia monitoradas</span>
          </div>
          <div>
            <strong>92</strong>
            <span>municípios com denominador populacional</span>
          </div>
          <div>
            <strong>6</strong>
            <span>indicadores com fórmula declarada</span>
          </div>
        </div>
      </section>

      <IndicePagina itens={INDICE} rotulo="Seções desta página" />

      <section className="doc-secao" id="principios" aria-labelledby="principios-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            01
          </span>
          <h2 id="principios-titulo">Princípios</h2>
        </header>
        <ul className="doc-lista">
          <li>
            Nenhum número é digitado à mão. Tudo entra por coleta automática, e a origem fica
            gravada junto.
          </li>
          <li>
            Todo número é rastreável até o registro que o originou ou até a matéria que o citou.
          </li>
          <li>
            A inteligência artificial não decide o que é verdade. Ela audita, e só pode reduzir a
            confiança de um número.
          </li>
          <li>O que não é medido não é estimado. Não há imputação, projeção ou correção por modelo.</li>
          <li>
            O dado oficial é do município de residência, não do local de infecção. O painel diz isso
            onde a diferença importa.
          </li>
        </ul>
      </section>

      <section className="doc-secao" id="fontes" aria-labelledby="fontes-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            02
          </span>
          <h2 id="fontes-titulo">De onde vêm os dados</h2>
        </header>
        <p>O painel combina três camadas com pesos diferentes, e nunca as mistura num mesmo total.</p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">Fonte</th>
                <th scope="col">O que fornece</th>
                <th scope="col">Ritmo</th>
              </tr>
            </thead>
            <tbody>
              {FONTES.map((f) => (
                <tr key={f.fonte}>
                  <th scope="row">{f.fonte}</th>
                  <td>{f.fornece}</td>
                  <td>{f.ritmo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="doc-nota">
          O número preferencial de cada indicador vem da SES-RJ quando ela publica o mesmo recorte.
          O Sinan assume onde a publicação estadual não chega, como o histórico municipal acumulado
          e os indicadores de vigilância. As notícias não entram em nenhum total: formam uma camada
          separada, com veredito próprio, para mostrar o que está sendo divulgado antes de o dado
          oficial ser atualizado.
        </p>
      </section>

      <section className="doc-secao" id="coleta-oficial" aria-labelledby="coleta-oficial-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            03
          </span>
          <h2 id="coleta-oficial-titulo">Coleta federal (e-SUS Sinan)</h2>
        </header>
        <p>
          A API do Ministério da Saúde entrega cerca de 75 mil notificações nacionais em 76 páginas
          de mil registros. Ela não aceita filtro por unidade federativa e não devolve nada agregado.
          Baixar tudo de uma vez não cabe no limite de sub-requisições de uma execução, então a
          varredura é contínua: cada hora o sistema lê quatro páginas, agrega em memória apenas os
          residentes do Rio de Janeiro e grava o progresso. Uma passagem completa leva cerca de 19
          horas.
        </p>

        <Diagrama
          altura={400}
          titulo="Figura 1 — Ingestão dos microdados oficiais, uma página por vez"
          descricao="Fluxo em três raias. O Ministério da Saúde fornece a API. A coleta agendada lê uma página de mil registros por hora, descarta quem não reside no Rio de Janeiro, agrega os residentes ao acumulado do município e grava a série com o progresso. Quando a página volta com menos de mil registros, a varredura termina e os totais são publicados."
        >
          <Raia y={0} altura={92} titulo="Origem" />
          <Raia y={92} altura={208} titulo="Coleta agendada" />
          <Raia y={300} altura={100} titulo="Publicação" />

          <Tarefa x={206} y={20} w={136} h={52} linhas={['API de dados abertos', 'e-SUS Sinan']} tipo="servico" />
          <Nota
            x={392}
            y={42}
            linhas={[
              '~75 mil notificações nacionais',
              '76 páginas de 1.000 registros',
              'sem filtro por UF, sem agregação',
            ]}
          />

          <Evento cx={124} cy={170} tipo="timer" rotulo="a cada hora" />
          <Tarefa x={206} y={143} linhas={['Ler 1 página', '(1.000 registros)']} tipo="servico" />
          <Gateway cx={424} cy={170} rotulo="Residente no RJ?" rotuloAbaixo={false} />
          <Tarefa x={506} y={143} linhas={['Agregar ao acumulado', 'do município']} tipo="regra" />
          <Tarefa x={656} y={143} linhas={['Gravar série', 'e progresso']} tipo="dados" />
          <Gateway cx={874} cy={170} rotulo="Varredura completa?" rotuloAbaixo={false} />

          <Tarefa x={760} y={324} w={170} linhas={['Publicar totais', 'e zerar progresso']} tipo="dados" />
          <Evento cx={970} cy={351} tipo="fim" />

          <Fluxo pontos={[[274, 72], [274, 143]]} tracejado />
          <Fluxo pontos={[[141, 170], [206, 170]]} />
          <Fluxo pontos={[[342, 170], [403, 170]]} />
          <Fluxo pontos={[[445, 170], [506, 170]]} rotulo="sim" rotuloEm={[475, 160]} />
          <Fluxo pontos={[[424, 191], [424, 235]]} rotulo="não" rotuloEm={[447, 232]} />
          <Evento cx={424} cy={252} tipo="fim" rotulo="descartar" />
          <Fluxo pontos={[[642, 170], [656, 170]]} />
          <Fluxo pontos={[[792, 170], [853, 170]]} />
          <Fluxo
            pontos={[[874, 149], [874, 120], [124, 120], [124, 153]]}
            rotulo="não · próxima hora"
            rotuloEm={[500, 112]}
          />
          <Fluxo pontos={[[874, 191], [874, 324]]} rotulo="sim" rotuloEm={[900, 258]} />
          <Fluxo pontos={[[930, 351], [953, 351]]} />
        </Diagrama>

        <p>
          Página que falha não é pulada: a execução termina, a próxima tenta a mesma página e a
          passagem só publica quando chega ao fim — uma varredura parcial nunca substitui a
          anterior, então o painel pode ficar desatualizado, mas não menor do que a realidade. O
          processo é retomável: uma interrupção no meio faz a próxima execução refazer a página
          atual. Município e estado seguem certos, porque o acumulado e o ponteiro são gravados
          juntos; se a execução morrer entre a gravação da série e a do ponteiro, a próxima refaz a
          página e soma de novo, quantas vezes isso se repetir — a conferência de integridade acusa
          no log, mas não bloqueia a publicação. Falha de rede não soma nada: a página não é gravada.
        </p>
        <p className="doc-subtitulo">Por que não somar tudo de uma vez</p>
        <p>
          Uma execução tem limite de sub-requisições e de tempo de processamento. Em vez de tentar
          baixar 76 páginas de uma vez e falhar, o sistema lê uma por invocação, grava o estado no
          banco e continua na hora seguinte. O efeito colateral é uma latência de até 19 horas entre
          a publicação do dado pelo Ministério e a sua atualização no painel — o que é aceitável,
          porque os microdados de origem são atualizados com periodicidade mensal.
        </p>
      </section>

      <section className="doc-secao" id="coleta-estadual" aria-labelledby="coleta-estadual-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            04
          </span>
          <h2 id="coleta-estadual-titulo">Coleta estadual (SES-RJ)</h2>
        </header>
        <p>
          O painel da Secretaria Estadual de Saúde publica o retrato oficial do estado: os totais
          do ano, os casos por município de residência, a série semanal e os perfis dos casos. Ele
          não tem API — os totais são textos que a página atualiza, as séries são gráficos e a
          planilha municipal é um download. A coleta, então, abre a página num navegador a cada
          três horas e lê o que o site entregaria a qualquer visitante, sem recalcular nada do que
          a fonte publica.
        </p>
        <p className="doc-subtitulo">Nada entra sem passar pelas verificações</p>
        <ul className="doc-lista">
          <li>
            Os totais precisam fechar com as classificações publicadas: confirmados, descartados,
            prováveis e em investigação somam as notificações, e os óbitos não ultrapassam os
            confirmados.
          </li>
          <li>
            Município existe na malha do IBGE, sem duplicata, com população e incidência coerentes
            com os casos publicados.
          </li>
          <li>
            A série semanal não repete semana, e cada perfil publica valores na unidade que a
            própria fonte declara.
          </li>
          <li>
            A data de atualização é legível e compatível com o relógio, e o ano não publicado é
            recusado com a lista dos anos disponíveis.
          </li>
        </ul>
        <p>
          A publicação é atômica por ano: o retrato validado só substitui o anterior se for mais
          recente, e uma captura que falha em qualquer verificação deixa a última publicação
          válida no ar. Junto ao retrato ficam gravadas a comparação com o último Sinan íntegro —
          as duas bases nunca são somadas — e a diferença entre o total estadual e a soma da
          planilha municipal, que não é atribuída a nenhum município.
        </p>
        <p className="doc-nota">
          A planilha municipal da SES-RJ cobre parte dos 92 municípios — 23 no recorte de
          novembro de 2026. Município fora dela aparece no mapa sem cor de caso, não como zero:
          ausência de dado não é ausência de caso.
        </p>
      </section>

      <section className="doc-secao" id="coleta-noticias" aria-labelledby="coleta-noticias-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            05
          </span>
          <h2 id="coleta-noticias-titulo">Coleta de notícias</h2>
        </header>
        <p>
          Vinte e quatro fontes são monitoradas, entre agregadores, veículos e canais oficiais. Cada
          rodada lê oito: os três feeds diretos, a consulta estadual e quatro fontes que giram a cada
          execução. Assim todas são varridas em cinco rodadas, ou quinze horas, sem estourar o limite
          de uma execução.
        </p>

        <Diagrama
          altura={470}
          titulo="Figura 2 — Da notícia ao veredito, com as regras antes do modelo"
          descricao="Fluxo em três raias. As fontes de notícia alimentam uma coleta a cada três horas, que lê oito fontes, descarta o que não fala de mpox no Rio, extrai por heurística e, quando falta município ou total, chama um modelo de linguagem. Depois deduplica por título. Na curadoria, regras determinísticas avaliam o número, um modelo de decisão confirma ou contesta, e o resultado é registrado como confirmada, para revisão ou rejeitada."
        >
          <Raia y={0} altura={84} titulo="Fontes" />
          <Raia y={84} altura={216} titulo="Coleta automática" />
          <Raia y={300} altura={170} titulo="Curadoria" />

          <Tarefa x={206} y={16} w={136} h={52} linhas={['24 fontes', 'de notícia']} tipo="servico" />
          <Nota
            x={392}
            y={38}
            linhas={[
              'Google News (19) · Bing News (2)',
              'Agência Brasil · G1 Rio · CONASS',
              '8 por rodada, a cada 3 horas',
            ]}
          />

          <Evento cx={124} cy={182} tipo="timer" rotulo="a cada 3 h" />
          <Tarefa x={206} y={155} linhas={['Ler 8 fontes', 'da rodada']} tipo="servico" />
          <Gateway cx={424} cy={182} rotulo="É sobre mpox e o Rio?" rotuloAbaixo={false} />
          <Tarefa x={506} y={155} linhas={['Extração por', 'heurística']} tipo="regra" />
          <Gateway cx={724} cy={182} rotulo="Faltou município ou total?" rotuloAbaixo={false} />
          <Tarefa x={656} y={234} w={136} h={52} linhas={['Modelo de linguagem', 'devolve JSON']} tipo="servico" />
          <Tarefa x={806} y={155} linhas={['Deduplicar por', 'título e URL']} tipo="dados" />

          <Tarefa x={56} y={358} w={176} linhas={['Regras determinísticas', '9 verificações']} tipo="regra" />
          <Gateway cx={302} cy={385} rotulo="Reprovada?" rotuloAbaixo={false} />
          <Tarefa x={372} y={358} w={176} linhas={['Modelo de decisão', 'avalia o número']} tipo="servico" />
          <Gateway cx={618} cy={385} rotulo="Contradiz a regra?" rotuloAbaixo={false} />
          <Tarefa x={688} y={335} w={150} h={50} linhas={['Confirmada']} tipo="dados" />
          <Tarefa x={688} y={394} w={150} h={50} linhas={['Para revisão']} tipo="dados" />
          <Evento cx={900} cy={385} tipo="fim" rotulo="trilha de auditoria" />

          <Fluxo pontos={[[274, 68], [274, 155]]} tracejado />
          <Fluxo pontos={[[141, 182], [206, 182]]} />
          <Fluxo pontos={[[342, 182], [403, 182]]} />
          <Fluxo pontos={[[445, 182], [506, 182]]} rotulo="sim" rotuloEm={[475, 172]} />
          <Fluxo pontos={[[424, 203], [424, 235]]} rotulo="não" rotuloEm={[446, 232]} />
          <Evento cx={424} cy={256} tipo="fim" rotulo="fora do escopo" />
          <Fluxo pontos={[[642, 182], [703, 182]]} />
          <Fluxo pontos={[[745, 182], [806, 182]]} rotulo="não" rotuloEm={[776, 172]} />
          <Fluxo pontos={[[724, 203], [724, 234]]} rotulo="sim" rotuloEm={[742, 228]} />
          <Fluxo pontos={[[792, 260], [874, 260], [874, 209]]} />
          <Fluxo pontos={[[900, 209], [900, 320], [144, 320], [144, 358]]} />
          <Fluxo pontos={[[232, 385], [281, 385]]} />
          <Fluxo pontos={[[323, 385], [372, 385]]} rotulo="não" rotuloEm={[348, 375]} />
          <Fluxo pontos={[[302, 406], [302, 431]]} rotulo="sim" rotuloEm={[322, 424]} />
          <Evento cx={302} cy={448} tipo="fim" />
          <Fluxo pontos={[[548, 385], [597, 385]]} />
          <Fluxo pontos={[[639, 385], [660, 385], [660, 360], [688, 360]]} rotulo="não" rotuloEm={[672, 375]} />
          <Fluxo pontos={[[618, 406], [618, 419], [688, 419]]} rotulo="sim" rotuloEm={[650, 434]} />
          <Fluxo pontos={[[838, 360], [900, 360], [900, 368]]} />
          <Fluxo pontos={[[838, 419], [900, 419], [900, 402]]} />
        </Diagrama>

        <p>
          Nenhum total noticiado é somado. O painel guarda, por município, o maior valor já citado,
          porque boletins subsequentes repetem o acumulado: somar multiplicaria os mesmos casos. O
          maior valor citado aparece na seção de notícias e no tooltip do mapa, como contexto com
          fonte e data — cartão e cor não usam notícia: sem registro oficial, o município aparece
          sem cor de caso, não com o total noticiado.
        </p>
        <p className="doc-subtitulo">O que a heurística resolve antes do modelo</p>
        <p>
          Reconhecer município, números e natureza no título e no resumo é barato e
          determinístico. Cada matéria rende até três números: o total acumulado, os casos
          novos anunciados (inclusive por extenso, como “dois novos casos”) e os suspeitos.
          O modelo só é chamado quando a regra não encontra o município, o total ou os
          suspeitos. Isso mantém a maior parte das leituras reprodutível e reduz o custo
          por decisão.
        </p>
        <p className="doc-subtitulo">Linha estadual</p>
        <p>
          Matéria de âmbito estadual (“o estado soma 418 casos”) não tem município e, por
          isso, nunca entra em nenhum município — ela forma uma linha própria, o total
          estadual noticiado, exibido à parte com fonte e data. Somar um total estadual
          dentro de um município seria atribuir casos a quem não os tem.
        </p>
      </section>

      <section className="doc-secao" id="processamento" aria-labelledby="processamento-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            06
          </span>
          <h2 id="processamento-titulo">Processamento</h2>
        </header>
        <p>
          Cada registro individual é traduzido em contagens por município. As regras de tradução são
          as que mudam o resultado, então estão todas declaradas aqui.
        </p>
        <div className="doc-duas-colunas">
          <div>
            <h3>Vínculo municipal</h3>
            <p>
              O código de residência de seis dígitos é convertido para o código IBGE de sete. Registro
              cujo código não pertence aos 92 municípios fluminenses continua contando nas
              notificações do estado, mas não entra em nenhum município.
            </p>
            <h3>Classificação final</h3>
            <p>
              Um é caso confirmado, dois é descartado, três é provável. Os códigos quatro, cinco, seis
              e oito entram como sem classificação. Nada é reclassificado pelo painel.
            </p>
          </div>
          <div>
            <h3>Óbito, internação e UTI</h3>
            <p>
              Óbito é apenas a evolução um, óbito pelo agravo. Óbito por outra causa não conta.
              Internação e UTI são contadas <strong>somente entre casos confirmados</strong>: incluir
              descartados inflava a taxa de 5,2% para 19%, um número que não compara com a
              literatura.
            </p>
            <h3>Oportunidade e semana epidemiológica</h3>
            <p>
              A diferença entre notificação e conclusão define se o caso foi encerrado e se foi em até
              60 dias. Sem data de conclusão, o caso é contado como em aberto.
            </p>
            <p>
              A semana epidemiológica segue a convenção publicada no calendário de notificação do
              Sinan, do Ministério da Saúde, que diz literalmente: “por convenção internacional as
              semanas epidemiológicas são contadas de domingo a sábado. A primeira semana do ano é
              aquela que contém o maior número de dias de janeiro e a última a que contém o maior
              número de dias de dezembro”.
            </p>
            <p>
              Daí decorrem três consequências que costumam ser lidas errado:
            </p>
            <ul className="doc-lista">
              <li>
                O ano tem <strong>52 ou 53 semanas</strong>. Em 2025 são 53 (a última vai de 28/12/2025
                a 03/01/2026); em 2026 são 52.
              </li>
              <li>
                A numeração <strong>não é a da semana ISO 8601</strong>, que começa na segunda-feira.
                Em 2026, a SE 1 vai de 04/01 a 10/01, enquanto a semana ISO 1 vai de 29/12/2025 a
                04/01/2026.
              </li>
              <li>
                Como a semana atravessa o ano, os primeiros dias de janeiro podem pertencer à última
                semana do ano anterior: 01 a 03/01/2026 são SE 53 de 2025, não SE 1 de 2026.
              </li>
            </ul>
            <p>
              A semana é calculada a partir da data dos primeiros sintomas, com a data de notificação
              como reserva. A regra é conferida, dia a dia, contra as datas publicadas pelo Ministério
              da Saúde para 2025 e 2026, e a verificação roda junto com o projeto.
            </p>
          </div>
        </div>
      </section>

      <section className="doc-secao" id="estatistica" aria-labelledby="estatistica-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            07
          </span>
          <h2 id="estatistica-titulo">Análise estatística</h2>
        </header>
        <p>
          Seis indicadores, cada um com numerador e denominador explícitos. A escolha segue o painel
          de vigilância descrito em Ferraz et al., <em>Ciência &amp; Saúde Coletiva</em> 2024.
        </p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">Indicador</th>
                <th scope="col">Fórmula</th>
                <th scope="col">Para que serve</th>
              </tr>
            </thead>
            <tbody>
              {FORMULAS.map((f) => (
                <tr key={f.indicador}>
                  <th scope="row">{f.indicador}</th>
                  <td>
                    <code>{f.formula}</code>
                    <span className="met-denominador">{f.denominador}</span>
                  </td>
                  <td>{f.serve}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="doc-subtitulo">Regras de leitura</p>
        <div className="doc-ressalvas">
          <div>
            <strong>Base pequena não vira percentual</strong>
            Quando o numerador é menor que 5 ou o denominador menor que 30, a comparação com o estado
            é substituída por um aviso de base insuficiente. Sem isso, um óbito em 67 casos apareceria
            como “515% acima do estado”, que lê como alarme e não como incerteza.
          </div>
          <div>
            <strong>Cada métrica tem um sentido</strong>
            Incidência, letalidade, mortalidade e casos sem classificação são melhores quando menores.
            Encerramento em 60 dias é melhor quando maior. Internação é apresentada sem juízo de valor.
            A cor segue o sentido, não a direção da seta.
          </div>
          <div>
            <strong>Nada é estimado</strong>
            Não há imputação de caso faltante, suavização de série, correção por atraso de notificação
            nem projeção. Um valor ausente aparece como ausente.
          </div>
        </div>
        <p>
          A população é a do Censo de referência de 2021, usada como denominador fixo. O painel não
          corrige crescimento populacional nem ajusta por faixa de idade, o que significa que
          incidência e mortalidade são brutas, comparáveis entre si dentro do estado, mas não com
          coeficientes ajustados de publicações epidemiológicas.
        </p>
      </section>

      <section className="doc-secao" id="qualidade" aria-labelledby="qualidade-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            08
          </span>
          <h2 id="qualidade-titulo">Controle de qualidade</h2>
        </header>
        <p>
          Todo número extraído de notícia passa por duas instâncias antes de ser publicado. Primeiro
          as regras determinísticas, que barram o que é impossível. Depois o modelo de decisão, que
          verifica se o trecho realmente afirma aquele total para aquele município.
        </p>
        <ol className="doc-passos">
          {REGRAS.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        <p className="doc-subtitulo">O limite do modelo</p>
        <p>
          A confiança final é a média entre a avaliação das regras e a probabilidade informada pelo
          modelo, acrescida de um pequeno bônus de concordância e limitada a 95%. O modelo nunca
          promove um número acima do que as regras permitiram. Se ele discordar, o veredito cai para
          revisão com confiança de no máximo 50%, e o motivo fica registrado. A lógica é assimétrica
          de propósito: uma alucinação não pode transformar dado ruim em dado confiável.
        </p>
        <p>
          Cada decisão guarda escopo, referência, veredito, confiança, motivo e qual modelo a
          produziu. A trilha é exposta em <code>/api/decisions</code> e alimenta a seção de confiança
          dos dados no painel.
        </p>
        <p className="doc-subtitulo">Auditoria constante</p>
        <p>
          A cada coleta, o painel relê as matérias recentes com a extração atual e corrige o que
          mudou — a extração evolui, e uma leitura antiga não pode ficar errada para sempre. Também
          roda checagens cruzadas que não dependem de matéria nova, como matérias recentes sem
          nenhum número extraível. Cada achado vira uma decisão de auditoria registrada, de modo
          que a seção de confiança mostra que a vigilância é contínua, não pontual.
        </p>
        <p className="doc-subtitulo">Perfil dos casos</p>
        <p>
          Sexo e faixa etária vêm só do registro oficial, agregados por município e ano. Notícia
          não traz esses campos, então a camada de notícias fica de fora desse recorte — forçar
          a divisão criaria números que não fecham com os cartões. O bloco de perfil declara a
          origem no título. Ao lado dele, o bloco de indicadores da SES-RJ reproduz os agregados
          como a própria fonte os publica, sem recálculo; cada grupo que é um painel estático do
          boletim aparece marcado como recorte da fonte, porque não acompanha o filtro de ano.
        </p>
      </section>

      <section className="doc-secao" id="apresentacao" aria-labelledby="apresentacao-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            09
          </span>
          <h2 id="apresentacao-titulo">Apresentação</h2>
        </header>
        <p>
          A interface não recalcula nada. Toda agregação acontece no servidor, e o navegador recebe o
          painel já montado, com filtro opcional por município. Clicar em um município refaz a
          consulta no servidor em vez de filtrar no cliente, o que mantém uma única fonte de verdade
          para os números.
        </p>
        <p>
          Os cartões do panorama mostram um número por indicador, cada um com a fonte e a data ao
          lado, preferindo a publicação da SES-RJ. Abaixo deles, a nota de cobertura diz quantos
          municípios a planilha estadual resolve, quanto ela soma do total e quantos casos ficam
          sem município atribuível; um registro de fontes mostra a idade da última captura e avisa
          quando ela passa de 48 horas.
        </p>
        <div className="doc-duas-colunas">
          <div>
            <h3>Mapa</h3>
            <p>
              Os municípios são preenchidos por casos confirmados oficiais em cinco faixas: a
              publicação da SES-RJ quando existe, o e-SUS Sinan caso contrário, sempre identificados
              na legenda. Notícia não colore município — ela aparece no tooltip, com o seu total, e
              serve de contexto, não de dado oficial. Município ausente da planilha estadual fica
              tracejado, sem cor de caso: ausência de dado não é ausência de caso. Os nomes
              são desenhados pelo próprio painel, com detecção de colisão, e o rótulo de cada
              município é posicionado no centro do maior círculo inscrito na sua área — o que evita,
              por exemplo, que o rótulo da capital caia dentro da baía de Guanabara.
            </p>
          </div>
          <div>
            <h3>Custo e resiliência</h3>
            <p>
              As respostas da API ficam em cache de borda por cinco minutos e o cliente consulta a
              cada três minutos, pausando quando a aba está oculta e recuando progressivamente em caso
              de falha. Página e arquivos estáticos não passam pelo servidor de aplicação, então o
              painel continua abrindo mesmo se a cota de requisições se esgotar — nesse caso apenas os
              números param de atualizar até o dia seguinte.
            </p>
          </div>
        </div>
      </section>

      <section className="doc-secao" id="modelos" aria-labelledby="modelos-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            10
          </span>
          <h2 id="modelos-titulo">Modelos de IA</h2>
        </header>
        <p>
          Dois papéis usam modelos de linguagem, e ambos são de leitura, não de redação. Nenhum texto
          publicado no painel é escrito por modelo, e nenhum número é definido por ele.
        </p>
        <div className="met-tabela-envolucro">
          <table className="met-tabela">
            <thead>
              <tr>
                <th scope="col">Papel</th>
                <th scope="col">Modelo</th>
                <th scope="col">Laboratório</th>
                <th scope="col">O que faz</th>
              </tr>
            </thead>
            <tbody>
              {MODELOS.map((m) => (
                <tr key={m.papel}>
                  <th scope="row">{m.papel}</th>
                  <td>
                    <code>{m.modelo}</code>
                  </td>
                  <td>{m.laboratorio}</td>
                  <td>{m.faz}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="doc-nota">
          Os modelos de reserva existem porque a indisponibilidade de um modelo não pode interromper
          a coleta de um painel de saúde pública. Quando todos falham, a coleta continua com o
          resultado das regras, e o campo que registra qual modelo decidiu mostra exatamente isso.
        </p>
      </section>

      <section className="doc-secao" id="limitacoes" aria-labelledby="limitacoes-titulo">
        <header className="doc-secao-topo">
          <span className="doc-numero" aria-hidden="true">
            11
          </span>
          <h2 id="limitacoes-titulo">Limitações</h2>
        </header>
        <p>O que o painel não faz é parte da metodologia, não uma omissão.</p>
        <ul className="doc-lista">
          <li>
            <strong>Não há recorte por bairro.</strong> Os microdados oficiais trazem apenas o
            município de residência. Ao ampliar até o nível de rua, o mapa mostra bairros do
            OpenStreetMap como referência geográfica, sem cor por casos.
          </li>
          <li>
            <strong>Residência não é local de infecção.</strong> Um caso notificado no Rio pode ter
            sido infectado em outro município ou em outro estado.
          </li>
          <li>
            <strong>Notícia não é fonte oficial.</strong> A camada noticiosa tem veredito e confiança
            próprios e nunca é somada a total algum.
          </li>
          <li>
            <strong>A planilha municipal da SES-RJ não cobre o estado inteiro.</strong> Município
            fora dela aparece sem cor de caso, e a diferença entre o total estadual e a soma
            municipal fica sem atribuição.
          </li>
          <li>
            <strong>Parte dos painéis do boletim é estática.</strong> Os grupos marcados como
            recorte da fonte não acompanham o filtro de ano.
          </li>
          <li>
            <strong>Subnotificação e atraso de digitação existem.</strong> O painel reflete o que foi
            digitado no sistema oficial, não a ocorrência real.
          </li>
          <li>
            <strong>A varredura leva cerca de 19 horas.</strong> Entre a publicação do dado pelo
            Ministério e a atualização no painel há essa defasagem.
          </li>
          <li>
            <strong>A série é substituída a cada varredura.</strong> O painel guarda o retrato mais
            recente, não um histórico de versões do mesmo dado.
          </li>
          <li>
            <strong>Incidência e mortalidade são brutas.</strong> Não há ajuste por idade nem
            padronização, o que limita a comparação com coeficientes de publicações epidemiológicas.
          </li>
        </ul>
      </section>

      <section className="doc-fontes" aria-labelledby="referencias-titulo">
        <h2 id="referencias-titulo">Referências</h2>
        <ul>
          <li>
            <a
              href="https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox"
              target="_blank"
              rel="noopener"
            >
              Mpox
            </a>
            <span>Ministério da Saúde</span>
          </li>
          <li>
            <a
              href="https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox"
              target="_blank"
              rel="noopener"
            >
              API de dados abertos — vigilância de mpox
            </a>
            <span>Ministério da Saúde</span>
          </li>
          <li>
            <a href="https://cisshiny.saude.rj.gov.br/mpox/" target="_blank" rel="noopener">
              Painel de Monitoramento de mpox
            </a>
            <span>Secretaria de Estado de Saúde do Rio de Janeiro</span>
          </li>
          <li>
            <a
              href="https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/2024/nota-tecnica-no-29-2024-dathi-svsa-ms.pdf"
              target="_blank"
              rel="noopener"
            >
              Nota Técnica nº 29/2024-DATHI/SVSA/MS
            </a>
            <span>Ministério da Saúde</span>
          </li>
          <li>
            <span className="met-referencia">
              Ferraz et al. Indicadores de vigilância da mpox. <em>Ciência &amp; Saúde Coletiva</em>,
              2024;29:e04142024.
            </span>
          </li>
          <li>
            <a href="https://www.ibge.gov.br/" target="_blank" rel="noopener">
              População residente e malha municipal
            </a>
            <span>IBGE</span>
          </li>
        </ul>
        <p className="doc-rodape">
          Esta página descreve o comportamento do sistema em produção. Quando uma regra de coleta,
          cálculo ou auditoria muda, ela muda aqui na mesma alteração.
        </p>
      </section>
    </div>
  );
}
