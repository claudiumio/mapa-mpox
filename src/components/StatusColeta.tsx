import type { Painel } from '../types';
import { desdeQuando } from '../format';
import { useIdioma } from '../idioma';

interface Props {
  painel: Painel | null;
}

/** Estado compacto das duas alimentações: dados oficiais e rede de notícias. */
export default function StatusColeta({ painel }: Props) {
  const { idioma, t } = useIdioma();
  const oficial = painel?.oficial;
  const estadoOficial = oficial?.estado;
  const progresso = oficial?.progresso;
  const execucao = painel?.ultimaExecucao;
  const fontes = painel?.fontes ?? [];

  const noticias = (painel?.porTipo ?? []).find((t) => t.tipo === 'noticia')?.total ?? 0;
  const boletins = (painel?.porTipo ?? []).find((t) => t.tipo === 'boletim')?.total ?? 0;

  let classeOficial = 'erro';
  if (estadoOficial) {
    classeOficial = estadoOficial.comLacunas > 0 ? 'atencao' : 'ok';
  } else if (progresso) {
    classeOficial = 'atencao';
  }

  // Uma rodada em que só parte das fontes responde não é saudável, mesmo com status "concluida".
  const classeNoticias = execucao && execucao.fontes_erro === 0 ? 'ok' : 'atencao';

  return (
    <section className="card">
      <h2>
        {t('Como este painel é alimentado', 'How this dashboard is fed')}
      </h2>
      <p className="dica">{t('sem lançamento manual — tudo coletado de fontes públicas', 'no manual entry — everything is collected from public sources')}</p>

      <div className="bloco-fonte-dados">
        <span className={`marcador ${classeOficial}`} />
        <div className="bloco-conteudo">
          <div className="bloco-titulo">{t('Dados oficiais — e-SUS Sinan', 'Official data — e-SUS Sinan')}</div>
          <div className="bloco-sub">
            {estadoOficial
              ? `${t('Ministério da Saúde', 'Ministry of Health')} · ${estadoOficial.notificacoes.toLocaleString(idioma)} ${t('notificações no RJ', 'notifications in Rio de Janeiro')} · ${t('atualizado', 'updated')} ${desdeQuando(estadoOficial.concluidaEm, idioma)}`
              : t('primeira sincronização em andamento', 'initial sync in progress')}
            {estadoOficial && estadoOficial.comLacunas > 0 && (
              <span className="selo-parcial">{t('com lacunas', 'with gaps')}</span>
            )}
          </div>
          <div className="bloco-sub">{t('sincronização automática a cada 1 h', 'automatic sync every 1 h')}</div>
          {progresso && (
            <div className="barra-progresso">
              <div
                className="barra-preenchida"
                style={{
                  transform: `scaleX(${Math.min(1, (progresso.pagina + 1) / (progresso.paginasAprox || 76)).toFixed(3)})`,
                }}
              />
              <small>
                {t('varredura da base nacional: página', 'national database scan: page')} {progresso.pagina + 1}{' '}
                {t('de', 'of')} ~{progresso.paginasAprox || 76}
              </small>
            </div>
          )}
        </div>
      </div>

      <div className="bloco-fonte-dados">
        <span className={`marcador ${classeNoticias}`} />
        <div className="bloco-conteudo">
          <div className="bloco-titulo">{t('Notícias e boletins', 'News and bulletins')}</div>
          <div className="bloco-sub">
            {execucao
              ? `${noticias} ${t('notícias', 'news items')} · ${boletins} ${t('boletins', 'bulletins')} · ${t('coleta', 'collection')} ${desdeQuando(execucao.finalizada_em ?? execucao.iniciada_em, idioma)}`
              : t('primeira coleta em andamento', 'initial collection in progress')}
          </div>
          <div className="bloco-sub">{t('coleta automática a cada 3 h', 'automatic collection every 3 h')}</div>
          {execucao && execucao.fontes_erro > 0 && (
            <div className="bloco-sub">
              {t('última rodada', 'last run')}: {execucao.fontes_ok} {t('de', 'of')}{' '}
              {execucao.fontes_ok + execucao.fontes_erro} {t('fontes responderam', 'sources responded')},{' '}
              {execucao.fontes_erro} {t('falharam', 'failed')}
              <span className="selo-parcial">{t('coleta parcial', 'partial collection')}</span>
            </div>
          )}
        </div>
      </div>

      <details className="fontes">
        <summary>
          {t('Fontes monitoradas', 'Monitored sources')} ({fontes.length})
        </summary>
        <ul className="fontes-lista">
          {fontes.map((f) => (
            <li key={f.id}>
              <span className={`marca ${f.tipo}`} />
              {f.nome}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
