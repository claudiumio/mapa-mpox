import type { IndicadorSesRj, PublicacaoSesRj } from '../ses-rj';
import { URL_SES_RJ } from '../ses-rj';
import { formatarData } from '../format';
import { ROTULO_INDICADOR, piramideDasLinhas, recorteDoIndicador, unidadeDoIndicador } from '../ses';

/** Comparação lado a lado das duas séries de um indicador, com a faixa no meio. */
function Piramide({
  indicador,
  piramide,
}: {
  indicador: IndicadorSesRj;
  piramide: NonNullable<ReturnType<typeof piramideDasLinhas>>;
}) {
  const unidade = indicador.unidade === 'percentual' ? '%' : 'casos';
  const teto = Math.max(1, ...indicador.linhas.map((l) => l.valor));

  const valor = (n: number) =>
    indicador.unidade === 'percentual'
      ? n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
      : n.toLocaleString('pt-BR');

  // O valor fica na borda de fora e a barra encostada no eixo, nos dois lados: é o
  // que faz a pirâmide ficar espelhada. Com o valor sempre antes da barra, o lado
  // direito começava uma largura de valor mais longe do centro que o esquerdo.
  const lado = (n: number | null, sentido: 'esquerda' | 'direita') => {
    const barra = (
      <span className="ses-barra" aria-hidden="true">
        {n !== null && <span style={{ width: `${Math.max(1.5, (n / teto) * 100)}%` }} />}
      </span>
    );
    const texto = (
      <span className="ses-valor">
        {n === null ? '—' : valor(n)}
        {n !== null && unidade === '%' && <small>%</small>}
      </span>
    );
    return (
      <span className={`ses-lado ${sentido}`}>
        {sentido === 'esquerda' ? texto : barra}
        {sentido === 'esquerda' ? barra : texto}
      </span>
    );
  };

  return (
    <>
      <div className="ses-piramide-eixo" aria-hidden="true">
        <span>{piramide.series[0]}</span>
        <span>{piramide.series[1]}</span>
      </div>
      <ul
        className="ses-linhas ses-piramide"
        aria-label={`${ROTULO_INDICADOR[indicador.id]}: valores de ${piramide.series[0]} à esquerda e de ${piramide.series[1]} à direita`}
      >
        {piramide.faixas.map((faixa) => (
          <li key={faixa.rotulo}>
            {lado(faixa.valores[0], 'esquerda')}
            <span className="ses-rotulo">{faixa.rotulo}</span>
            {lado(faixa.valores[1], 'direita')}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Grupos que a SES-RJ publica e o Sinan não expõe no mesmo recorte: faixa etária,
 * raça/cor, orientação sexual, sintomas e clados. O painel reproduz o boletim, sem
 * recalcular, e marca cada grupo que é um widget estático da fonte — esse não
 * acompanha o filtro de ano, e dizer "2026" nele seria inventar recorte.
 */
function Grupo({ indicador, ano }: { indicador: IndicadorSesRj; ano: number }) {
  const unidade = indicador.unidade === 'percentual' ? '%' : 'casos';
  const teto =
    indicador.unidade === 'percentual'
      ? 100
      : Math.max(1, ...indicador.linhas.map((l) => l.valor));
  const recorte = recorteDoIndicador(indicador, ano);
  const piramide = piramideDasLinhas(indicador.linhas);

  const valor = (n: number) =>
    indicador.unidade === 'percentual'
      ? n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
      : n.toLocaleString('pt-BR');

  return (
    <div className="ses-grupo">
      <h3>
        <span className="ses-grupo-nome">{ROTULO_INDICADOR[indicador.id]}</span>
        <span className="ses-grupo-meta">
          <span className={indicador.recorte === 'fonte' ? 'estatico' : undefined}>{recorte}</span>
          {' · '}
          {unidadeDoIndicador(indicador)}
        </span>
      </h3>
      {piramide ? (
        <Piramide indicador={indicador} piramide={piramide} />
      ) : (
        <ul className="ses-linhas">
          {indicador.linhas.map((linha) => (
            <li key={linha.grupo}>
              <span className="ses-rotulo">{linha.grupo}</span>
              <span className="ses-barra" aria-hidden="true">
                <span style={{ width: `${Math.max(1.5, (linha.valor / teto) * 100)}%` }} />
              </span>
              <span className="ses-valor">
                {valor(linha.valor)}
                {unidade === '%' && <small>%</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function IndicadoresSes({ publicacao }: { publicacao: PublicacaoSesRj }) {
  if (publicacao.indicadores.length === 0) return null;

  return (
    <section className="card indicadores-ses">
      <div className="card-cabecalho">
        <h2>Perfil dos casos na publicação estadual</h2>
        <span className="dica">
          SES-RJ ·{' '}
          <a href={URL_SES_RJ} target="_blank" rel="noopener">
            cisshiny.saude.rj.gov.br/mpox
          </a>{' '}
          · {formatarData(publicacao.atualizadoEm)}
        </span>
      </div>
      <div className="ses-grupos">
        {publicacao.indicadores.map((indicador) => (
          <Grupo key={indicador.id} indicador={indicador} ano={publicacao.ano} />
        ))}
      </div>
      <p className="nota">
        Valores como publicados pela SES-RJ, sem recálculo. Grupo marcado{' '}
        <strong>recorte da fonte</strong> é um painel estático do boletim, que não acompanha o
        filtro de ano do site; os demais são do ano {publicacao.ano}. Percentuais usam o
        denominador da própria fonte. Na faixa etária cada lado soma 100% dentro do seu sexo,
        então o comprimento de um lado não se compara ao do outro.
      </p>
    </section>
  );
}
