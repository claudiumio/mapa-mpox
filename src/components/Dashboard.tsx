import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePainelStore } from '../store';
import type { Painel } from '../types';
import { formatarData } from '../format';
import { URL_SES_RJ } from '../ses-rj';
import {
  TOTAL_MUNICIPIOS_RJ,
  idadeLegivel,
  semMunicipioAtribuivel,
  situacaoSesRj,
} from '../ses';

const ESTILO_TOOLTIP = {
  background: '#ffffff',
  border: '1px solid #e4e7ea',
  borderRadius: 10,
  color: '#171a1d',
  fontSize: 12.5,
  boxShadow: '0 1px 2px rgba(20,24,28,0.05)',
} as const;

interface Cartao {
  rotulo: string;
  valor: number | null;
  fonte: string;
  nota?: string;
  taxa?: boolean;
  compacto?: boolean;
}

const inteiro = (valor: number) => valor.toLocaleString('pt-BR');
const taxa = (valor: number) =>
  valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Panorama: um número por cartão, cada um com a fonte e a data ao lado. O painel
 * prefere a publicação da SES-RJ porque é a única que fecha estado e município no
 * mesmo recorte de ano; onde ela não existe — série histórica, indicador que só o
 * Sinan publica — o cartão diz que veio do Sinan, em vez de completar com zero.
 */
