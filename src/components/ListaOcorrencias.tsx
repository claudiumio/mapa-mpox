import { useMemo, useState } from 'react';
import type { Ocorrencia } from '../types';
import { formatarData } from '../format';

interface Props {
  ocorrencias: Ocorrencia[];
  selecionado: string | null;
  onLimparFiltro: () => void;
}

const ITENS_POR_PAGINA = 25;

export default function ListaOcorrencias({ ocorrencias, selecionado, onLimparFiltro }: Props) {
  const [verMais, setVerMais] = useState(ITENS_POR_PAGINA);

  const itens = useMemo(() => {
    if (!selecionado) return ocorrencias;
    return ocorrencias.filter((o) => o.municipio_codigo === selecionado);
  }, [ocorrencias, selecionado]);

  const visiveis = itens.slice(0, verMais);
  const nomeFiltro = itens[0]?.municipio_nome ?? selecionado;

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>
          <span className="num-secao">06</span>
          Notícias e boletins coletados
          <span className="contador">{itens.length}</span>
        </h2>
        {selecionado && (
          <button className="botao-filtro" onClick={onLimparFiltro}>
            filtrado: {nomeFiltro} ✕
          </button>
        )}
      </div>

      {itens.length === 0 ? (
        <p className="aviso">Nenhuma ocorrência{selecionado ? ' para este município' : ''}.</p>
      ) : (
        <div className="tabela-rolavel">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Município</th>
                <th className="num">Casos</th>
                <th>Manchete</th>
                <th>Fonte</th>
                <th>Tipo</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((o) => (
                <tr key={o.id}>
                  <td className="cel-data">{formatarData(o.publicado_em ?? o.coletado_em)}</td>
                  <td>
                    {o.municipio_nome ?? <span className="cel-estadual">Estado do RJ</span>}
                  </td>
                  <td className="num">{o.casos > 0 ? o.casos : '—'}</td>
                  <td className="cel-manchete">
                    <a href={o.url} target="_blank" rel="noreferrer">
                      {o.titulo}
                    </a>
                    {o.trecho && <small>{o.trecho}</small>}
                  </td>
                  <td className="cel-fonte">{o.fonte}</td>
                  <td>
                    <span className={`badge ${o.tipo}`}>
                      {o.tipo === 'noticia' ? 'Notícia' : 'Boletim'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {verMais < itens.length && (
        <button className="botao-vermais" onClick={() => setVerMais((v) => v + ITENS_POR_PAGINA)}>
          Ver mais ({itens.length - verMais} restantes)
        </button>
      )}
    </section>
  );
}
