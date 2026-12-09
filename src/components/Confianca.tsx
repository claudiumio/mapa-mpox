import { useEffect, useState } from 'react';
import { getJSON } from '../api';
import { desdeQuando } from '../format';
import { useIdioma } from '../idioma';
import type { ResumoValidacao } from '../types';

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
  /** Segunda opinião de outro modelo sobre uma decisão em revisar. */
  revisao?: {
    veredito: Decisao['veredito'];
    confianca: number;
    motivo: string;
    modelo: string;
    dados: Record<string, unknown> | null;
    criadaEm: string;
  } | null;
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

const ROTULO_VEREDITO: Record<Decisao['veredito'], [string, string]> = {
  confirmada: ['confirmada', 'confirmed'],
  revisar: ['revisar', 'review'],
  rejeitada: ['rejeitada', 'rejected'],
};

export default function Confianca({ municipioFoco }: { municipioFoco: string | null }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [validacao, setValidacao] = useState<ResumoValidacao | null>(null);
  const { idioma, t } = useIdioma();

  useEffect(() => {
    let ativo = true;
    getJSON<Resposta>('/api/decisions?limite=60')
      .then((r) => {
        if (ativo) setDados(r);
      })
      .catch(() => {
        if (ativo) setDados(null);
      });
    getJSON<ResumoValidacao>('/api/validacao')
      .then((r) => {
        if (ativo) setValidacao(r);
      })
      .catch(() => {
        if (ativo) setValidacao(null);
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
          {t('Confiança dos dados', 'Data confidence')}
        </h2>
        <span className="dica">{t('auditoria automática de cada número', 'automatic audit of every figure')}</span>
      </div>

      <div className="confianca-resumo">
        <div>
          <span className="confianca-numero">{resumo.total}</span>
          <span className="confianca-rotulo">{t('decisões registradas', 'recorded decisions')}</span>
        </div>
        <div>
          <span className="confianca-numero ok">{resumo.confirmadas}</span>
          <span className="confianca-rotulo">{t('confirmadas', 'confirmed')}</span>
        </div>
        <div>
          <span className="confianca-numero atencao">{resumo.revisar}</span>
          <span className="confianca-rotulo">{t('para revisar', 'to review')}</span>
        </div>
        <div>
          <span className="confianca-numero erro">{resumo.rejeitadas}</span>
          <span className="confianca-rotulo">{t('rejeitadas', 'rejected')}</span>
        </div>
        <div>
          <span className="confianca-numero">{confiancaMedia}</span>
          <span className="confianca-rotulo">{t('confiança média', 'average confidence')}</span>
        </div>
      </div>

      {coleta && (
        <p className={`confianca-coleta ${classeColeta}`}>
          {t('Coleta', 'Collection')}: {coleta.motivo} ({desdeQuando(coleta.criadaEm, idioma)})
        </p>
      )}

      {validacao && validacao.totalSinais > 0 && (
        <div className="validacao-resumo">
          <strong>{t('Validação retrospectiva contra o oficial', 'Retrospective validation against official data')}:</strong>{' '}
          <span>
            {validacao.totalSinais} {t('sinais rastreados', 'tracked signals')} ·{' '}
            {validacao.confirmados} {t('confirmados depois pelo oficial', 'later confirmed officially')} ·{' '}
            {validacao.pendentes} {t('em acompanhamento', 'pending')}
            {validacao.precisao !== null && (
              <>
                {' '}· {t('precisão', 'precision')}: <strong>{Math.round(validacao.precisao * 100)}%</strong>
              </>
            )}
            {validacao.leadTimeMedioDias !== null && (
              <>
                {' '}· {t('antecedência média', 'avg lead time')}: <strong>{validacao.leadTimeMedioDias.toLocaleString(idioma)} {t('dias', 'days')}</strong>
              </>
            )}
          </span>
        </div>
      )}

      <ul className="confianca-lista">
        {visiveis.map((d) => (
          <li key={d.id} className={`confianca-item veredito-${d.veredito}`}>
            <div className="confianca-item-topo">
              <span className="confianca-selo">{t(...ROTULO_VEREDITO[d.veredito])}</span>
              <span className="confianca-valor">
                {typeof d.dados?.casos === 'number'
                  ? `${d.dados.casos.toLocaleString(idioma)} ${d.dados.casos === 1 ? t('caso', 'case') : t('casos', 'cases')}`
                  : t('casos não identificados', 'cases not identified')}
                {d.dados?.municipio ? ` · ${String(d.dados.municipio)}` : ''}
              </span>
              <span className="confianca-pct">{Math.round(d.confianca * 100)}%</span>
            </div>
            <p className="confianca-motivo">{d.motivo}</p>
            {d.revisao && (
              <p className="confianca-revisao">
                {t('Segunda opinião:', 'Second opinion:')}{' '}
                {d.revisao.dados?.concordaComJuiz === true
                  ? t('corrobora a dúvida', 'backs the doubt')
                  : t('diverge e sustenta o número', 'disagrees and supports the figure')}
                {' · '}
                {Math.round(d.revisao.confianca * 100)}% · {d.revisao.modelo}
              </p>
            )}
            <span className="confianca-fonte">{desdeQuando(d.criadaEm, idioma)}</span>
          </li>
        ))}
      </ul>

      <p className="nota">
        {t(
          'Cada número passa por regras que barram o impossível (total acima da população, número fora de escala) e por uma checagem que confirma se o trecho da matéria sustenta aquele total. A checagem só pode rebaixar a confiança, nunca promover um dado que as regras reprovaram. Números marcados como revisar não entram nas cores do mapa.',
          'Every figure passes rules that block the impossible (a total above the population, a count out of scale) and a check that confirms whether the source excerpt supports that total. The check can only lower confidence, never promote data the rules rejected. Numbers marked for review do not appear in the map colors.',
        )}
      </p>
    </section>
  );
}