export function Estatisticas({ painel }: { painel: Painel }) {
  const { sesRj, municipioFoco, oficial, ano } = painel;
  const situacao = situacaoSesRj(sesRj, ano);
  const ses = situacao?.publicacao ?? null;
  const estado = oficial.estado;
  const municipioSinan = oficial.porMunicipio.find((m) => m.codigo === municipioFoco);
  const municipioSes = ses?.municipios.find((m) => m.codigo === municipioFoco);

  const fonteSes = ses ? `SES-RJ · ${formatarData(ses.atualizadoEm)}` : '';
  const dataSinan = municipioFoco ? municipioSinan?.atualizadoEm : estado?.concluidaEm;
  const fonteSinan = `e-SUS Sinan${dataSinan ? ` · ${formatarData(dataSinan)}` : ''}`;

  const cartoes: Cartao[] = municipioFoco
    ? [
        {
          rotulo: `Casos confirmados em ${municipioSinan?.nome ?? municipioSes?.nome ?? 'município'}`,
          valor: municipioSes?.confirmados ?? municipioSinan?.confirmados ?? null,
          fonte: municipioSes ? fonteSes : fonteSinan,
          nota:
            ses && !municipioSes
              ? 'fora da planilha municipal da SES-RJ — valor do e-SUS Sinan'
              : undefined,
        },
        {
          rotulo: 'Incidência por 100 mil hab.',
          valor:
            municipioSes?.incidencia ??
            (municipioSinan?.populacao && municipioSinan.populacao > 0
              ? (municipioSinan.confirmados / municipioSinan.populacao) * 100_000
              : null),
          fonte: municipioSes ? fonteSes : fonteSinan,
          taxa: true,
        },
        {
          rotulo: 'Notificações',
          valor: municipioSinan?.notificacoes ?? null,
          fonte: fonteSinan,
          nota: 'notificação, não caso confirmado',
        },
        {
          rotulo: 'Óbitos',
          valor: municipioSinan?.obitos ?? null,
          fonte: fonteSinan,
        },
      ]
    : [
        {
          rotulo: 'Casos confirmados no RJ',
          valor: ses?.totais.confirmados ?? estado?.confirmados ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          nota: ano === null ? 'acumulado desde 2022' : undefined,
        },
        {
          rotulo: 'Notificações',
          valor: ses?.totais.notificacoes ?? estado?.notificacoes ?? null,
          fonte: ses ? fonteSes : fonteSinan,
        },
        {
          rotulo: 'Óbitos',
          valor: ses?.totais.obitos ?? estado?.obitos ?? null,
          fonte: ses ? fonteSes : fonteSinan,
        },
        {
          rotulo: 'Municípios com casos',
          valor: (ses?.municipios ?? oficial.porMunicipio).filter((m) => m.confirmados > 0)
            .length,
          fonte: ses ? fonteSes : fonteSinan,
          nota: `de ${TOTAL_MUNICIPIOS_RJ} municípios do estado`,
        },
        {
          rotulo: 'Prováveis',
          valor: ses?.totais.provaveis ?? estado?.provaveis ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          compacto: true,
        },
        {
          rotulo: ses ? 'Em investigação' : 'Sem classificação',
          valor: ses?.totais.investigacao ?? estado?.semClassificacao ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          compacto: true,
        },
        {
          rotulo: 'Descartados',
          valor: ses?.totais.descartados ?? estado?.descartados ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          compacto: true,
        },
      ];

  const principais = cartoes.filter((c) => !c.compacto);
  const detalhes = cartoes.filter((c) => c.compacto);
  const semMunicipio = ses
    ? semMunicipioAtribuivel(ses.totais.confirmados, ses.municipios)
    : 0;

  const renderizar = (lista: Cartao[], compacta: boolean) => (
    <div className={compacta ? 'estatisticas secundaria' : 'estatisticas'}>
      {lista.map((cartao, i) => (
        <div
          className={[
            'estatistica',
            !compacta && i === 0 ? 'principal' : '',
            compacta ? 'compacta' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          key={cartao.rotulo}
        >
          <span className="rotulo">{cartao.rotulo}</span>
          <span className="valor">
            {cartao.valor == null ? '—' : (cartao.taxa ? taxa : inteiro)(cartao.valor)}
          </span>
          <span className="detalhe">{cartao.fonte}</span>
          {cartao.nota && <span className="detalhe">{cartao.nota}</span>}
        </div>
      ))}
    </div>
  );

  return (
    <>
      {renderizar(principais, false)}
      {detalhes.length > 0 && renderizar(detalhes, true)}
      {ses && !municipioFoco && (
        <p className="nota estatisticas-nota">
          Planilha municipal da SES-RJ: <strong>{ses.municipios.length} dos {TOTAL_MUNICIPIOS_RJ}</strong>{' '}
          municípios, somando {inteiro(ses.totais.confirmados - semMunicipio)} dos{' '}
          {inteiro(ses.totais.confirmados)} confirmados do estado.{' '}
          {semMunicipio > 0 ? (
            <>
              {inteiro(semMunicipio)} sem município atribuível permanece no total estadual e não é
              distribuído a nenhuma cidade.
            </>
          ) : (
            <>A soma municipal fecha com o total estadual.</>
          )}{' '}
          Município ausente da planilha não é município com zero casos.
        </p>
      )}
      {situacao?.defasada && !municipioFoco && (
        <p className="nota estatisticas-nota defasagem">
          A publicação da SES-RJ é de {formatarData(situacao.publicacao.atualizadoEm)} (
          {idadeLegivel(situacao.horas)}): é a <strong>última conferida</strong>, mantida porque a
          fonte não trouxe retrato mais novo. O Sinan segue com{' '}
          {situacao.publicacao.decisao.sinan
            ? `${inteiro(situacao.publicacao.decisao.sinan.confirmados)} confirmados no mesmo ano`
            : 'totais diferentes'}
          , exibido só nos indicadores que não têm equivalente na SES-RJ.
        </p>
      )}
    </>
  );
}

/** "2026-08-30" vira "30/08". */
const diaMes = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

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
 * Eixo de semanas: "SE 36" em cima e o ano embaixo. O rótulo antigo era "SE 36/26",
 * que se lê como fração — foi lido como "36 de 26 semanas".
 */
function EticoSemana({ x, y, payload }: { x?: number; y?: number; payload?: { value?: string } }) {
  const [rotulo, ano] = String(payload?.value ?? '').split('\n');
  return (
    <g transform={`translate(${Number(x) || 0},${Number(y) || 0})`}>
      <text x={0} y={0} dy={11} textAnchor="middle" fill="var(--tinta-2)" fontSize={11}>
        {rotulo}
      </text>
      <text x={0} y={0} dy={24} textAnchor="middle" fill="var(--tinta-2)" fontSize={10}>
        {ano}
      </text>
    </g>
  );
}

/**
 * Série semanal. No estado o painel usa a série da SES-RJ, que é a mesma do boletim
 * estadual; no recorte municipal, e nos anos sem retrato estadual guardado, usa o
 * Sinan — cada um com o nome no cabeçalho do gráfico.
 */
export function SerieTemporal({ painel, territorio }: { painel: Painel; territorio: string }) {
  const { escolherAno } = usePainelStore();
  const situacao = situacaoSesRj(painel.sesRj, painel.ano);
  const ses = situacao && !painel.municipioFoco && situacao.publicacao.serie.length > 0
    ? situacao.publicacao
    : null;
  const pontos = ses
    ? ses.serie.map((p) => ({ ...p, ano: ses.ano, inicio: undefined, fim: undefined }))
    : painel.serie;
  const serie = pontos
    .filter((p) => p.semana >= 1 && p.semana <= 53)
    .map((p) => ({
      rotulo: `SE ${p.semana}\n${p.ano}`,
      casos: p.confirmados,
      notificacoes: p.notificacoes,
      periodo:
        p.inicio && p.fim
          ? `SE ${p.semana} de ${p.ano} · ${diaMes(p.inicio)} a ${diaMes(p.fim)}`
          : `SE ${p.semana} de ${p.ano}`,
    }));
  const totalNaTela = serie.reduce((s, p) => s + p.casos, 0);
  const ultima = serie.at(-1);
  const tudoAtivo = painel.ano === null;
  const podeAlternar = !ses && painel.ano !== null;

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>Casos confirmados por semana epidemiológica</h2>
        <span className="dica">
          {territorio} · {ses ? `ano ${ses.ano}` : tudoAtivo ? 'série completa' : `ano ${painel.ano}`} ·{' '}
          {ses ? <>fonte <a href={URL_SES_RJ}>SES-RJ</a> · {formatarData(ses.atualizadoEm)}</> : 'e-SUS Sinan'}
        </span>
      </div>

      {podeAlternar && (
        <div className="serie-janela" role="group" aria-label="Janela do gráfico">
          <button type="button" onClick={() => escolherAno(painel.ano)} aria-pressed={!tudoAtivo}>
            {painel.ano}
          </button>
          <button type="button" onClick={() => escolherAno(null)} aria-pressed={tudoAtivo}>
            Série completa
          </button>
        </div>
      )}

      {!ultima ? (
        <p className="aviso">A fonte não publicou série semanal para este recorte.</p>
      ) : (
        <>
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
                  tick={{ fill: 'var(--tinta-2)', fontSize: 11 }}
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
            {ses ? (
              <>
                Semana epidemiológica de primeiros sintomas; quando a data não está registrada, a
                SES-RJ usa a semana da notificação. Esta é a série do boletim estadual, referente a{' '}
                <strong>{ses.ano}</strong>, com {inteiro(totalNaTela)} casos confirmados no período
                exibido.
              </>
            ) : (
              <>
                Série do e-SUS Sinan por semana de início dos sintomas. Semanas sem registro
                aparecem com zero porque a notificação é a fonte, não a ocorrência do caso.
              </>
            )}{' '}
            Última semana exibida: <strong>{ultima.periodo}</strong>.
            {!ses && painel.serieUltima && diasDeDefasagem(painel.serieUltima.fim) > 30 && (
              <>
                {' '}
                O último lote do Ministério da Saúde é de{' '}
                {formatarDia(painel.serieUltima.fim)}, há{' '}
                <strong>{diasDeDefasagem(painel.serieUltima.fim)} dias</strong>; o que ocorreu
                depois disso não está na base oficial.
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
