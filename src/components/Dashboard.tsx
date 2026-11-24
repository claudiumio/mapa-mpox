import { useMemo } from 'react';
import { usePainelStore } from '../store';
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
  const noticias = painel?.noticias;

  const oficial = foco ? foco.confirmados : (estado?.confirmados ?? 0);

  // Confirmado publicado = o oficial acrescido do que a imprensa relata a mais, por
  // município. A soma é segura porque a consolidação já garantiu, em cada município,
  // que o valor noticiado é maior que o oficial e que é o maior já publicado — nunca
  // a soma de dois boletins.
  const extraNoticiado = foco
    ? (noticias?.confirmados.municipios.find((m) => m.codigo === foco.codigo)?.diferenca ?? 0)
    : (noticias?.confirmados.total ?? 0);
  const confirmados = oficial + extraNoticiado;

  // Suspeito é outro conjunto: caso que a imprensa relata e o sistema oficial ainda
  // não classificou. Não se soma ao confirmado, nem o substitui.
  const suspeitos = foco
    ? (noticias?.suspeitos.municipios.find((m) => m.codigo === foco.codigo)?.diferenca ?? 0)
    : (noticias?.suspeitos.total ?? 0);

  const notificacoes = foco ? foco.notificacoes : (estado?.notificacoes ?? 0);
  const provaveis = foco ? (foco.provaveis ?? 0) : (estado?.provaveis ?? 0);
  const comCasos = municipios.filter((m) => m.confirmados > 0).length;
  const onde = foco ? foco.nome : 'no RJ';
  const ano = painel?.ano;
  const recorte = ano ? ` em ${ano}` : ' desde 2022';

  const valorMunicipios = foco
    ? foco.confirmados > 0
      ? 'com casos'
      : 'sem casos'
    : `${comCasos} de 92`;

  return (
    <div className="estatisticas">
      <div className="card estatistica principal">
        <span className="rotulo">Casos confirmados {onde}{recorte}</span>
        <span className="valor">{confirmados.toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          {extraNoticiado > 0
            ? `${oficial.toLocaleString('pt-BR')} no e-SUS Sinan + ${extraNoticiado.toLocaleString('pt-BR')} noticiados`
            : 'e-SUS Sinan — Ministério da Saúde'}
          {estado ? ` · sincronizado ${formatarData(estado.concluidaEm.slice(0, 10))}` : ''}
        </span>
        {!foco && painel?.estadualNoticiado && painel.estadualNoticiado.total > confirmados && (
          <span className="detalhe estadual-noticiado">
            A imprensa noticia até{' '}
            <strong>{painel.estadualNoticiado.total.toLocaleString('pt-BR')}</strong> no estado
            ({painel.estadualNoticiado.fonte ?? 'imprensa'}
            {painel.estadualNoticiado.publicadoEm
              ? `, ${formatarData(painel.estadualNoticiado.publicadoEm.slice(0, 10))}`
              : ''}
            ) — total estadual, sem recorte por município
          </span>
        )}
      </div>

      <div className="card estatistica suspeitos">
        <span className="rotulo">Casos suspeitos {onde}{recorte}</span>
        <span className="valor">{suspeitos.toLocaleString('pt-BR')}</span>
        <span className="detalhe">
          {suspeitos > 0
            ? 'noticiados, aguardando classificação oficial'
            : 'nenhum caso suspeito noticiado no período'}
        </span>
        {!foco && painel?.estadualSuspeitoNoticiado && painel.estadualSuspeitoNoticiado.total > suspeitos && (
          <span className="detalhe estadual-noticiado">
            A imprensa noticia até{' '}
            <strong>{painel.estadualSuspeitoNoticiado.total.toLocaleString('pt-BR')}</strong>{' '}
            suspeitos no estado ({painel.estadualSuspeitoNoticiado.fonte ?? 'imprensa'}
            {painel.estadualSuspeitoNoticiado.publicadoEm
              ? `, ${formatarData(painel.estadualSuspeitoNoticiado.publicadoEm.slice(0, 10))}`
              : ''}
            )
          </span>
        )}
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

/**
 * Eixo de semanas: "SE 36" em cima e o ano embaixo.
 *
 * O rótulo anterior era `SE 36/26`, que se lê como fração — foi lido como "36 de
 * 26 semanas", e o ano tem 52 ou 53. Separar em duas linhas tira a ambiguidade
 * sem encurtar o eixo.
 */
function EticoSemana({ x, y, payload }: { x?: number; y?: number; payload?: { value?: string } }) {
  const [rotulo, ano] = String(payload?.value ?? '').split('\n');
  return (
    <g transform={`translate(${Number(x) || 0},${Number(y) || 0})`}>
      <text x={0} y={0} dy={11} textAnchor="middle" fill="#98a0aa" fontSize={11}>
        {rotulo}
      </text>
      <text x={0} y={0} dy={24} textAnchor="middle" fill="#b9b1a2" fontSize={9.5}>
        {ano}
      </text>
    </g>
  );
}

/** "2026-08-30" vira "30/08". */
const diaMes = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

export function SerieTemporal({ painel }: { painel: Painel | null }) {
  // O painel acompanha o surto em curso, não a série histórica inteira. Abrir em 2022
  // (o pico antigo, 1.346 dos 2.061 casos) esmagava o que está acontecendo agora e dava
  // a impressão de que o assunto era outro ano. A janela padrão é o ano corrente; a
  // série completa fica a um clique, porque o histórico continua sendo o contexto.
  const anoCorrente = painel?.serieUltima?.ano ?? new Date().getFullYear();
  const { escolherAno } = usePainelStore();
  const tudoAtivo = painel?.ano === null;

  const serie = useMemo(
    () =>
      (painel?.serie ?? [])
        .filter((p) => p.semana >= 1 && p.semana <= 53)
        .map((p) => ({
          rotulo: `SE ${p.semana}\n${p.ano}`,
          casos: p.confirmados,
          notificacoes: p.notificacoes,
          periodo:
            p.inicio && p.fim
              ? `SE ${p.semana} de ${p.ano} · ${diaMes(p.inicio)} a ${diaMes(p.fim)} de ${p.ano}`
              : `SE ${p.semana} de ${p.ano}`,
        })),
    [painel],
  );

  const totalNaTela = useMemo(() => serie.reduce((s, p) => s + p.casos, 0), [serie]);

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
      <div className="serie-janela" role="group" aria-label="Janela do gráfico">
        <button
          type="button"
          onClick={() => escolherAno(anoCorrente)}
          aria-pressed={!tudoAtivo}
        >
          {anoCorrente}
        </button>
        <button
          type="button"
          onClick={() => escolherAno(null)}
          aria-pressed={tudoAtivo}
        >
          Série completa
        </button>
      </div>
      <div className="area-grafico">
        <ResponsiveContainer>
          <AreaChart data={serie} margin={{ top: 8, right: 12, bottom: 6, left: -16 }}>
            <defs>
              <linearGradient id="corSerie" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#b3541e" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#b3541e" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#eef0f2" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="rotulo"
              tick={<EticoSemana />}
              height={40}
              tickLine={false}
              axisLine={{ stroke: '#eef0f2' }}
            />
            <YAxis
              tick={{ fill: '#98a0aa', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={ESTILO_TOOLTIP}
              cursor={{ stroke: '#c9ced4' }}
              labelFormatter={(_, carga) => {
                const ponto = carga?.[0]?.payload as { periodo?: string } | undefined;
                return ponto?.periodo ?? '';
              }}
            />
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
        Cada ponto é uma semana epidemiológica: sete dias, de domingo a sábado, segundo o
        calendário do Sinan. O ano tem <strong>52 ou 53 semanas</strong>, e o número de
        baixo de cada marca do eixo é o <strong>ano</strong>, não um denominador — a
        série começa em 2022 e vai até o último lote publicado. Semanas sem registro
        aparecem com zero porque a notificação é a fonte, não a ocorrência do caso.
        {painel.municipioFoco ? ' Série do município selecionado.' : ' Série do estado.'}
        {tudoAtivo ? (
          <>
            {' '}
            Mostrando <strong>a série completa</strong>, com{' '}
            {totalNaTela.toLocaleString('pt-BR')} casos confirmados no total. O pico de 2022 é o
            surto inicial, não a situação atual.
          </>
        ) : (
          <>
            {' '}
            O gráfico mostra <strong>{anoCorrente}</strong>. O histórico completo está em{' '}
            <em>Série completa</em>.
          </>
        )}
        {painel.serieUltima && (
          <>
            {' '}
            A base oficial tem registro até a{' '}
            <strong>
              SE {painel.serieUltima.semana} de {painel.serieUltima.ano}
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
