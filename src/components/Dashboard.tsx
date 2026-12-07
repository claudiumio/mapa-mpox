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
import { useIdioma } from '../idioma';
import { URL_SES_RJ } from '../ses-rj';
import { MUNICIPIO_POR_CODIGO } from '../municipios';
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

/**
 * Panorama: um número por cartão, cada um com a fonte e a data ao lado. O painel
 * prefere a publicação da SES-RJ porque é a única que fecha estado e município no
 * mesmo recorte de ano; onde ela não existe — série histórica, indicador que só o
 * Sinan publica — o cartão diz que veio do Sinan, em vez de completar com zero.
 */
export function Estatisticas({
  painel,
  incluirNoticias = false,
}: {
  painel: Painel;
  incluirNoticias?: boolean;
}) {
  const { idioma, t } = useIdioma();
  const inteiro = (valor: number) => valor.toLocaleString(idioma);
  const taxa = (valor: number) =>
    valor.toLocaleString(idioma, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const { sesRj, municipioFoco, oficial, ano, noticias } = painel;
  const situacao = situacaoSesRj(sesRj, ano);
  const ses = situacao?.publicacao ?? null;
  const estado = oficial.estado;
  const municipioSinan = oficial.porMunicipio.find((m) => m.codigo === municipioFoco);
  const municipioSes = ses?.municipios.find((m) => m.codigo === municipioFoco);
  const noticiaMunicipio = municipioFoco
    ? noticias?.confirmados?.municipios.find((m) => m.codigo === municipioFoco) ?? null
    : null;
  const deltaMunicipio = incluirNoticias && noticiaMunicipio ? noticiaMunicipio.diferenca : 0;
  // Quando a SES-RJ está ativa, `ses.totais.confirmados` já inclui casos de municípios
  // ausentes da planilha municipal (`semMunicipioAtribuivel`). Para não contar esses
  // casos duas vezes no cartão estadual, somamos apenas deltas de municípios que constam
  // na planilha da SES-RJ (onde o valor oficial municipal já é conhecido com exatidão).
  const codigosSes = ses ? new Set(ses.municipios.map((m) => m.codigo)) : null;
  const listaSinais = noticias?.confirmados?.municipios ?? [];
  const deltaEstado = incluirNoticias
    ? codigosSes
      ? listaSinais
          .filter((m) => codigosSes.has(m.codigo))
          .reduce((s, m) => s + m.diferenca, 0)
      : (noticias?.confirmados?.total ?? 0)
    : 0;
  const sinaisForaPlanilhaSes =
    incluirNoticias && codigosSes
      ? listaSinais.filter((m) => !codigosSes.has(m.codigo) && m.diferenca > 0).length
      : 0;
  const baseOficialMunicipio = municipioSes?.confirmados ?? municipioSinan?.confirmados ?? null;
  const baseOficialEstado = ses?.totais.confirmados ?? estado?.confirmados ?? null;
  const municipiosOficiaisComCasos = (ses?.municipios ?? oficial.porMunicipio).filter(
    (m) => m.confirmados > 0,
  );
  const codigosOficiaisComCasos = new Set(municipiosOficiaisComCasos.map((m) => m.codigo));
  const municipiosExtrasNoticias = incluirNoticias
    ? listaSinais.filter(
        (m) => m.diferenca > 0 && !codigosOficiaisComCasos.has(m.codigo),
      ).length
    : 0;

  const fonteSes = ses ? `SES-RJ · ${formatarData(ses.atualizadoEm, idioma)}` : '';
  const dataSinan = municipioFoco ? municipioSinan?.atualizadoEm : estado?.concluidaEm;
  const fonteSinan = `e-SUS Sinan${dataSinan ? ` · ${formatarData(dataSinan, idioma)}` : ''}`;
  const nomeMunicipio =
    (municipioFoco ? MUNICIPIO_POR_CODIGO.get(municipioFoco)?.nome : undefined) ??
    municipioSinan?.nome ??
    municipioSes?.nome;

  const cartoes: Cartao[] = municipioFoco
    ? [
        {
          rotulo: t(`Casos confirmados em ${nomeMunicipio ?? 'município'}`, `Confirmed cases in ${nomeMunicipio ?? 'the municipality'}`),
          valor: baseOficialMunicipio == null ? null : baseOficialMunicipio + deltaMunicipio,
          fonte:
            deltaMunicipio > 0
              ? `${municipioSes ? fonteSes : fonteSinan} + ${t('imprensa auditada', 'audited news')}`
              : municipioSes
                ? fonteSes
                : fonteSinan,
          nota:
            deltaMunicipio > 0 && baseOficialMunicipio != null
              ? t(
                  `Oficial: ${inteiro(baseOficialMunicipio)} + ${inteiro(deltaMunicipio)} via imprensa auditada`,
                  `Official: ${inteiro(baseOficialMunicipio)} + ${inteiro(deltaMunicipio)} from audited news`,
                )
              : ses && !municipioSes
                ? t('fora da planilha municipal da SES-RJ — valor do e-SUS Sinan', 'not in the SES-RJ municipal spreadsheet — figure from e-SUS Sinan')
                : undefined,
        },
        {
          rotulo: t('Incidência por 100 mil hab.', 'Incidence per 100,000 residents'),
          valor:
            municipioSes?.incidencia ??
            (municipioSinan?.populacao && municipioSinan.populacao > 0
              ? (municipioSinan.confirmados / municipioSinan.populacao) * 100_000
              : null),
          fonte: municipioSes ? fonteSes : fonteSinan,
          taxa: true,
        },
        {
          rotulo: t('Notificações', 'Notifications'),
          valor: municipioSinan?.notificacoes ?? null,
          fonte: fonteSinan,
          nota: t('notificação, não caso confirmado', 'notifications, not confirmed cases'),
        },
        {
          rotulo: t('Óbitos', 'Deaths'),
          valor: municipioSinan?.obitos ?? null,
          fonte: fonteSinan,
        },
      ]
    : [
        {
          rotulo: t('Casos confirmados no RJ', 'Confirmed cases in RJ'),
          valor: baseOficialEstado == null ? null : baseOficialEstado + deltaEstado,
          fonte:
            deltaEstado > 0
              ? `${ses ? fonteSes : fonteSinan} + ${t('imprensa auditada', 'audited news')}`
              : ses
                ? fonteSes
                : fonteSinan,
          nota:
            deltaEstado > 0 && baseOficialEstado != null
              ? t(
                  `Oficial: ${inteiro(baseOficialEstado)} + ${inteiro(deltaEstado)} via imprensa auditada${sinaisForaPlanilhaSes > 0 ? ` (${sinaisForaPlanilhaSes} fora da planilha SES mantidos só no mapa/município)` : ''}`,
                  `Official: ${inteiro(baseOficialEstado)} + ${inteiro(deltaEstado)} from audited news${sinaisForaPlanilhaSes > 0 ? ` (${sinaisForaPlanilhaSes} outside the SES spreadsheet shown at municipal level only)` : ''}`,
                )
              : sinaisForaPlanilhaSes > 0
                ? t(
                    `+${sinaisForaPlanilhaSes} município(s) com sinal fora da planilha SES (não somados ao estadual para evitar dupla contagem)`,
                    `+${sinaisForaPlanilhaSes} municipality signal(s) outside the SES spreadsheet (excluded from state total to avoid double counting)`,
                  )
                : ano === null
                  ? t('acumulado desde 2022', 'cumulative since 2022')
                  : undefined,
        },
        {
          rotulo: t('Notificações', 'Notifications'),
          valor: ses?.totais.notificacoes ?? estado?.notificacoes ?? null,
          fonte: ses ? fonteSes : fonteSinan,
        },
        {
          rotulo: t('Óbitos', 'Deaths'),
          valor: ses?.totais.obitos ?? estado?.obitos ?? null,
          fonte: ses ? fonteSes : fonteSinan,
        },
        {
          rotulo: t('Municípios com casos', 'Municipalities with cases'),
          valor: municipiosOficiaisComCasos.length + municipiosExtrasNoticias,
          fonte:
            municipiosExtrasNoticias > 0
              ? `${ses ? fonteSes : fonteSinan} + ${t('imprensa auditada', 'audited news')}`
              : ses
                ? fonteSes
                : fonteSinan,
          nota:
            municipiosExtrasNoticias > 0
              ? t(
                  `${inteiro(municipiosOficiaisComCasos.length)} oficiais + ${inteiro(municipiosExtrasNoticias)} via imprensa auditada`,
                  `${inteiro(municipiosOficiaisComCasos.length)} official + ${inteiro(municipiosExtrasNoticias)} from audited news`,
                )
              : t(`de ${TOTAL_MUNICIPIOS_RJ} municípios do estado`, `of ${TOTAL_MUNICIPIOS_RJ} municipalities in the state`),
        },
        {
          rotulo: t('Prováveis', 'Probable cases'),
          valor: ses?.totais.provaveis ?? estado?.provaveis ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          compacto: true,
        },
        {
          rotulo: ses ? t('Em investigação', 'Under investigation') : t('Sem classificação', 'Unclassified'),
          valor: ses?.totais.investigacao ?? estado?.semClassificacao ?? null,
          fonte: ses ? fonteSes : fonteSinan,
          compacto: true,
        },
        {
          rotulo: t('Descartados', 'Ruled out'),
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
          {t('Planilha municipal da SES-RJ:', 'SES-RJ municipal spreadsheet:')}{' '}
          <strong>{ses.municipios.length} {t('dos', 'of')} {TOTAL_MUNICIPIOS_RJ}</strong>{' '}
          {t(
            `municípios, somando ${inteiro(ses.totais.confirmados - semMunicipio)} dos ${inteiro(ses.totais.confirmados)} confirmados do estado.`,
            `municipalities, accounting for ${inteiro(ses.totais.confirmados - semMunicipio)} of the state's ${inteiro(ses.totais.confirmados)} confirmed cases.`,
          )}{' '}
          {semMunicipio > 0 ? (
            t(
              `${inteiro(semMunicipio)} sem município atribuível permanece no total estadual e não é distribuído a nenhuma cidade.`,
              `The state total includes ${inteiro(semMunicipio)} cases that cannot be assigned to a municipality.`,
            )
          ) : (
            t('A soma municipal fecha com o total estadual.', 'The municipality counts add up to the state total.')
          )}{' '}
          {t('Município ausente da planilha não é município com zero casos.', 'A municipality missing from the spreadsheet does not necessarily have zero cases.')}
        </p>
      )}
      {situacao?.defasada && !municipioFoco && (
        <p className="nota estatisticas-nota defasagem">
          {t('A publicação da SES-RJ é de', 'The SES-RJ publication is dated')}{' '}
          {formatarData(situacao.publicacao.atualizadoEm, idioma)} ({idadeLegivel(situacao.horas, idioma)}):{' '}
          {t('é a', 'it is the')} <strong>{t('última conferida', 'latest verified publication')}</strong>
          {t(', mantida porque a fonte não trouxe retrato mais novo. O Sinan segue com', ', retained because the source has not published a more recent snapshot. Sinan still reports')}{' '}
          {situacao.publicacao.decisao.sinan
            ? t(`${inteiro(situacao.publicacao.decisao.sinan.confirmados)} confirmados no mesmo ano`, `${inteiro(situacao.publicacao.decisao.sinan.confirmados)} confirmed cases for the same year`)
            : t('totais diferentes', 'different totals')}
          {t(', exibido só nos indicadores que não têm equivalente na SES-RJ.', ', shown only for indicators with no SES-RJ equivalent.')}
        </p>
      )}
    </>
  );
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
      <text x={0} y={0} dy={11} textAnchor="middle" fill="var(--tinta-2)" fontSize={12}>
        {rotulo}
      </text>
      <text x={0} y={0} dy={24} textAnchor="middle" fill="var(--tinta-2)" fontSize={12}>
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
  const { idioma, t } = useIdioma();
  const { escolherAno } = usePainelStore();
  const dataCurta = new Intl.DateTimeFormat(idioma === 'en' ? 'en-GB' : idioma, {
    day: '2-digit', month: idioma === 'en' ? 'short' : '2-digit', timeZone: 'UTC',
  });
  const diaMes = (iso: string) => dataCurta.format(new Date(`${iso}T00:00:00Z`));
  const prefixoSemana = t('SE', 'EW');
  const situacao = situacaoSesRj(painel.sesRj, painel.ano);
  const ses = situacao && !painel.municipioFoco && situacao.publicacao.serie.length > 0
    ? situacao.publicacao
    : null;
  const pontos = ses
    ? ses.serie.map((p) => ({ ...p, ano: ses.ano, inicio: undefined, fim: undefined }))
    : painel.serie;
  const serie = pontos
    .filter((p) => p.semana >= 1 && p.semana <= 53)
    .map((p) => {
      const semana = t(`SE ${p.semana} de ${p.ano}`, `EW ${p.semana} of ${p.ano}`);
      return {
        rotulo: `${prefixoSemana} ${p.semana}\n${p.ano}`,
        casos: p.confirmados,
        notificacoes: p.notificacoes,
        periodo: p.inicio && p.fim
          ? `${semana} · ${diaMes(p.inicio)} ${t('a', 'to')} ${diaMes(p.fim)}`
          : semana,
      };
    });
  const totalNaTela = serie.reduce((s, p) => s + p.casos, 0);
  const ultima = serie.at(-1);
  const tudoAtivo = painel.ano === null;
  const podeAlternar = !ses && painel.ano !== null;
  const ano = ses?.ano ?? painel.ano;
  const serieCompleta = t('Série completa', 'Full series');
  const defasagem = painel.serieUltima ? diasDeDefasagem(painel.serieUltima.fim) : 0;

  return (
    <section className="card">
      <div className="card-cabecalho">
        <h2>{t('Casos confirmados por semana epidemiológica', 'Confirmed cases by epidemiological week')}</h2>
        <span className="dica">
          {territorio} · {ano === null ? t('série completa', 'full series') : t(`ano ${ano}`, `year ${ano}`)} ·{' '}
          {ses ? <>{t('fonte', 'source')} <a href={URL_SES_RJ}>SES-RJ</a> · {formatarData(ses.atualizadoEm, idioma)}</> : 'e-SUS Sinan'}
        </span>
      </div>

      {podeAlternar && (
        <div className="serie-janela" role="group" aria-label={t('Janela do gráfico', 'Chart time range')}>
          <button type="button" onClick={() => escolherAno(painel.ano)} aria-pressed={!tudoAtivo}>
            {painel.ano}
          </button>
          <button type="button" onClick={() => escolherAno(null)} aria-pressed={tudoAtivo}>
            {serieCompleta}
          </button>
        </div>
      )}

      {!ultima ? (
        <p className="aviso">{t('A fonte não publicou série semanal para este recorte.', 'The source did not publish weekly data for this selection.')}</p>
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
                  tick={{ fill: 'var(--tinta-2)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  tickFormatter={(valor: number) => valor.toLocaleString(idioma)}
                />
                <Tooltip
                  contentStyle={ESTILO_TOOLTIP}
                  cursor={{ stroke: '#c9ced4' }}
                  formatter={(valor) => typeof valor === 'number' ? valor.toLocaleString(idioma) : valor ?? ''}
                  labelFormatter={(_, carga) => {
                    const ponto = carga?.[0]?.payload as { periodo?: string } | undefined;
                    return ponto?.periodo ?? '';
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="casos"
                  name={t('Confirmados', 'Confirmed cases')}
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
                {t(
                  'Semana epidemiológica de primeiros sintomas; quando a data não está registrada, a SES-RJ usa a semana da notificação. Esta é a série do boletim estadual, referente a',
                  'Cases are grouped by epidemiological week of symptom onset. When that date is missing, SES-RJ uses the reporting week. This series comes from the state bulletin for',
                )}{' '}
                <strong>{ses.ano}</strong>
                {t(`, com ${totalNaTela.toLocaleString(idioma)} casos confirmados no período exibido.`, `, with ${totalNaTela.toLocaleString(idioma)} confirmed cases in the period shown.`)}
              </>
            ) : (
              t(
                'Série do e-SUS Sinan por semana de início dos sintomas. Semanas sem registro aparecem com zero porque a notificação é a fonte, não a ocorrência do caso.',
                'The e-SUS Sinan series groups cases by week of symptom onset. Weeks with no records show zero because the source tracks notifications rather than every case that occurred.',
              )
            )}{' '}
            {t('Última semana exibida:', 'Last week shown:')} <strong>{ultima.periodo}</strong>.
            {!ses && painel.serieUltima && defasagem > 30 && (
              <>
                {' '}
                {t('O último lote do Ministério da Saúde é de', 'The latest Ministry of Health data release is dated')}{' '}
                {formatarData(painel.serieUltima.fim, idioma)}
                {t(', há ', ', ')}
                <strong>{t(`${defasagem} dias`, `${defasagem} days ago`)}</strong>
                {t('; o que ocorreu depois disso não está na base oficial.', '; events after that date are not in the official database.')}
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
