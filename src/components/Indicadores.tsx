import type { OficialEstado, OficialMunicipio, Painel } from '../types';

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

function numero(valor: number | null, casas = 1): string {
  if (valor === null) return '—';
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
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
  if (valor === null || referencia === null || referencia === 0) return null;

  // Com poucos casos o percentual vira ruído: 1 óbito em 67 casos dá "515% acima do
  // estado" e isso lê como alarme, não como incerteza estatística.
  if (numerador < 5 || denominador < 30) {
    return (
      <span className="referencia neutra">
        base pequena para comparar
        <small>
          {' '}
          ({numerador} de {denominador})
        </small>
      </span>
    );
  }

  const razao = valor / referencia;
  if (Math.abs(razao - 1) < 0.05) {
    return <span className="referencia neutra">na média do estado</span>;
  }

  const acima = razao > 1;
  let tom = 'neutra';
  if (sentido === 'menorMelhor') tom = acima ? 'ruim' : 'bom';
  else if (sentido === 'maiorMelhor') tom = acima ? 'bom' : 'ruim';

  return (
    <span className={`referencia ${tom}`}>
      {acima ? '▲' : '▼'} {Math.abs(Math.round((razao - 1) * 100))}% {acima ? 'acima' : 'abaixo'} do estado
      <small> ({numero(referencia, referencia < 1 ? 2 : 1)}{sufixo})</small>
    </span>
  );
}

interface Props {
  painel: Painel | null;
}

export default function Indicadores({ painel }: Props) {
  const estado = painel?.oficial?.estado;
  const municipios = painel?.oficial?.porMunicipio ?? [];
  const foco = painel?.municipioFoco
    ? municipios.find((m) => m.codigo === painel.municipioFoco)
    : null;

  if (!estado && !foco) return null;

  const base: Base =
    foco && estado
      ? baseDoMunicipio(foco)
      : estado
        ? baseDoEstado(estado, municipios)
        : baseDoMunicipio(municipios[0]);

  const referencia: Base | null = foco && estado ? baseDoEstado(estado, municipios) : null;

  const incidencia = por100mil(base.confirmados, base.populacao);
  const mortalidade = por100mil(base.obitos, base.populacao);
  const letalidade = percentual(base.obitos, base.confirmados);
  const semClassificacao = percentual(base.semClassificacao, base.notificacoes);
  const confirmacao = percentual(base.confirmados, base.notificacoes);
  const oportunidade = percentual(base.encerrados60d, base.encerrados);
  const internacao = percentual(base.hospitalizados, base.confirmados);

  const incidenciaRef = referencia ? por100mil(referencia.confirmados, referencia.populacao) : null;
  const letalidadeRef = referencia ? percentual(referencia.obitos, referencia.confirmados) : null;
  const mortalidadeRef = referencia ? por100mil(referencia.obitos, referencia.populacao) : null;
  const semClassificacaoRef = referencia ? percentual(referencia.semClassificacao, referencia.notificacoes) : null;
  const oportunidadeRef = referencia ? percentual(referencia.encerrados60d, referencia.encerrados) : null;
  const internacaoRef = referencia ? percentual(referencia.hospitalizados, referencia.confirmados) : null;

  return (
    <section className="card indicadores">
      <div className="indicadores-topo">
        <h2>Indicadores</h2>
        <span className="dica">
          e-SUS Sinan ·{' '}
          {foco ? `${foco.nome} comparado ao estado` : '92 municípios · população do IBGE'}
        </span>
      </div>

      <div className="grade-indicadores">
        <div className="indicador destaque">
          <span className="indicador-rotulo">Incidência</span>
          <span className="indicador-valor">
            {numero(incidencia, 1)}
            <small>/100 mil</small>
          </span>
          {referencia && (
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
          <span className="indicador-rotulo">Letalidade</span>
          <span className="indicador-valor">
            {numero(letalidade, 2)}
            <small>%</small>
          </span>
          {referencia && (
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
          <span className="indicador-rotulo">Mortalidade</span>
          <span className="indicador-valor">
            {numero(mortalidade, 2)}
            <small>/100 mil</small>
          </span>
          {referencia && (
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

        <div className={`indicador tom-${tomSemClassificacao(semClassificacao)}`}>
          <span className="indicador-rotulo">
            <i className="marcador" />
            Sem classificação
          </span>
          <span className="indicador-valor">{numero(semClassificacao, 1)}<small>%</small></span>
          {referencia && (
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

        <div className={`indicador tom-${tomOportunidade(oportunidade)}`}>
          <span className="indicador-rotulo">
            <i className="marcador" />
            Encerrados em 60 d
          </span>
          <span className="indicador-valor">{numero(oportunidade, 1)}<small>%</small></span>
          {referencia && (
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
          <span className="indicador-rotulo">Internações</span>
          <span className="indicador-valor">
            {numero(internacao, 1)}
            <small>%</small>
          </span>
          {referencia && (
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

      <p className="nota indicadores-nota">
        Indicadores que só o e-SUS Sinan publica no recorte: a SES-RJ não traz desfechos,
        classificação e oportunidade de encerramento. Incidência e mortalidade por 100 mil
        habitantes (população IBGE 2021); letalidade sobre casos confirmados; {base.obitos}{' '}
        {base.obitos === 1 ? 'óbito' : 'óbitos'} e {base.hospitalizados} internações ({base.emUti}{' '}
        em UTI); {numero(confirmacao, 1)}% das notificações se confirmam. Município de residência,
        não de notificação.
      </p>
    </section>
  );
}
