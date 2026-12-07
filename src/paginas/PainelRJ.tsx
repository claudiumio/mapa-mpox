import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { desdeQuando, formatarData } from '../format';
import { useIdioma } from '../idioma';
import { MUNICIPIOS_RJ, MUNICIPIO_POR_CODIGO, type RotaMunicipio } from '../municipios';
import { URL_SES_RJ } from '../ses-rj';
import { TOTAL_MUNICIPIOS_RJ, idadeLegivel, situacaoSesRj } from '../ses';
import type { ColecaoGeo, Painel } from '../types';
import { Estatisticas, SerieTemporal } from '../components/Dashboard';
import Confianca from '../components/Confianca';
import Indicadores from '../components/Indicadores';
import IndicadoresSes from '../components/IndicadoresSes';
import MapaRJ from '../components/MapaRJ';
import Perfil from '../components/Perfil';
import SeletorAno from '../components/SeletorAno';
import StatusColeta from '../components/StatusColeta';
import TopMunicipios from '../components/TopMunicipios';

interface Props {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  municipioFoco: string | null;
  rotaMunicipio: RotaMunicipio;
  selecionar: (codigo: string | null) => void;
}

function Fonte({
  nome,
  detalhe,
  href,
  alerta,
}: {
  nome: string;
  detalhe: string;
  href?: string;
  alerta?: string;
}) {
  return (
    <div className="fonte-linha">
      <span className="fonte-nome">
        {href ? (
          <a href={href} target="_blank" rel="noopener">
            {nome}
          </a>
        ) : (
          nome
        )}
      </span>
      <span className="fonte-detalhe">{detalhe}</span>
      {alerta && <span className="selo-defasagem">{alerta}</span>}
    </div>
  );
}

