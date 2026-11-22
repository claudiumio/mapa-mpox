import { useEffect, useState } from 'react';
import { getJSON } from '../api';
import { desdeQuando } from '../format';

/**
 * Mostra por que cada número do painel entrou. O endpoint /api/decisions registra
 * o veredito de cada ocorrência — regras determinísticas mais um modelo que
 * confirma se o trecho sustenta o total. Sem isso o painel pede confiança, não a
 * demonstra.
 */

interface Decisao {
  id: number;
  escopo: string;
  referencia: string | null;
  veredito: 'confirmada' | 'revisar' | 'rejeitada';
  confianca: number;
  motivo: string;
  modelo: string;
  dados: Record<string, unknown> | null;
  criadaEm: string;
}

interface Resumo {
  total: number;
  confirmadas: number;
  revisar: number;
  rejeitadas: number;
  confiancaMedia: number | null;
}

interface Resposta {
  itens: Decisao[];
  resumo: Resumo;
}

const ROTULO_VEREDITO: Record<Decisao['veredito'], string> = {
  confirmada: 'confirmada',
  revisar: 'revisar',
  rejeitada: 'rejeitada',
};

export default function Confianca({ municipioFoco }: { municipioFoco: string | null }) {
  const [dados, setDados] = useState<Resposta | null>(null);

  useEffect(() => {
    let ativo = true;
    getJSON<Resposta>('/api/decisions?limite=60')
      .then((r) => {
        if (ativo) setDados(r);
      })
      .catch(() => {
        if (ativo) setDados(null);
      });
    return () => {
      ativo = false;
    };
  }, []);

  if (!dados || dados.resumo.total === 0) return null;

  const { resumo, itens } = dados;
  const coleta = itens.find((d) => d.escopo === 'coleta');

  const visiveis = itens
    .filter((d) => d.escopo === 'ocorrencia')
    .filter((d) => {
      if (municipioFoco) return d.dados?.municipioCodigo === municipioFoco;
      return true;
    })
    .slice(0, 6);

  const confiancaMedia =
    resumo.confiancaMedia === null ? '—' : `${Math.round(resumo.confiancaMedia * 100)}%`;

  let classeColeta = 'tom-atencao';
  if (coleta?.veredito === 'confirmada') classeColeta = 'tom-ok';
  else if (coleta?.veredito === 'rejeitada') classeColeta = 'tom-erro';

  return (
    <section className="card confianca">
      <div className="card-cabecalho">
        <h2>
          Confiança dos dados
        </h2>
        <span className="dica">auditoria automática de cada número</span>
      </div>

      <div className="confianca-resumo">
        <div>
          <span className="confianca-numero">{resumo.total}</span>
          <span className="confianca-rotulo">decisões registradas</span>
        </div>
        <div>
          <span className="confianca-numero ok">{resumo.confirmadas}</span>
          <span className="confianca-rotulo">confirmadas</span>
        </div>
        <div>
          <span className="confianca-numero atencao">{resumo.revisar}</span>
          <span className="confianca-rotulo">para revisar</span>
        </div>
        <div>
          <span className="confianca-numero erro">{resumo.rejeitadas}</span>
          <span className="confianca-rotulo">rejeitadas</span>
        </div>
        <div>
          <span className="confianca-numero">{confiancaMedia}</span>
          <span className="confianca-rotulo">confiança média</span>
        </div>
      </div>

      {coleta && (
        <p className={`confianca-coleta ${classeColeta}`}>
          Coleta: {coleta.motivo} ({desdeQuando(coleta.criadaEm)})
        </p>
      )}

      <ul className="confianca-lista">
        {visiveis.map((d) => (
          <li key={d.id} className={`confianca-item veredito-${d.veredito}`}>
            <div className="confianca-item-topo">
              <span className="confianca-selo">{ROTULO_VEREDITO[d.veredito]}</span>
              <span className="confianca-valor">
                {typeof d.dados?.casos === 'number'
                  ? `${d.dados.casos.toLocaleString('pt-BR')} casos`
                  : 'casos não identificados'}
                {d.dados?.municipio ? ` · ${String(d.dados.municipio)}` : ''}
              </span>
              <span className="confianca-pct">{Math.round(d.confianca * 100)}%</span>
            </div>
            <p className="confianca-motivo">{d.motivo}</p>
            <span className="confianca-fonte">
              {d.modelo} · {desdeQuando(d.criadaEm)}
            </span>
          </li>
        ))}
      </ul>

      <p className="nota">
        Cada número passa por regras que barram o impossível (total acima da população,
        número fora de escala) e por um modelo que confirma se o trecho da matéria
        sustenta aquele total. O modelo só pode rebaixar a confiança, nunca promover um
        dado que as regras reprovaram. Números marcados como revisar não entram nas cores
        do mapa.
      </p>
    </section>
  );
}
