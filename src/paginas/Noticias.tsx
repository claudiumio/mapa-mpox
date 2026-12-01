import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatarData } from '../format';
import { useIdioma } from '../idioma';
import { limparTituloAgregador, trechoUtil, urlExterna } from '../texto';
import type { Ocorrencia, Painel } from '../types';

interface Props {
  painel: Painel | null;
  carregando: boolean;
  erro: string | null;
}

type FiltroTipo = 'todos' | 'noticia' | 'boletim';

const ITENS_POR_PAGINA = 20;

export default function Noticias({ painel, carregando, erro }: Props) {
  const { idioma, t } = useIdioma();
  const [parametros, setParametros] = useSearchParams();
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState<FiltroTipo>('todos');
  const [municipio, setMunicipio] = useState('');
  const [visiveis, setVisiveis] = useState(ITENS_POR_PAGINA);
  const detalheRef = useRef<HTMLElement | null>(null);

  const ocorrencias = painel?.ocorrencias ?? [];
  const selecionadaId = parametros.get('noticia');

  const municipios = useMemo(() => {
    const nomes = new Map<string, string>();
    for (const o of ocorrencias) {
      if (o.municipio_codigo && o.municipio_nome) nomes.set(o.municipio_codigo, o.municipio_nome);
    }
    return [...nomes.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [ocorrencias]);

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return ocorrencias.filter((o) => {
      if (tipo !== 'todos' && o.tipo !== tipo) return false;
      if (municipio && o.municipio_codigo !== municipio) return false;
      if (!termo) return true;
      return `${o.titulo} ${o.fonte} ${o.municipio_nome ?? ''}`.toLowerCase().includes(termo);
    });
  }, [ocorrencias, tipo, municipio, busca]);

  const selecionada = filtradas.find((o) => o.id === selecionadaId) ?? null;
  // Sem link http(s) a matéria fica sem o botão de fonte, em vez de levar um
  // esquema arbitrário do feed para dentro da página.
  const fonte = urlExterna(selecionada?.url);

  // No layout estreito o detalhe aparece acima da lista. Sem rolar até ele, quem
  // clica num item lá embaixo não vê nada acontecer.
  useEffect(() => {
    if (!selecionadaId) return;
    if (window.innerWidth > 1000) return;
    detalheRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selecionadaId]);

  const abrir = (o: Ocorrencia) => {
    const proximos = new URLSearchParams(parametros);
    if (selecionadaId === o.id) proximos.delete('noticia');
    else proximos.set('noticia', o.id);
    setParametros(proximos, { replace: true });
  };

  const limparFiltros = () => {
    setBusca('');
    setTipo('todos');
    setMunicipio('');
    setVisiveis(ITENS_POR_PAGINA);
  };

  const temFiltro = Boolean(busca.trim() || municipio || tipo !== 'todos');
  const lista = filtradas.slice(0, visiveis);

  return (
    <div className="pagina">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">{t('Coleta automática', 'Automated collection')}</p>
        <h1>{t('Notícias e boletins', 'News and bulletins')}</h1>
        <p className="abertura-lede">
          {t(
            'Matérias e boletins sobre mpox no Rio de Janeiro, coletados automaticamente a cada três horas. Clique em qualquer item para ler o resumo registrado pelo painel e abrir a matéria na fonte.',
            'News and bulletins about mpox in Rio de Janeiro, collected automatically every three hours. Select an item to read the summary collected by the dashboard and open the original article.',
          )}
        </p>
      </section>

      {erro && <div className="alerta">{erro}</div>}

      <div className="filtros" role="search">
        <label className="campo-busca">
          <span className="campo-rotulo">{t('Buscar', 'Search')}</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setVisiveis(ITENS_POR_PAGINA);
            }}
            placeholder={t('Título, fonte ou município', 'Title, source, or municipality')}
          />
        </label>

        <label className="campo">
          <span className="campo-rotulo">{t('Tipo', 'Type')}</span>
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value as FiltroTipo);
              setVisiveis(ITENS_POR_PAGINA);
            }}
          >
            <option value="todos">{t('Todos', 'All')}</option>
            <option value="noticia">{t('Notícias', 'News')}</option>
            <option value="boletim">{t('Boletins', 'Bulletins')}</option>
          </select>
        </label>

        <label className="campo">
          <span className="campo-rotulo">{t('Município', 'Municipality')}</span>
          <select
            value={municipio}
            onChange={(e) => {
              setMunicipio(e.target.value);
              setVisiveis(ITENS_POR_PAGINA);
            }}
          >
            <option value="">{t('Todos', 'All')}</option>
            {municipios.map(([codigo, nome]) => (
              <option key={codigo} value={codigo}>
                {nome}
              </option>
            ))}
          </select>
        </label>

        <div className="filtros-resultado">
          <strong>{filtradas.length}</strong>
          <span>{filtradas.length === 1 ? t('registro', 'record') : t('registros', 'records')}</span>
          {temFiltro && (
            <button type="button" onClick={limparFiltros}>
              {t('Limpar', 'Clear')}
            </button>
          )}
        </div>
      </div>

      {carregando && ocorrencias.length === 0 && <p className="aviso">{t('Carregando registros…', 'Loading records…')}</p>}

      {!carregando && filtradas.length === 0 && (
        <div className="vazio">
          <p>{t('Nenhum registro com esses filtros.', 'No records match these filters.')}</p>
          {temFiltro && (
            <button type="button" onClick={limparFiltros}>
              {t('Limpar filtros', 'Clear filters')}
            </button>
          )}
        </div>
      )}

      {filtradas.length > 0 && (
        <div className={`noticias-layout${selecionada ? ' com-detalhe' : ''}`}>
          <ul className="noticias-lista">
            {lista.map((o) => {
              const aberta = o.id === selecionadaId;
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    className={`noticia-item${aberta ? ' aberta' : ''}`}
                    onClick={() => abrir(o)}
                    aria-expanded={aberta}
                  >
                    <span className="noticia-meta">
                      <span className={`badge ${o.tipo}`}>
                        {o.tipo === 'noticia' ? t('Notícia', 'News') : t('Boletim', 'Bulletin')}
                      </span>
                      <span>{formatarData(o.publicado_em ?? o.coletado_em, idioma)}</span>
                      <span className="noticia-fonte">{o.fonte}</span>
                    </span>
                    <span className="noticia-titulo">{limparTituloAgregador(o.titulo)}</span>
                    <span className="noticia-rodape">
                      {o.municipio_nome ?? <em>{t('Estado do RJ', 'Rio de Janeiro state')}</em>}
                      {o.casos > 0 && <span className="noticia-casos">{t(`${o.casos} casos`, `${o.casos.toLocaleString(idioma)} ${o.casos === 1 ? 'case' : 'cases'}`)}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {selecionada && (
            <aside className="noticia-detalhe" aria-live="polite" ref={detalheRef}>
              <div className="noticia-detalhe-topo">
                <span className={`badge ${selecionada.tipo}`}>
                  {selecionada.tipo === 'noticia' ? t('Notícia', 'News') : t('Boletim', 'Bulletin')}
                </span>
                <button
                  type="button"
                  className="fechar-detalhe"
                  onClick={() => abrir(selecionada)}
                  aria-label={t('Fechar leitura', 'Close article')}
                >
                  {t('Fechar', 'Close')}
                </button>
              </div>

              <h2>{limparTituloAgregador(selecionada.titulo)}</h2>

              <dl className="noticia-ficha">
                <div>
                  <dt>{t('Fonte', 'Source')}</dt>
                  <dd>{selecionada.fonte}</dd>
                </div>
                <div>
                  <dt>{t('Publicação', 'Publication date')}</dt>
                  <dd>{formatarData(selecionada.publicado_em ?? selecionada.coletado_em, idioma)}</dd>
                </div>
                <div>
                  <dt>{t('Território', 'Area')}</dt>
                  <dd>{selecionada.municipio_nome ?? t('Estado do Rio de Janeiro', 'Rio de Janeiro state')}</dd>
                </div>
                <div>
                  <dt>{t('Casos citados', 'Cases mentioned')}</dt>
                  <dd>{selecionada.casos > 0 ? selecionada.casos.toLocaleString(idioma) : t('não informado', 'not reported')}</dd>
                </div>
                <div>
                  <dt>{t('Verificado pelo painel em', 'Verified by the dashboard on')}</dt>
                  <dd>
                    {selecionada.verificado_em
                      ? `${formatarData(selecionada.verificado_em, idioma)} — ${t('número checado pelo juiz automático', 'count checked automatically')}`
                      : t('aguardando verificação', 'awaiting verification')}
                  </dd>
                </div>
              </dl>

              {trechoUtil(selecionada.titulo, selecionada.trecho) ? (
                <p className="noticia-trecho">
                  {trechoUtil(selecionada.titulo, selecionada.trecho)}
                </p>
              ) : (
                <p className="noticia-trecho vazio-trecho">
                  {t('O feed não trouxe resumo desta matéria. O texto completo está na fonte.', 'The feed did not provide a summary for this item. Read the full text at the source.')}
                </p>
              )}

              {fonte && (
                <a className="botao-fonte" href={fonte} target="_blank" rel="noreferrer">
                  {t('Abrir na fonte', 'Open original source')}
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M7 17 17 7M9 7h8v8" />
                  </svg>
                </a>
              )}

              <p className="noticia-aviso">
                {t(
                  'Este painel exibe apenas o resumo coletado automaticamente. A íntegra é publicada pelo veículo original.',
                  'This dashboard only shows the automatically collected summary. The original publisher provides the full text.',
                )}
              </p>
            </aside>
          )}
        </div>
      )}

      {visiveis < filtradas.length && (
        <button
          type="button"
          className="botao-vermais"
          onClick={() => setVisiveis((v) => v + ITENS_POR_PAGINA)}
        >
          {t(`Ver mais (${filtradas.length - visiveis} restantes)`, `Show more (${filtradas.length - visiveis} remaining)`)}
        </button>
      )}
    </div>
  );
}
