import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatarData } from '../format';
import { limparTituloAgregador, trechoUtil } from '../texto';
import type { Ocorrencia, Painel } from '../types';

interface Props {
  painel: Painel | null;
  carregando: boolean;
  erro: string | null;
}

type FiltroTipo = 'todos' | 'noticia' | 'boletim';

const ITENS_POR_PAGINA = 20;

export default function Noticias({ painel, carregando, erro }: Props) {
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
        <p className="abertura-etiqueta">Coleta automática</p>
        <h1>Notícias e boletins</h1>
        <p className="abertura-lede">
          Matérias e boletins sobre mpox no Rio de Janeiro, coletados automaticamente a cada três
          horas. Clique em qualquer item para ler o resumo registrado pelo painel e abrir a matéria
          na fonte.
        </p>
      </section>

      {erro && <div className="alerta">{erro}</div>}

      <div className="filtros" role="search">
        <label className="campo-busca">
          <span className="campo-rotulo">Buscar</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setVisiveis(ITENS_POR_PAGINA);
            }}
            placeholder="Título, fonte ou município"
          />
        </label>

        <label className="campo">
          <span className="campo-rotulo">Tipo</span>
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value as FiltroTipo);
              setVisiveis(ITENS_POR_PAGINA);
            }}
          >
            <option value="todos">Todos</option>
            <option value="noticia">Notícias</option>
            <option value="boletim">Boletins</option>
          </select>
        </label>

        <label className="campo">
          <span className="campo-rotulo">Município</span>
          <select
            value={municipio}
            onChange={(e) => {
              setMunicipio(e.target.value);
              setVisiveis(ITENS_POR_PAGINA);
            }}
          >
            <option value="">Todos</option>
            {municipios.map(([codigo, nome]) => (
              <option key={codigo} value={codigo}>
                {nome}
              </option>
            ))}
          </select>
        </label>

        <div className="filtros-resultado">
          <strong>{filtradas.length}</strong>
          <span>{filtradas.length === 1 ? 'registro' : 'registros'}</span>
          {temFiltro && (
            <button type="button" onClick={limparFiltros}>
              Limpar
            </button>
          )}
        </div>
      </div>

      {carregando && ocorrencias.length === 0 && <p className="aviso">Carregando registros…</p>}

      {!carregando && filtradas.length === 0 && (
        <div className="vazio">
          <p>Nenhum registro com esses filtros.</p>
          {temFiltro && (
            <button type="button" onClick={limparFiltros}>
              Limpar filtros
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
                        {o.tipo === 'noticia' ? 'Notícia' : 'Boletim'}
                      </span>
                      <span>{formatarData(o.publicado_em ?? o.coletado_em)}</span>
                      <span className="noticia-fonte">{o.fonte}</span>
                    </span>
                    <span className="noticia-titulo">{limparTituloAgregador(o.titulo)}</span>
                    <span className="noticia-rodape">
                      {o.municipio_nome ?? <em>Estado do RJ</em>}
                      {o.casos > 0 && <span className="noticia-casos">{o.casos} casos</span>}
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
                  {selecionada.tipo === 'noticia' ? 'Notícia' : 'Boletim'}
                </span>
                <button
                  type="button"
                  className="fechar-detalhe"
                  onClick={() => abrir(selecionada)}
                  aria-label="Fechar leitura"
                >
                  Fechar
                </button>
              </div>

              <h2>{limparTituloAgregador(selecionada.titulo)}</h2>

              <dl className="noticia-ficha">
                <div>
                  <dt>Fonte</dt>
                  <dd>{selecionada.fonte}</dd>
                </div>
                <div>
                  <dt>Publicação</dt>
                  <dd>{formatarData(selecionada.publicado_em ?? selecionada.coletado_em)}</dd>
                </div>
                <div>
                  <dt>Território</dt>
                  <dd>{selecionada.municipio_nome ?? 'Estado do Rio de Janeiro'}</dd>
                </div>
                <div>
                  <dt>Casos citados</dt>
                  <dd>{selecionada.casos > 0 ? selecionada.casos.toLocaleString('pt-BR') : 'não informado'}</dd>
                </div>
                <div>
                  <dt>Verificado pelo painel em</dt>
                  <dd>
                    {selecionada.verificado_em
                      ? `${formatarData(selecionada.verificado_em)} — número checado pelo juiz automático`
                      : 'aguardando verificação'}
                  </dd>
                </div>
              </dl>

              {trechoUtil(selecionada.titulo, selecionada.trecho) ? (
                <p className="noticia-trecho">
                  {trechoUtil(selecionada.titulo, selecionada.trecho)}
                </p>
              ) : (
                <p className="noticia-trecho vazio-trecho">
                  O feed não trouxe resumo desta matéria. O texto completo está na fonte.
                </p>
              )}

              <a className="botao-fonte" href={selecionada.url} target="_blank" rel="noreferrer">
                Abrir na fonte
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M7 17 17 7M9 7h8v8" />
                </svg>
              </a>

              <p className="noticia-aviso">
                Este painel exibe apenas o resumo coletado automaticamente. A íntegra é publicada
                pelo veículo original.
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
          Ver mais ({filtradas.length - visiveis} restantes)
        </button>
      )}
    </div>
  );
}
