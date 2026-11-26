import type { IndicadorSesRj, PublicacaoSesRj } from '../ses-rj';
import { URL_SES_RJ } from '../ses-rj';
import { formatarData } from '../format';
import { ROTULO_INDICADOR, recorteDoIndicador } from '../ses';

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

  const valor = (n: number) =>
    indicador.unidade === 'percentual'
      ? n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
      : n.toLocaleString('pt-BR');

  return (
    <div className="ses-grupo">
      <h3>
        {ROTULO_INDICADOR[indicador.id]}{' '}
        <span className={`ses-recorte${indicador.recorte === 'fonte' ? ' estatico' : ''}`}>
          {recorte}
        </span>
      </h3>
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
        denominador da própria fonte.
      </p>
    </section>
  );
}
