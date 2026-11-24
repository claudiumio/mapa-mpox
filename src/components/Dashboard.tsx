import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Painel } from '../types';
import { formatarData } from '../format';

const ESTILO_TOOLTIP = {
  background: '#ffffff',
  border: '1px solid #e4e7ea',
  borderRadius: 10,
  color: '#171a1d',
  fontSize: 12.5,
  boxShadow: '0 1px 2px rgba(20,24,28,0.05)',
} as const;

/**
 * Linha de estatísticas logo abaixo do cabeçalho. Com um município em foco os
 * rótulos mudam de estado para município: dizer "no RJ" com número de Niterói
 * seria o tipo de erro que destrói a confiança no painel.
 */
export function Estatisticas({ painel }: { painel: Painel | null }) {
  const estado = painel?.oficial?.estado;
  const municipios = painel?.oficial?.porMunicipio ?? [];
  const foco = painel?.municipioFoco ? municipios.find((m) => m.codigo === painel.municipioFoco) : null;

  const confirmados = foco ? foco.confirmados : (estado?.confirmados ?? 0);
  const notificacoes = foco ? foco.notificacoes : (estado?.notificacoes ?? 0);
  const provaveis = foco ? (foco.provaveis ?? 0) : (estado?.provaveis ?? 0);
  const comCasos = municipios.filter((m) => m.confirmados > 0).length;
  const ultimaSemana = (painel?.ocorrencias ?? []).filter(
    (o) => Date.now() - Date.parse(o.coletado_em) < 7 * 24 * 60 * 60 * 1000,
  ).length;
  const onde = foco ? foco.nome : 'no RJ';

  // Com um município em foco o número de municípios não se aplica: o card passa a
  // dizer se aquele município tem caso, em vez de repetir "1 de 92".
  const valorMunicipios = foco
    ? foco.confirmados > 0
      ? 'com casos'
      : 'sem casos'
    : `${comCasos} de 92`;

  return (
    <div className="estatisticas">
      <div className="card estatistica principal">
        <span className="rotulo">Casos confirmados {onde}</span>
        <span className="valor">{confirmados.toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          e-SUS Sinan — Ministério da Saúde
          {estado ? ` · sincronizado ${formatarData(estado.concluidaEm.slice(0, 10))}` : ''}
        </span>
      </div>
      <div className="card estatistica">
        <span className="rotulo">Municípios com casos</span>
        <span className="valor">{valorMunicipios}</span>
        <span className="detalhe">confirmados por município de residência</span>
      </div>
      <div className="card estatistica">
        <span className="rotulo">Notificações {onde}</span>
        <span className="valor">{notificacoes.toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          {provaveis > 0
            ? `${provaveis.toLocaleString('pt-BR')} ainda prováveis`
            : 'inclui casos em investigação'}
        </span>
      </div>
      <div className="card estatistica">
        <span className="rotulo">Notícias monitoradas</span>
        <span className="valor">{painel?.registros ?? 0}</span>
        <span className="detalhe">
          {ultimaSemana > 0
            ? `${ultimaSemana} nos últimos 7 dias · coleta a cada 3 h`
            : 'coleta automática a cada 3 h'}
        </span>
      </div>
    </div>
  );
}

/**
 * Casos confirmados por semana epidemiológica, da base oficial. É a série que
 * alimenta o diagrama de controle: compara o período atual com o comportamento
 * habitual, em vez de mostrar manchetes acumuladas que se repetem.
 */
function formatarDia(iso: string): string {
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

/** Dias entre o fim da última semana com dado e hoje. */
function diasDeDefasagem(fim: string): number {
  const alvo = new Date(`${fim}T00:00:00Z`).getTime();
  if (Number.isNaN(alvo)) return 0;
  return Math.max(0, Math.floor((Date.now() - alvo) / 86_400_000));
}

export function SerieTemporal({ painel }: { painel: Painel | null }) {
  const serie = useMemo(
    () =>
      (painel?.serie ?? [])
        .filter((p) => p.semana >= 1 && p.semana <= 53)
        .map((p) => ({
          data: `SE ${p.semana}/${String(p.ano).slice(2)}`,
          casos: p.confirmados,
          notificacoes: p.notificacoes,
        })),
    [painel],
  );

  if (!painel || serie.length === 0) {
    return null;
  }

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>
          Casos confirmados por semana epidemiológica
        </h2>
        <span className="dica">e-SUS Sinan · por data de início dos sintomas</span>
      </div>
      <div className="area-grafico">
        <ResponsiveContainer>
          <AreaChart data={serie} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            <defs>
              <linearGradient id="corSerie" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#b3541e" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#b3541e" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#eef0f2" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="data"
              tick={{ fill: '#98a0aa', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: '#eef0f2' }}
            />
            <YAxis
              tick={{ fill: '#98a0aa', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Tooltip contentStyle={ESTILO_TOOLTIP} cursor={{ stroke: '#c9ced4' }} />
            <Area
              type="monotone"
              dataKey="casos"
              name="Confirmados"
              stroke="#b3541e"
              strokeWidth={2}
              fill="url(#corSerie)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="nota">
        Cada ponto conta os casos confirmados cuja data de início dos sintomas caiu
        naquela semana epidemiológica, contada de domingo a sábado segundo o
        calendário do Sinan. Semanas sem registro aparecem com zero porque a
        notificação é a fonte, não a ocorrência do caso.
        {painel.municipioFoco ? ' Série do município selecionado.' : ' Série do estado.'}
        {painel.serieUltima && (
          <>
            {' '}
            A base oficial tem registro até a{' '}
            <strong>
              SE {painel.serieUltima.semana}/{String(painel.serieUltima.ano).slice(2)}
            </strong>{' '}
            ({formatarDia(painel.serieUltima.inicio)} a {formatarDia(painel.serieUltima.fim)}), o último
            lote publicado pelo Ministério da Saúde
            {diasDeDefasagem(painel.serieUltima.fim) > 30 ? (
              <>
                {' '}
                — há <strong>{diasDeDefasagem(painel.serieUltima.fim)} dias</strong>. As semanas
                seguintes ainda não estão na fonte oficial; o que ocorreu depois disso aparece apenas
                na camada de notícias.
              </>
            ) : (
              '.'
            )}
          </>
        )}
      </p>
    </section>
  );
}
