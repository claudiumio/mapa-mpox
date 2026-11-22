import { useMemo, useState } from 'react';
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

/** Linha de estatísticas logo abaixo do cabeçalho. */
export function Estatisticas({ painel }: { painel: Painel | null }) {
  const oficial = painel?.oficial?.estado;
  const comCasos = (painel?.oficial?.porMunicipio ?? []).filter((m) => m.confirmados > 0).length;
  const ultimaSemana = (painel?.ocorrencias ?? []).filter(
    (o) => Date.now() - Date.parse(o.coletado_em) < 7 * 24 * 60 * 60 * 1000,
  ).length;

  return (
    <div className="estatisticas">
      <div className="card estatistica principal">
        <span className="rotulo">Casos confirmados no RJ</span>
        <span className="valor">{(oficial?.confirmados ?? 0).toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          e-SUS Sinan — Ministério da Saúde{oficial ? ` · sincronizado ${formatarData(oficial.concluidaEm.slice(0, 10))}` : ''}
        </span>
      </div>
      <div className="card estatistica">
        <span className="rotulo">Municípios com casos</span>
        <span className="valor">{comCasos} de 92</span>
        <span className="detalhe">confirmados por município de residência</span>
      </div>
      <div className="card estatistica">
        <span className="rotulo">Notificações no RJ</span>
        <span className="valor">{(oficial?.notificacoes ?? 0).toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          {oficial?.provaveis ? `${oficial.provaveis.toLocaleString('pt-BR')} ainda prováveis` : 'inclui casos em investigação'}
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

/** Série de casos noticiados por data (rede de notícias e boletins). */
export function SerieTemporal({ painel }: { painel: Painel | null }) {
  const serie = useMemo(
    () => (painel?.porDia ?? []).map((p) => ({ data: formatarData(p.dia), casos: p.casos })),
    [painel],
  );

  if (!painel || painel.registros === 0) {
    return null;
  }

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>
          <span className="num-secao">05</span>Casos noticiados por data
        </h2>
        <span className="dica">rede de notícias e boletins — monitoramento automático</span>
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
              name="Casos"
              stroke="#b3541e"
              strokeWidth={2}
              fill="url(#corSerie)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="nota">
        Cada ponto soma, por dia, o maior total divulgado por município na rede de notícias.
        Totais acumulados se repetem entre dias — a curva não equivale a casos novos.
      </p>
    </section>
  );
}
