import { Link } from 'react-router-dom';
import type { Painel } from '../types';
import { useIdioma } from '../idioma';
import { caminhoMunicipio } from '../municipios';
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
  const { idioma, t } = useIdioma();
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
        <h2>{t('Municípios com mais casos', 'Municipalities with the most cases')}</h2>
        <span className="dica">
          {ses ? 'SES-RJ' : 'e-SUS Sinan'} · {t('município de residência', 'municipality of residence')}
        </span>
      </div>

      {top.length === 0 ? (
        <p className="aviso">
          {ses
            ? t('A publicação municipal da SES-RJ não trouxe municípios com confirmação neste ano.', 'The SES-RJ municipal release did not list any municipalities with confirmed cases this year.')
            : t('Sem dados oficiais ainda — a sincronização está em andamento.', 'No official data yet — synchronization is in progress.')}
        </p>
      ) : (
        <ol className="ranking">
          {top.map((m) => (
            <li key={m.codigo}>
              <Link to={caminhoMunicipio(m.codigo) ?? '/'} className="ranking-link">
                <div className="ranking-topo">
                  <span className="ranking-nome">{m.nome}</span>
                  <span className="ranking-valor">
                    {m.confirmados.toLocaleString(idioma)}
                    {m.incidencia != null && (
                      <small>
                        {' '}
                        {m.incidencia.toLocaleString(idioma, {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}{' '}
                        {t('/100 mil', '/100,000')}
                      </small>
                    )}
                  </span>
                </div>
                <span className="ranking-barra">
                  <span style={{ width: `${Math.max(3, (m.confirmados / maximo) * 100)}%` }} />
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}

      <p className="dica-rodape">
        {ses
          ? `${t(`${ses.municipios.length} dos ${TOTAL_MUNICIPIOS_RJ} municípios na planilha municipal`, `${ses.municipios.length} of ${TOTAL_MUNICIPIOS_RJ} municipalities in the municipal spreadsheet`)}${
              semMunicipio > 0
                ? ` · ${t(`${semMunicipio.toLocaleString(idioma)} ${semMunicipio === 1 ? 'caso' : 'casos'} sem município atribuível`, `${semMunicipio.toLocaleString(idioma)} ${semMunicipio === 1 ? 'case' : 'cases'} not attributable to a municipality`)}`
                : ''
            } · ${t('ordem por casos confirmados', 'ranked by confirmed cases')}`
          : linhas.length > 0
            ? t(`${linhas.length} ${linhas.length === 1 ? 'município' : 'municípios'} com casos confirmados · e-SUS Sinan`, `${linhas.length} ${linhas.length === 1 ? 'municipality' : 'municipalities'} with confirmed cases · e-SUS Sinan`)
            : 'e-SUS Sinan'}
      </p>
    </section>
  );
}
