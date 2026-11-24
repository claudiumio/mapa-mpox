import type { Painel } from '../types';
import { desdeQuando } from '../format';

interface Props {
  painel: Painel | null;
}

/** Estado compacto das duas alimentações: dados oficiais e rede de notícias. */
export default function StatusColeta({ painel }: Props) {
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
        Como este painel é alimentado
      </h2>
      <p className="dica">sem lançamento manual — tudo coletado de fontes públicas</p>

      <div className="bloco-fonte-dados">
        <span className={`marcador ${classeOficial}`} />
        <div className="bloco-conteudo">
          <div className="bloco-titulo">Dados oficiais — e-SUS Sinan</div>
          <div className="bloco-sub">
            {estadoOficial
              ? `Ministério da Saúde · ${estadoOficial.notificacoes.toLocaleString('pt-BR')} notificações no RJ · atualizado ${desdeQuando(estadoOficial.concluidaEm)}`
              : 'primeira sincronização em andamento'}
            {estadoOficial && estadoOficial.comLacunas > 0 && (
              <span className="selo-parcial">com lacunas</span>
            )}
          </div>
          <div className="bloco-sub">sincronização automática a cada 1 h</div>
          {progresso && (
            <div className="barra-progresso">
              <div
                className="barra-preenchida"
                style={{
                  transform: `scaleX(${Math.min(1, (progresso.pagina + 1) / (progresso.paginasAprox || 76)).toFixed(3)})`,
                }}
              />
              <small>varredura da base nacional: página {progresso.pagina + 1} de ~{progresso.paginasAprox || 76}</small>
            </div>
          )}
        </div>
      </div>

      <div className="bloco-fonte-dados">
        <span className={`marcador ${classeNoticias}`} />
        <div className="bloco-conteudo">
          <div className="bloco-titulo">Notícias e boletins</div>
          <div className="bloco-sub">
            {execucao
              ? `${noticias} notícias · ${boletins} boletins · coleta ${desdeQuando(execucao.finalizada_em ?? execucao.iniciada_em)}`
              : 'primeira coleta em andamento'}
          </div>
          <div className="bloco-sub">coleta automática a cada 3 h</div>
          {execucao && execucao.fontes_erro > 0 && (
            <div className="bloco-sub">
              última rodada: {execucao.fontes_ok} de {execucao.fontes_ok + execucao.fontes_erro} fontes
              responderam, {execucao.fontes_erro} falharam
              <span className="selo-parcial">coleta parcial</span>
            </div>
          )}
        </div>
      </div>

      <details className="fontes">
        <summary>Fontes monitoradas ({fontes.length})</summary>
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
