import type { Painel } from '../types';
import { TOTAL_MUNICIPIOS_RJ, semMunicipioAtribuivel, situacaoSesRj } from '../ses';

interface Props {
  painel: Painel | null;
}

/**
 * Ranking com o mesmo recorte do mapa. Com a publicação da SES-RJ, ranqueia só os
 * municípios que ela traz — e mostra incidência junto do total, porque a lista por
 * casos absolutos premia sempre a capital. Município ausente da planilha não entra
 * como zero: fica fora, e a rodapé diz quantos são.
 */
export default function TopMunicipios({ painel }: Props) {
  const ses = situacaoSesRj(painel?.sesRj, painel?.ano ?? null)?.publicacao ?? null;

  const linhas = ses
    ? ses.municipios
        .filter((m) => m.confirmados > 0)
        .sort((a, b) => b.confirmados - a.confirmados || a.nome.localeCompare(b.nome, 'pt-BR'))
    : (painel?.oficial?.porMunicipio ?? [])
        .filter((m) => m.confirmados > 0)
        .map((m) => ({
          codigo: m.codigo,
          nome: m.nome,
          confirmados: m.confirmados,
          incidencia:
            m.populacao && m.populacao > 0 ? (m.confirmados / m.populacao) * 100_000 : null,
        }));

  const top = linhas.slice(0, 6);
  const maximo = top[0]?.confirmados ?? 1;
  const semMunicipio = ses
    ? semMunicipioAtribuivel(ses.totais.confirmados, ses.municipios)
    : 0;

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>Municípios com mais casos</h2>
        <span className="dica">
          {ses ? 'SES-RJ · município de residência' : 'e-SUS Sinan · município de residência'}
        </span>
      </div>

      {top.length === 0 ? (
        <p className="aviso">
          {ses
            ? 'A publicação municipal da SES-RJ não trouxe municípios com confirmação neste ano.'
            : 'Sem dados oficiais ainda — a sincronização está em andamento.'}
        </p>
      ) : (
        <ol className="ranking">
          {top.map((m) => (
            <li key={m.codigo}>
              <div className="ranking-topo">
                <span className="ranking-nome">{m.nome}</span>
                <span className="ranking-valor">
                  {m.confirmados.toLocaleString('pt-BR')}
                  {m.incidencia != null && (
                    <small>
                      {' '}
                      {m.incidencia.toLocaleString('pt-BR', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}{' '}
                      /100 mil
                    </small>
                  )}
                </span>
              </div>
              <span className="ranking-barra">
                <span style={{ width: `${Math.max(3, (m.confirmados / maximo) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}

      <p className="dica-rodape">
        {ses
          ? `${ses.municipios.length} dos ${TOTAL_MUNICIPIOS_RJ} municípios na planilha municipal${
              semMunicipio > 0
                ? ` · ${semMunicipio} ${semMunicipio === 1 ? 'caso' : 'casos'} sem município atribuível`
                : ''
            } · ordem por casos confirmados`
          : linhas.length > 0
            ? `${linhas.length} municípios com casos confirmados · e-SUS Sinan`
            : 'e-SUS Sinan'}
      </p>
    </section>
  );
}
