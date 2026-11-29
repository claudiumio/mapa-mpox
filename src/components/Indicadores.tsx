import type { OficialEstado, OficialMunicipio, Painel } from '../types';
import { useIdioma } from '../idioma';
import { estadoBlocoIndicadores } from '../ses';

/**
 * Indicadores de vigilância, na ordem em que um gestor decide: quanto está
 * acontecendo (incidência), quão grave é (letalidade e mortalidade), o quanto o
 * dado é confiável (sem classificação) e se a vigilância encerra os casos a tempo.
 * As fórmulas seguem o painel do CIEVS descrito em Ferraz et al., Ciência & Saúde
 * Coletiva 2024;29:e04142024.
 *
 * Com um município em foco, cada indicador traz a referência do estado ao lado.
 * Número sozinho não sustenta decisão: o que orienta é o desvio em relação ao
 * resto do território.
 */

interface Base {
  populacao: number;
  confirmados: number;
  provaveis: number;
  notificacoes: number;
  descartados: number;
  semClassificacao: number;
  obitos: number;
  hospitalizados: number;
  emUti: number;
  encerrados: number;
  encerrados60d: number;
  semEncerramento: number;
}

function baseDoMunicipio(m: OficialMunicipio): Base {
  return {
    populacao: m.populacao ?? 0,
    confirmados: m.confirmados,
    provaveis: m.provaveis ?? 0,
    notificacoes: m.notificacoes,
    descartados: m.descartados ?? 0,
    semClassificacao: m.semClassificacao ?? 0,
    obitos: m.obitos ?? 0,
    hospitalizados: m.hospitalizados ?? 0,
    emUti: m.emUti ?? 0,
    encerrados: m.encerrados ?? 0,
    encerrados60d: m.encerrados60d ?? 0,
    semEncerramento: m.semEncerramento ?? 0,
  };
}

function baseDoEstado(estado: OficialEstado, municipios: OficialMunicipio[]): Base {
  return {
    populacao: municipios.reduce((s, m) => s + (m.populacao ?? 0), 0),
    confirmados: estado.confirmados,
    provaveis: estado.provaveis,
    notificacoes: estado.notificacoes,
    descartados: estado.descartados ?? 0,
    semClassificacao: estado.semClassificacao ?? 0,
    obitos: estado.obitos ?? 0,
    hospitalizados: estado.hospitalizados ?? 0,
    emUti: estado.emUti ?? 0,
    encerrados: estado.encerrados ?? 0,
    encerrados60d: estado.encerrados60d ?? 0,
    semEncerramento: estado.semEncerramento ?? 0,
  };
}

const por100mil = (numerador: number, populacao: number) =>
  populacao > 0 ? (numerador / populacao) * 100_000 : null;

const percentual = (numerador: number, denominador: number) =>
  denominador > 0 ? (numerador / denominador) * 100 : null;