export default function PainelRJ({
  painel,
  geojson,
  erro,
  carregando,
  municipioFoco: codigoFoco,
  rotaMunicipio,
  selecionar,
}: Props) {
  const { idioma, t } = useIdioma();
  const [incluirNoticias, setIncluirNoticias] = useState(false);
  const porMunicipio = useMemo(() => {
    const mapa = new Map<string, { casos: number; registros: number }>();
    for (const m of painel?.porMunicipio ?? []) {
      mapa.set(m.codigo, { casos: m.casos, registros: m.registros });
    }
    return mapa;
  }, [painel]);

  const oficialPorMunicipio = useMemo(() => {
    const mapa = new Map<string, { confirmados: number; notificacoes: number; provaveis: number }>();
    for (const m of painel?.oficial?.porMunicipio ?? []) {
      mapa.set(m.codigo, {
        confirmados: m.confirmados,
        notificacoes: m.notificacoes,
        provaveis: m.provaveis,
      });
    }
    return mapa;
  }, [painel]);

  const situacaoSes = situacaoSesRj(painel?.sesRj, painel?.ano ?? null);
  const ses = situacaoSes?.publicacao ?? null;

  const sesPorMunicipio = useMemo(() => {
    if (!ses) return null;
    return new Map(
      ses.municipios.map((m) => [m.codigo, { confirmados: m.confirmados, incidencia: m.incidencia }]),
    );
  }, [ses]);

  const noticiasPorMunicipio = useMemo(() => {
    if (!incluirNoticias || !painel?.noticias?.confirmados?.municipios?.length) return null;
    return new Map(
      painel.noticias.confirmados.municipios.map((m) => [
        m.codigo,
        {
          diferenca: m.diferenca,
          noticiado: m.noticiado,
          fonte: m.fonte,
          origemSinal: m.origemSinal,
        },
      ]),
    );
  }, [incluirNoticias, painel]);

  const sinaisAtivos = painel?.noticias?.confirmados?.municipios ?? [];
  const totalSinaisNoticias = painel?.noticias?.confirmados?.total ?? 0;

  const versaoMapa = painel
    ? `${painel.registros}-${painel.oficial?.estado?.confirmados ?? 0}-${ses?.atualizadoEm ?? ''}-${incluirNoticias ? 'com-noticias' : 'oficial'}-${painel.geradoEm}`
    : 'vazio';

  const nomeMunicipioFoco = useMemo(() => {
    if (!codigoFoco) return null;
    return (
      MUNICIPIO_POR_CODIGO.get(codigoFoco)?.nome ??
      ses?.municipios.find((m) => m.codigo === codigoFoco)?.nome ??
      painel?.oficial?.porMunicipio?.find((m) => m.codigo === codigoFoco)?.nome ??
      painel?.ocorrencias?.find((o) => o.municipio_codigo === codigoFoco)?.municipio_nome ??
      codigoFoco
    );
  }, [codigoFoco, painel, ses]);

  const territorio = codigoFoco
    ? (nomeMunicipioFoco ?? t('Município selecionado', 'Selected municipality'))
    : t('Estado do Rio de Janeiro', 'State of Rio de Janeiro');

  if (rotaMunicipio.tipo === 'invalido') {
    return (
      <div className="pagina">
        <section className="card">
          <h1>{t('Município não encontrado', 'Municipality not found')}</h1>
          <p className="nota">
            {t(
              'Este endereço não corresponde a nenhum dos 92 municípios do estado do Rio de Janeiro.',
              'This address does not match any of the 92 municipalities in Rio de Janeiro state.',
            )}
          </p>
          <div style={{ marginTop: 14 }}>
            <Link to="/" className="faixa-foco-voltar">
              {t('Voltar ao painel do estado', 'Back to state dashboard')}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="pagina">
      <section className="abertura">
        <div className="abertura-texto">
          <p className="abertura-etiqueta">{t('Monitoramento em saúde pública', 'Public health monitoring')}</p>
          <h1>
            {rotaMunicipio.tipo === 'municipio' ? (
              <>
                {t('Mpox em', 'Mpox in')} <span>{rotaMunicipio.municipio.nome}</span>
              </>
            ) : (
              <>
                {t('Mpox no', 'Mpox in')} <span>Rio de Janeiro</span>
              </>
            )}
          </h1>
          <p className="abertura-lede">
            {t('A situação da mpox nos', 'Mpox surveillance across')}{' '}
            <strong>{TOTAL_MUNICIPIOS_RJ} {t('municípios', 'municipalities')}</strong>{' '}
            {t('fluminenses, a partir da publicação municipal da', 'in Rio de Janeiro, based on municipal data from')}{' '}
            <strong>SES-RJ</strong> {t('e dos microdados do', 'and microdata from')} <strong>e-SUS Sinan</strong>.{' '}
            {t(
              'O filtro de ano e o município em foco recortam cartões, mapa, ranking e série — e cada bloco informa a fonte e a data do número que mostra.',
              'The selected year and municipality filter the cards, map, rankings, and time series. Each section shows its data source and date.',
            )}
          </p>
          <p className="abertura-lede abertura-navegavel">
            {t(
              'Por padrão o painel mostra apenas os dados oficiais; você pode ligar a camada "Oficial + Notícias auditadas" para ver sinais precoces verificados por regras e modelo de decisão.',
              'By default the dashboard shows official data only; you can toggle "Official + Audited news" to view early signals verified by rules and the decision model.',
            )}
          </p>
        </div>

        <div className="abertura-estado">
          <h2 className="fontes-titulo">{t('Fontes e data', 'Sources and dates')}</h2>
          <div className="fontes-linhas">
            <Fonte
              nome={t('SES-RJ · Painel de Monitoramento', 'SES-RJ · Monitoring dashboard')}
              href={URL_SES_RJ}
              detalhe={
                ses
                  ? `${t('publicado em', 'published on')} ${formatarData(ses.atualizadoEm, idioma)} · ${idadeLegivel(situacaoSes?.horas ?? 0, idioma)}`
                  : t('sem retrato para este recorte — o painel usa o Sinan', 'no snapshot for this selection — the dashboard uses Sinan')
              }
              alerta={
                situacaoSes?.defasada
                  ? `${t('última conferência, defasada', 'out of date; last checked')} ${idadeLegivel(situacaoSes.horas, idioma)}`
                  : undefined
              }
            />
            <Fonte
              nome={t('e-SUS Sinan · Ministério da Saúde', 'e-SUS Sinan · Ministry of Health')}
              detalhe={
                painel?.oficial?.estado?.concluidaEm
                  ? `${t('sincronizado', 'synced')} ${desdeQuando(painel.oficial.estado.concluidaEm, idioma)}`
                  : t('primeira sincronização em andamento', 'initial sync in progress')
              }
            />
            <Fonte
              nome={t('Notícias e boletins', 'News and bulletins')}
              detalhe={
                painel?.ultimaExecucao
                  ? `${t('coletados', 'collected')} ${desdeQuando(
                      painel.ultimaExecucao.finalizada_em ?? painel.ultimaExecucao.iniciada_em,
                      idioma,
                    )}`
                  : t('primeira coleta em andamento', 'initial collection in progress')
              }
            />
          </div>
        </div>
      </section>

      {erro && <div className="alerta">{erro}</div>}
      {carregando && !painel && <p className="aviso">{t('Carregando o painel…', 'Loading the dashboard…')}</p>}
      {painel?.manual && (
        <div className="alerta alerta-manual" role="status">
          {t('Dados complementares atualizados manualmente em', 'Supplementary data manually updated on')}{' '}
          {formatarData(painel.manual.em.slice(0, 10), idioma)}, {t('válidos até', 'valid through')}{' '}
          {formatarData(painel.manual.ate.slice(0, 10), idioma)}.{' '}
          {t('A base oficial do e-SUS Sinan segue inalterada.', 'The official e-SUS Sinan database is unchanged.')}
        </div>
      )}

      {nomeMunicipioFoco && (
        <div className="faixa-foco">
          <div className="faixa-foco-texto">
            <span className="faixa-foco-rotulo">{t('Município', 'Municipality')}</span>
            <strong>{nomeMunicipioFoco}</strong>
            <span className="faixa-foco-dica">
              {t('cartões, indicadores, mapa e ranking recortados para esta cidade', 'cards, indicators, map, and rankings filtered to this municipality')}
            </span>
          </div>
          <Link to="/" className="faixa-foco-voltar">
            {t('Ver o estado inteiro', 'View the whole state')}
          </Link>
        </div>
      )}

      <section className="bloco">
        <div className="panorama-topo">
          <h2 className="secao-titulo">{t('Panorama epidemiológico', 'Epidemiological overview')}</h2>
          <div className="panorama-controles">
            <div
              className="seletor-camada"
              role="group"
              aria-label={t('Camada de dados', 'Data layer')}
            >
              <button
                type="button"
                className={!incluirNoticias ? 'ativo' : ''}
                aria-pressed={!incluirNoticias}
                onClick={() => setIncluirNoticias(false)}
              >
                {t('Oficial', 'Official')}
              </button>
              <button
                type="button"
                className={incluirNoticias ? 'ativo' : ''}
                aria-pressed={incluirNoticias}
                onClick={() => setIncluirNoticias(true)}
              >
                {t('Oficial + Notícias auditadas', 'Official + Audited news')}
                {totalSinaisNoticias > 0 && (
                  <span className="selo-sinal">+{totalSinaisNoticias.toLocaleString(idioma)}</span>
                )}
              </button>
            </div>
            <SeletorAno />
          </div>
        </div>
        {painel ? (
          <>
            <Estatisticas painel={painel} incluirNoticias={incluirNoticias} />
            {incluirNoticias && (
              <div className="camada-noticias-detalhe" role="status">
                {sinaisAtivos.length > 0 ? (
                  <>
                    <p className="camada-noticias-cabecalho">
                      <strong>{t('Sinal precoce ativo (imprensa auditada)', 'Active early signal (audited news)')}:</strong>{' '}
                      {t(
                        `+${totalSinaisNoticias.toLocaleString(idioma)} casos acima da base oficial em ${sinaisAtivos.length} ${sinaisAtivos.length === 1 ? 'município' : 'municípios'}. Acumulados usam o maior valor (sem soma); incrementos só valem após o último boletim oficial e expiram na próxima atualização.`,
                        `+${totalSinaisNoticias.toLocaleString(idioma)} cases above the official baseline across ${sinaisAtivos.length} ${sinaisAtivos.length === 1 ? 'municipality' : 'municipalities'}. Cumulative figures use MAX (never summed); increments apply only after the latest official bulletin and expire on the next update.`,
                      )}
                    </p>
                    <ul className="camada-noticias-lista">
                      {sinaisAtivos.slice(0, 6).map((item) => (
                        <li key={item.codigo}>
                          <strong>{item.nome}</strong>: {item.oficial.toLocaleString(idioma)} →{' '}
                          <strong>{item.noticiado.toLocaleString(idioma)}</strong> (+{item.diferenca.toLocaleString(idioma)}) ·{' '}
                          {item.origemSinal === 'incremento'
                            ? t('incremento pós-boletim', 'post-bulletin increment')
                            : t('acumulado noticiado', 'reported cumulative')}
                          {item.fonte ? ` · ${item.fonte}` : ''}
                          {item.publicadoEm ? ` · ${formatarData(item.publicadoEm, idioma)}` : ''}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="camada-noticias-cabecalho">
                    {t(
                      'Nenhuma notícia auditada traz contagem acima da base oficial atual neste recorte.',
                      'No audited news report currently exceeds the official baseline for this selection.',
                    )}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="aviso">{t('Carregando os números…', 'Loading the figures…')}</p>
        )}
      </section>

      <div className="grid-mapa">
        <section className="card mapa-card">
          <div className="card-cabecalho">
            <h2>{t('Mapa por município', 'Map by municipality')}</h2>
            <span className="dica">
              {t('clique no município para aproximar e recortar o painel · role para ampliar até a rua', 'click a municipality to zoom in and filter the dashboard · scroll to zoom to street level')}
            </span>
          </div>
          {geojson ? (
            <MapaRJ
              geojson={geojson}
              porMunicipio={porMunicipio}
              oficialPorMunicipio={oficialPorMunicipio}
              sesPorMunicipio={sesPorMunicipio}
              noticiasPorMunicipio={noticiasPorMunicipio}
              selecionado={codigoFoco}
              versao={versaoMapa}
              onSelect={selecionar}
            />
          ) : (
            <p className="aviso">{t('Carregando o mapa…', 'Loading the map…')}</p>
          )}
          <p className="nota">
            {ses ? (
              t(
                `Cores pela publicação municipal da SES-RJ, por município de residência: a planilha cobre ${ses.municipios.length} dos ${TOTAL_MUNICIPIOS_RJ} municípios, e o ausente aparece tracejado, sem cor de caso — ausência de dado não é zero. Sinan e notícias ficam no tooltip, identificados.`,
                `Colors follow the SES-RJ publication by municipality of residence. The spreadsheet covers ${ses.municipios.length} of ${TOTAL_MUNICIPIOS_RJ} municipalities. Dashed outlines with no case color indicate missing data, not zero cases. Sinan and news figures are labeled separately in the tooltip.`,
              )
            ) : (
              <>
                {t(
                  'Cores pelos casos confirmados oficiais do e-SUS Sinan, por município de residência. Sem retrato municipal da SES-RJ para este recorte, o mapa não mistura fontes na mesma escala.',
                  'Colors show official confirmed e-SUS Sinan cases by municipality of residence. There is no SES-RJ municipal snapshot for this selection, so the map does not mix sources on the same scale.',
                )}{' '}
                {painel?.oficial?.estado?.concluidaEm
                  ? t('Cada passagem só publica quando termina, então município zerado aqui é zero na última varredura completa — não página ainda não lida.', 'Data are published only after a full scan, so zero means zero in the latest completed scan, not a page yet to be read.')
                  : t('Sem estado publicado do Sinan para este ano: zero aqui é ausência de publicação, não ausência de caso.', 'Sinan has not published state figures for this year. Zero here means no publication, not no cases.')}
              </>
            )}{' '}
            {t(
              'Ampliando até o nível de rua aparecem os bairros do OpenStreetMap, mas sem cor por casos: os microdados oficiais trazem apenas o município de residência, não o bairro.',
              'Zooming to street level shows OpenStreetMap neighborhoods without case coloring. The official microdata identify the municipality of residence, not the neighborhood.',
            )}
          </p>
          <details className="municipios-acessiveis">
            <summary>
              {t(
                `Lista dos ${TOTAL_MUNICIPIOS_RJ} municípios (alternativa acessível ao mapa)`,
                `List of all ${TOTAL_MUNICIPIOS_RJ} municipalities (accessible map alternative)`,
              )}
            </summary>
            <h2 id="indice-municipios-titulo" className="municipios-acessiveis-titulo">
              {t('Todos os 92 municípios do Rio de Janeiro', 'All 92 municipalities in Rio de Janeiro')}
            </h2>
            <nav aria-labelledby="indice-municipios-titulo">
              <ul className="municipios-grade">
                {MUNICIPIOS_RJ.map((m) => {
                  const casos = ses
                    ? sesPorMunicipio?.get(m.codigo)?.confirmados
                    : oficialPorMunicipio.get(m.codigo)?.confirmados;
                  return (
                    <li key={m.codigo}>
                      <Link
                        to={`/municipio/${m.slug}`}
                        aria-current={codigoFoco === m.codigo ? 'page' : undefined}
                      >
                        <span>{m.nome}</span>
                        {casos != null && casos > 0 && <small>{casos.toLocaleString(idioma)}</small>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </details>
        </section>

        <div className="coluna-lateral">
          <Indicadores painel={painel} />
          <TopMunicipios painel={painel} />
        </div>
      </div>

      {ses && <IndicadoresSes publicacao={ses} />}

      <Perfil painel={painel} />

      {painel && <SerieTemporal painel={painel} territorio={territorio} />}

      <Confianca municipioFoco={codigoFoco} />

      <StatusColeta painel={painel} />

    </div>
  );
}
