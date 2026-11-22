import type { Painel } from '../types';

interface Props {
  painel: Painel | null;
}

/** Ranking limpo dos municípios com mais casos confirmados (dado oficial). */
export default function TopMunicipios({ painel }: Props) {
  const comCasos = (painel?.oficial?.porMunicipio ?? []).filter((m) => m.confirmados > 0);
  const top = comCasos.slice(0, 8);
  const maximo = top[0]?.confirmados ?? 1;

  return (
    <section className="card">
      <h2>
        <span className="num-secao">03</span>Municípios com mais casos
      </h2>
      <p className="dica">confirmados oficiais, por município de residência</p>

      {top.length === 0 ? (
        <p className="aviso">Sem dados oficiais ainda — a sincronização está em andamento.</p>
      ) : (
        <ol className="ranking">
          {top.map((m) => (
            <li key={m.codigo}>
              <div className="ranking-topo">
                <span className="ranking-nome">{m.nome}</span>
                <span className="ranking-valor">
                  {m.confirmados.toLocaleString('pt-BR')}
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
        {comCasos.length > 0
          ? `${comCasos.length} municípios com casos confirmados · e-SUS Sinan`
          : 'e-SUS Sinan'}
      </p>
    </section>
  );
}