function numero(valor: number | null, casas: number, idioma: string): string {
  if (valor === null) return '—';
  return valor.toLocaleString(idioma, { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

type Tom = 'ok' | 'atencao' | 'critico';

function tomSemClassificacao(valor: number | null): Tom {
  if (valor === null) return 'ok';
  if (valor <= 5) return 'ok';
  if (valor <= 15) return 'atencao';
  return 'critico';
}

function tomOportunidade(valor: number | null): Tom {
  if (valor === null) return 'atencao';
  if (valor >= 90) return 'ok';
  if (valor >= 70) return 'atencao';
  return 'critico';
}

/**
 * Diferença relativa ao estado. A seta mostra a direção do desvio, mas a cor segue
 * o que é bom para aquela métrica: incidência acima do estado é ruim, encerramento
 * acima é bom. Colorir pela direção apenas inverteria a leitura em metade do painel.
 */
type Sentido = 'menorMelhor' | 'maiorMelhor' | 'neutro';

function Referencia({
  valor,
  referencia,
  sufixo,
  sentido,
  numerador,
  denominador,
}: {
  valor: number | null;
  referencia: number | null;
  sufixo: string;
  sentido: Sentido;
  /** Contagem que gera o indicador, para detectar base pequena. */
  numerador: number;
  denominador: number;
}) {
  const { idioma, t } = useIdioma();
  if (valor === null || referencia === null || referencia === 0) return null;

  // Com poucos casos o percentual vira ruído: 1 óbito em 67 casos dá "515% acima do
  // estado" e isso lê como alarme, não como incerteza estatística.
  if (numerador < 5 || denominador < 30) {
    return (
      <span className="referencia neutra">
        {t('base pequena para comparar', 'too few observations to compare')}
        <small>
          {' '}
          ({numerador.toLocaleString(idioma)} {t('de', 'of')} {denominador.toLocaleString(idioma)})
        </small>
      </span>
    );
  }

  const razao = valor / referencia;
  if (Math.abs(razao - 1) < 0.05) {
    return <span className="referencia neutra">{t('na média do estado', 'near the state average')}</span>;
  }

  const acima = razao > 1;
  let tom = 'neutra';
  if (sentido === 'menorMelhor') tom = acima ? 'ruim' : 'bom';
  else if (sentido === 'maiorMelhor') tom = acima ? 'bom' : 'ruim';

  return (
    <span className={`referencia ${tom}`}>
      {acima ? '▲' : '▼'} {Math.abs(Math.round((razao - 1) * 100)).toLocaleString(idioma)}% {acima ? t('acima do estado', 'above the state average') : t('abaixo do estado', 'below the state average')}
      <small> ({numero(referencia, referencia < 1 ? 2 : 1, idioma)}{sufixo})</small>
    </span>
  );
}

interface Props {
  painel: Painel | null;
}

export default function Indicadores({ painel }: Props) {
  const { idioma, t } = useIdioma();
  const estado = painel?.oficial?.estado;
  const municipios = painel?.oficial?.porMunicipio ?? [];
  const foco = painel?.municipioFoco
    ? municipios.find((m) => m.codigo === painel.municipioFoco)
    : null;

  // O bloco aparece sempre. Sem retrato oficial do estado ele não some: mostra os
  // seis indicadores sem número e diz em que pé está a varredura. Sumir levava o
  // gestor a ler uma página plausível sem saber que a seção existia.
  const situacao = estadoBlocoIndicadores(estado, painel?.oficial?.progresso, Boolean(foco));

  const base: Base | null = foco
    ? baseDoMunicipio(foco)
    : estado
      ? baseDoEstado(estado, municipios)
      : null;

  const referencia: Base | null = foco && estado ? baseDoEstado(estado, municipios) : null;

  const incidencia = base ? por100mil(base.confirmados, base.populacao) : null;
  const mortalidade = base ? por100mil(base.obitos, base.populacao) : null;
  const letalidade = base ? percentual(base.obitos, base.confirmados) : null;
  const semClassificacao = base ? percentual(base.semClassificacao, base.notificacoes) : null;
  const confirmacao = base ? percentual(base.confirmados, base.notificacoes) : null;
  const oportunidade = base ? percentual(base.encerrados60d, base.encerrados) : null;
  const internacao = base ? percentual(base.hospitalizados, base.confirmados) : null;

  const incidenciaRef = referencia ? por100mil(referencia.confirmados, referencia.populacao) : null;
  const letalidadeRef = referencia ? percentual(referencia.obitos, referencia.confirmados) : null;
  const mortalidadeRef = referencia ? por100mil(referencia.obitos, referencia.populacao) : null;
  const semClassificacaoRef = referencia ? percentual(referencia.semClassificacao, referencia.notificacoes) : null;
  const oportunidadeRef = referencia ? percentual(referencia.encerrados60d, referencia.encerrados) : null;
  const internacaoRef = referencia ? percentual(referencia.hospitalizados, referencia.confirmados) : null;

  return (
    <section className="card indicadores">
      <div className="indicadores-topo">
        <h2>{t('Indicadores', 'Indicators')}</h2>
        <span className="dica">
          e-SUS Sinan ·{' '}
          {foco ? t(`${foco.nome} comparado ao estado`, `${foco.nome} compared with the state`) : t('92 municípios · população do IBGE', '92 municipalities · IBGE population')}
        </span>
      </div>

      <div className="grade-indicadores">
        <div className="indicador destaque">
          <span className="indicador-rotulo">{t('Incidência', 'Incidence')}</span>
          <span className="indicador-valor">
            {numero(incidencia, 1, idioma)}
            <small>{t('/100 mil', '/100,000')}</small>
          </span>
          {referencia && base && (
            <Referencia
              valor={incidencia}
              referencia={incidenciaRef}
              sufixo=""
              sentido="menorMelhor"
              numerador={base.confirmados}
              denominador={base.populacao}
            />
          )}
        </div>

        <div className="indicador">
          <span className="indicador-rotulo">{t('Letalidade', 'Case fatality')}</span>
          <span className="indicador-valor">
            {numero(letalidade, 2, idioma)}
            <small>%</small>
          </span>
          {referencia && base && (
            <Referencia
              valor={letalidade}
              referencia={letalidadeRef}
              sufixo="%"
              sentido="menorMelhor"
              numerador={base.obitos}
              denominador={base.confirmados}
            />
          )}
        </div>

        <div className="indicador">
          <span className="indicador-rotulo">{t('Mortalidade', 'Mortality')}</span>
          <span className="indicador-valor">
            {numero(mortalidade, 2, idioma)}
            <small>{t('/100 mil', '/100,000')}</small>
          </span>
          {referencia && base && (
            <Referencia
              valor={mortalidade}
              referencia={mortalidadeRef}
              sufixo=""
              sentido="menorMelhor"
              numerador={base.obitos}
              denominador={base.populacao}
            />
          )}
        </div>

        <div className={base ? `indicador tom-${tomSemClassificacao(semClassificacao)}` : 'indicador'}>
          <span className="indicador-rotulo">
            <i className="marcador" />
            {t('Sem classificação', 'Unclassified')}
          </span>
          <span className="indicador-valor">{numero(semClassificacao, 1, idioma)}<small>%</small></span>
          {referencia && base && (
            <Referencia
              valor={semClassificacao}
              referencia={semClassificacaoRef}
              sufixo="%"
              sentido="menorMelhor"
              numerador={base.semClassificacao}
              denominador={base.notificacoes}
            />
          )}
        </div>

        <div className={base ? `indicador tom-${tomOportunidade(oportunidade)}` : 'indicador'}>
          <span className="indicador-rotulo">
            <i className="marcador" />
            {t('Encerrados em 60 d', 'Closed within 60 days')}
          </span>
          <span className="indicador-valor">{numero(oportunidade, 1, idioma)}<small>%</small></span>
          {referencia && base && (
            <Referencia
              valor={oportunidade}
              referencia={oportunidadeRef}
              sufixo="%"
              sentido="maiorMelhor"
              numerador={base.encerrados60d}
              denominador={base.encerrados}
            />
          )}
        </div>

        <div className="indicador">
          <span className="indicador-rotulo">{t('Internações', 'Hospitalizations')}</span>
          <span className="indicador-valor">
            {numero(internacao, 1, idioma)}
            <small>%</small>
          </span>
          {referencia && base && (
            <Referencia
              valor={internacao}
              referencia={internacaoRef}
              sufixo="%"
              sentido="neutro"
              numerador={base.hospitalizados}
              denominador={base.confirmados}
            />
          )}
        </div>
      </div>

      {situacao.tipo !== 'dados' && (
        <p className="nota indicadores-espera" role="status">
          {situacao.tipo === 'varredura'
            ? t(
                `O retrato oficial do estado ainda não foi publicado. A varredura da base nacional está na página ${situacao.pagina} de ~${situacao.paginas} e publica quando fecha a passagem.`,
                `The official state snapshot has not been published yet. The national database scan is on page ${situacao.pagina} of ~${situacao.paginas} and publishes when it finishes the pass.`,
              )
            : t(
                'O retrato oficial do estado ainda não foi publicado. A varredura da base nacional avança 4 páginas por hora e leva cerca de 19 horas por passagem; estes indicadores aparecem aqui quando ela fecha.',
                'The official state snapshot has not been published yet. The national database scan advances 4 pages per hour and takes about 19 hours per pass; these indicators appear here when it finishes.',
              )}
        </p>
      )}

      {base && (
        <p className="nota indicadores-nota">
        {t(
          'Indicadores que só o e-SUS Sinan publica no recorte: a SES-RJ não traz desfechos, classificação e oportunidade de encerramento. Incidência e mortalidade por 100 mil habitantes (população IBGE 2021); letalidade sobre casos confirmados;',
          'Only e-SUS Sinan publishes these indicators for this selection: SES-RJ does not report outcomes, classification, or how promptly cases were closed. Incidence and mortality are per 100,000 residents (2021 IBGE population); case fatality is based on confirmed cases;',
        )}{' '}
        {base.obitos.toLocaleString(idioma)}{' '}
        {base.obitos === 1 ? t('óbito', 'death') : t('óbitos', 'deaths')} {t('e', 'and')}{' '}
        {base.hospitalizados.toLocaleString(idioma)} {t('internações', base.hospitalizados === 1 ? 'hospitalization' : 'hospitalizations')}{' '}
        ({base.emUti.toLocaleString(idioma)} {t('em UTI', 'in intensive care')}); {numero(confirmacao, 1, idioma)}%{' '}
          {t('das notificações se confirmam. Município de residência, não de notificação.', 'of reported cases are confirmed. Figures are based on municipality of residence, not municipality of reporting.')}
        </p>
      )}
    </section>
  );
}
