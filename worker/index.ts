import { consultarOficial, sincronizarVarias } from './sinan';
import { intervaloDaSemana } from './semana';
import { julgar, listarDecisoes, registrarDecisao } from './decisoes';
import { comSeguranca, erroInterno, limiteExcedido, tokenConfere } from './seguranca';
import { MUNICIPIOS } from './municipios';
import {
  ehDoRio,
  ehSobreMpox,
  extrairPorHeuristica,
  interpretarFeed,
  listarFontes,
  montarOcorrencia,
  MODELO_EXTRACAO,
  refinarComIA,
} from './coletor';
import type { Fonte, ItemFeed } from './coletor';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AI?: Ai;
  MODELO_EXTRACAO?: string;
  MODELO_DECISAO?: string;
  COLLECT_TOKEN?: string;
  /** Chave do catálogo externo, usada pelo juiz e pela extração por HTTP. */
  JUIZ_API_KEY?: string;
  EXTRACAO_URL?: string;
}

const LIMITE_OCORRENCIAS = 400;

/**
 * Última semana com registro na base oficial, com as datas do período. A série vem
 * ordenada por ano e semana, então o último ponto é o mais recente.
 */
function ultimaDaSerie(
  serie: { ano: number; semana: number; confirmados: number; notificacoes: number }[] | undefined,
) {
  const ultimo = serie && serie.length > 0 ? serie.at(-1) : undefined;
  if (!ultimo) return null;
  const { inicio, fim } = intervaloDaSemana(ultimo.ano, ultimo.semana);
  return {
    ano: ultimo.ano,
    semana: ultimo.semana,
    inicio,
    fim,
    confirmados: ultimo.confirmados ?? 0,
    notificacoes: ultimo.notificacoes ?? 0,
  };
}

/**
 * Códigos válidos para o recorte por município. Sem esta lista, qualquer sequência
 * de sete dígitos criaria uma entrada nova de cache e derrubaria o cache de borda.
 */
const CODIGOS_VALIDOS = new Set(MUNICIPIOS.map((m) => m.c));

/** Janela do cache de borda da API. A fonte oficial muda de hora em hora. */
const SEGUNDOS_CACHE_API = 300;

const TIMEOUT_FONTE_MS = 12000;
/** Fontes lidas por rodada. Cada fetch conta como subrequest e o Workers limita por invocação. */
const FONTES_POR_RODADA = 10;
/** Consultas a agregadores por rodada: eles limitam IPs do Cloudflare quando vêm em rajada. */
const AGREGADAS_POR_RODADA = 5;
/** Chamadas de IA por rodada, para não consumir a cota de subrequests. */
const MAX_CHAMADAS_IA = 3;

/**
 * Escolhe as fontes desta rodada. As três primeiras (visão estadual e nacional) rodam sempre;
 * as demais alternam entre execuções, então todas são varridas ao longo do dia sem estourar o
 * limite de subrequests de uma única invocação.
 */
function fontesDaRodada(): Fonte[] {
  const todas = listarFontes();
  // Feeds diretos sempre rodam: não passam pelo agregador e respondem de forma estável.
  const diretas = todas.filter((f) => f.tipo === 'rss');
  const agregadas = todas.filter((f) => f.tipo !== 'rss');
  const fixas = diretas;
  const rotativas = agregadas.slice(1); // a primeira consulta estadual roda sempre
  const janela = Math.min(AGREGADAS_POR_RODADA - 1, FONTES_POR_RODADA - fixas.length);
  const lotes = Math.max(1, Math.ceil(rotativas.length / Math.max(1, janela)));
  const rodada = Math.floor(Date.now() / (3 * 3600_000)) % lotes;
  return [
    ...fixas,
    agregadas[0],
    ...rotativas.slice(rodada * janela, (rodada + 1) * janela),
  ].filter(Boolean);
}

interface ResumoFonte {
  id: string;
  nome: string;
  tipo: string;
  status: 'ok' | 'erro';
  itens: number;
  erro?: string;
}

/** Baixa um feed e devolve os itens já interpretados. Falhas de rede viram erro da fonte, não da coleta. */
async function baixarFeed(url: string): Promise<Response> {
  return fetch(url, {
    headers: {
      'User-Agent': 'PainelMpoxRJ/1.0 (+monitoramento epidemiologico)',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(TIMEOUT_FONTE_MS),
  });
}

async function lerFonte(fonte: Fonte): Promise<{ itens: ItemFeed[]; erro?: string }> {
  try {
    let resposta = await baixarFeed(fonte.url);
    // O agregador responde 429/503 quando as consultas saem em sequência rápida, e às vezes
    // por vários minutos seguidos. Insistir com espera crescente cobre a rajada passageira.
    for (let tentativa = 0; tentativa < 2 && (resposta.status === 429 || resposta.status === 503); tentativa++) {
      await new Promise((r) => setTimeout(r, 3000 * (tentativa + 1)));
      resposta = await baixarFeed(fonte.url);
    }
    if (!resposta.ok) return { itens: [], erro: `HTTP ${resposta.status}` };
    const xml = await resposta.text();
    return { itens: interpretarFeed(xml, fonte.nome) };
  } catch (e) {
    return { itens: [], erro: e instanceof Error ? e.message : 'falha desconhecida' };
  }
}

interface ResultadoColeta {
  execucaoId: number;
  fontes: ResumoFonte[];
  itensLidos: number;
  itensRelevantes: number;
  itensNovos: number;
  /** Quantos números passaram pelo juiz e como cada um foi classificado. */
  decisoes: { confirmadas: number; revisar: number; rejeitadas: number };
}

/** Maior total de casos já registrado por município, para o juiz comparar o novo número. */
async function maximosPorMunicipio(env: Env): Promise<Map<string, number>> {
  const { results } = await env.DB.prepare(
    `SELECT municipio_codigo AS codigo, MAX(casos) AS maximo
     FROM ocorrencias WHERE municipio_codigo IS NOT NULL GROUP BY municipio_codigo`,
  ).all<{ codigo: string; maximo: number }>();
  return new Map((results ?? []).map((r) => [r.codigo, r.maximo ?? 0]));
}

/**
 * Uma rodada do coletor: lê todas as fontes, filtra o que é sobre mpox, extrai município/casos
 * e grava o que ainda não existe. Idempotente — rodar de novo não duplica matérias.
 */
export async function executarColeta(env: Env): Promise<ResultadoColeta> {
  const iniciadaEm = new Date().toISOString();
  const abertura = await env.DB.prepare(
    `INSERT INTO execucoes (iniciada_em, status) VALUES (?, 'em_andamento') RETURNING id`,
  )
    .bind(iniciadaEm)
    .first<{ id: number }>();
  const execucaoId = abertura?.id ?? 0;

  const fontes = fontesDaRodada();
  const resumos: ResumoFonte[] = [];
  const maximos = await maximosPorMunicipio(env);
  const balanco = { confirmadas: 0, revisar: 0, rejeitadas: 0 };
  let itensLidos = 0;
  let itensRelevantes = 0;
  let itensNovos = 0;
  let chamadasIa = 0;

  try {
    for (const [indice, fonte] of fontes.entries()) {
      if (indice > 0) await new Promise((r) => setTimeout(r, 600));
      const { itens, erro } = await lerFonte(fonte);
      itensLidos += itens.length;

      const relevantes = itens.filter((i) => {
        const texto = `${i.titulo} ${i.descricao}`;
        return ehSobreMpox(texto) && ehDoRio(i.titulo);
      });
      itensRelevantes += relevantes.length;

      for (const item of relevantes) {
        const base = extrairPorHeuristica(item);
        const podeUsarIa = chamadasIa < MAX_CHAMADAS_IA;
        if (podeUsarIa) chamadasIa++;
        const extracao = podeUsarIa
          ? await refinarComIA(item, base, env.AI, env.MODELO_EXTRACAO ?? MODELO_EXTRACAO, {
              chave: env.JUIZ_API_KEY,
              url: env.EXTRACAO_URL,
            })
          : base;
        const ocorrencia = montarOcorrencia(item, extracao, new Date().toISOString());

        const resultado = await env.DB.prepare(
          `INSERT INTO ocorrencias
             (id, titulo_chave, municipio_codigo, municipio_nome, escopo, tipo, natureza, casos, titulo, fonte, url, trecho, publicado_em, coletado_em, metodo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
          .bind(
            ocorrencia.id,
            ocorrencia.tituloChave,
            ocorrencia.municipioCodigo,
            ocorrencia.municipioNome,
            ocorrencia.escopo,
            ocorrencia.tipo,
            ocorrencia.natureza,
            ocorrencia.casos,
            ocorrencia.titulo,
            ocorrencia.fonte,
            ocorrencia.url,
            ocorrencia.trecho,
            ocorrencia.publicadoEm,
            ocorrencia.coletadoEm,
            ocorrencia.metodo,
          )
          .run();

        if (resultado.meta.changes > 0) {
          itensNovos++;
          const { decisao } = await julgar(
            {
              ocorrenciaId: ocorrencia.id,
              municipioCodigo: ocorrencia.municipioCodigo,
              municipioNome: ocorrencia.municipioNome,
              escopo: ocorrencia.escopo,
              casos: ocorrencia.casos,
              titulo: ocorrencia.titulo,
              trecho: ocorrencia.trecho ?? '',
              publicadoEm: ocorrencia.publicadoEm,
            },
            ocorrencia.municipioCodigo ? (maximos.get(ocorrencia.municipioCodigo) ?? 0) : 0,
            env,
          );
          await registrarDecisao(env, decisao);
          if (decisao.veredito === 'confirmada') balanco.confirmadas++;
          else if (decisao.veredito === 'revisar') balanco.revisar++;
          else balanco.rejeitadas++;
        }
      }

      resumos.push({
        id: fonte.id,
        nome: fonte.nome,
        tipo: fonte.tipo,
        status: erro ? 'erro' : 'ok',
        itens: itens.length,
        erro,
      });
    }

    const comErro = resumos.filter((r) => r.status === 'erro').length;

    // O estado da própria coleta também vira decisão: sem isso o painel exibe um
    // número antigo sem dizer que a fonte parou de responder.
    if (comErro > 0) {
      await registrarDecisao(env, {
        escopo: 'coleta',
        referencia: String(execucaoId),
        veredito: comErro === resumos.length ? 'rejeitada' : 'revisar',
        confianca: comErro === resumos.length ? 0.9 : 0.6,
        motivo: `${comErro} de ${resumos.length} fontes falharam nesta rodada`,
        modelo: 'regras',
        dados: { fontesComErro: resumos.filter((r) => r.erro).map((r) => `${r.id}: ${r.erro}`) },
      });
    }

    await env.DB.prepare(
      `UPDATE execucoes SET finalizada_em = ?, status = ?, fontes_ok = ?, fontes_erro = ?,
         itens_lidos = ?, itens_relevantes = ?, itens_novos = ?, erro = ?
       WHERE id = ?`,
    )
      .bind(
        new Date().toISOString(),
        comErro === resumos.length && resumos.length > 0 ? 'erro' : 'concluida',
        resumos.length - comErro,
        comErro,
        itensLidos,
        itensRelevantes,
        itensNovos,
        comErro > 0 ? resumos.filter((r) => r.erro).map((r) => `${r.id}: ${r.erro}`).join('; ') : null,
        execucaoId,
      )
      .run();

    return { execucaoId, fontes: resumos, itensLidos, itensRelevantes, itensNovos, decisoes: balanco };
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : 'erro desconhecido';
    await env.DB.prepare(`UPDATE execucoes SET finalizada_em = ?, status = 'erro', erro = ? WHERE id = ?`)
      .bind(new Date().toISOString(), mensagem, execucaoId)
      .run();
    throw e;
  }
}

const json = (dados: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(dados), {
    ...init,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...init.headers },
  });

/** 405 com o método aceito, em vez de cair no 404 genérico. */
function metodoNaoPermitido(permitido: string): Response {
  return json(
    { erro: `Método não permitido. Use ${permitido}.` },
    { status: 405, headers: { Allow: permitido } },
  );
}

/** Falha fechada: sem segredo configurado, a rota administrativa não abre. */
function semTokenConfigurado(recurso: string): Response {
  return json(
    { erro: `Recurso desabilitado: defina o segredo COLLECT_TOKEN para habilitar ${recurso}.` },
    { status: 403 },
  );
}

interface LinhaNoticia {
  codigo: string;
  nome: string;
  oficial: number;
  noticiado: number;
  diferenca: number;
  fonte: string | null;
  publicadoEm: string | null;
}

interface BlocoNoticias {
  total: number;
  municipiosComDado: number;
  atualizadoEm: string | null;
  municipios: LinhaNoticia[];
}

/**
 * Consolida a camada de notícias em DOIS números, não em um só.
 *
 * O painel mostra "casos confirmados" e "casos suspeitos". A base oficial (e-SUS
 * Sinan) alimenta o confirmado. O noticiário alimenta os dois, cada matéria no lado
 * que ela mesma afirma: se o texto diz "casos confirmados", o número entra no
 * confirmado; se diz "suspeitos" ou "em investigação", entra no suspeito. Matéria
 * sem palavra que defina o lado fica de fora e aparece na auditoria como indefinida.
 *
 * Quatro regras, herdadas da auditoria de números, para isso poder ser publicado:
 *
 * 1. Só entra número com veredito "confirmada" e confiança >= 0,70 do juiz.
 * 2. Por município, vale o MAIOR valor, nunca a soma: boletim repete o acumulado, e
 *    somar multiplicaria os mesmos casos.
 * 3. Confirmado nunca desce: o valor publicado é o maior entre o oficial e o noticiado
 *    daquele município. Notícia mais antiga não pode reduzir o que já está publicado.
 * 4. Teto de desvio: quando o noticiado passa de três vezes o oficial e o oficial já é
 *    de pelo menos 50 casos, mantém o oficial. É o caso clássico de matéria que dá um
 *    total do estado como se fosse do município.
 *
 * Suspeito e confirmado são conjuntos distintos (um caso suspeito ainda não foi
 * confirmado), então eles aparecem separados — nunca somados um no outro.
 */
async function consolidarNoticias(
  env: Env,
  oficial: { porMunicipio: { codigo: string; nome: string; confirmados: number }[] },
  ano: number | null,
): Promise<{ confirmados: BlocoNoticias; suspeitos: BlocoNoticias }> {
  const { results } = await env.DB.prepare(
    `SELECT o.municipio_codigo AS codigo, MAX(o.municipio_nome) AS nome, o.natureza AS natureza,
            MAX(o.casos) AS casos,
            MAX(COALESCE(o.publicado_em, o.coletado_em)) AS publicadoEm, MAX(o.fonte) AS fonte
     FROM ocorrencias o
     JOIN decisoes d ON d.referencia = o.id AND d.escopo = 'ocorrencia'
     WHERE o.municipio_codigo IS NOT NULL AND o.casos > 0
       AND d.veredito = 'confirmada' AND d.confianca >= 0.7
       AND o.natureza <> 'indefinido'
       AND (? IS NULL OR substr(COALESCE(o.publicado_em, o.coletado_em), 1, 4) = ?)
     GROUP BY o.municipio_codigo, o.natureza`,
  )
    .bind(ano ? String(ano) : null, ano ? String(ano) : null)
    .all<{
      codigo: string;
      nome: string;
      natureza: 'confirmado' | 'suspeito';
      casos: number;
      publicadoEm: string;
      fonte: string;
    }>();

  const oficialPor = new Map(oficial.porMunicipio.map((m) => [m.codigo, m]));

  // Acumulado de todos os anos por município. Serve de teto quando o painel está
  // recortado por ano: o total de 2026 não pode ser maior que o acumulado desde 2022,
  // que o contém. Sem isso, uma matéria que cita o acumulado ("estado soma 382 casos")
  // seria comparada com o oficial só de 2026 e entraria como se fosse caso novo.
  const { results: acumulados } = await env.DB.prepare(
    `SELECT municipio_codigo AS codigo, confirmados FROM sinan_municipios`,
  ).all<{ codigo: string; confirmados: number }>();
  const acumuladoPor = new Map((acumulados ?? []).map((m) => [m.codigo, m.confirmados ?? 0]));

  const confirmados: LinhaNoticia[] = [];
  const suspeitos: LinhaNoticia[] = [];

  for (const r of results ?? []) {
    const mun = oficialPor.get(r.codigo);
    if (!mun) continue;

    const noticiado = r.casos ?? 0;
    const base: LinhaNoticia = {
      codigo: r.codigo,
      nome: mun.nome ?? r.nome,
      oficial: mun.confirmados,
      noticiado,
      diferenca: noticiado - mun.confirmados,
      fonte: r.fonte ?? null,
      publicadoEm: r.publicadoEm ?? null,
    };

    if (r.natureza === 'confirmado') {
      if (noticiado <= mun.confirmados) continue;
      const desvioGrande = mun.confirmados >= 50 && noticiado > mun.confirmados * 3;
      if (desvioGrande) {
        console.error(
          `[noticias] desvio descartado em ${mun.nome}: oficial ${mun.confirmados}, noticiado ${noticiado}`,
        );
        continue;
      }

      // Teto do acumulado: número de um ano não pode passar do total desde 2022.
      // Quando passa, a matéria quase certamente está citando o acumulado.
      const acumulado = acumuladoPor.get(r.codigo) ?? 0;
      if (ano !== null && noticiado > acumulado) {
        console.error(
          `[noticias] ${mun.nome}: noticiado ${noticiado} passa do acumulado ${acumulado}; descartado`,
        );
        continue;
      }

      confirmados.push(base);
    } else {
      // Suspeito não tem par oficial no mesmo recorte, então não há de onde subtrair;
      // o valor entra como noticiado, e a diferença fica igual ao próprio número.
      suspeitos.push({ ...base, diferenca: noticiado });
    }
  }

  const montar = (linhas: LinhaNoticia[]): BlocoNoticias => {
    linhas.sort((a, b) => b.diferenca - a.diferenca);
    return {
      total: linhas.reduce((s, l) => s + l.diferenca, 0),
      municipiosComDado: linhas.length,
      atualizadoEm: linhas.reduce<string | null>(
        (maior, l) => (l.publicadoEm && (!maior || l.publicadoEm > maior) ? l.publicadoEm : maior),
        null,
      ),
      municipios: linhas.slice(0, 12),
    };
  };

  return { confirmados: montar(confirmados), suspeitos: montar(suspeitos) };
}

async function painel(env: Env, municipioFoco: string | null, ano: number | null = null) {
  // O filtro opcional vai como parâmetro repetido, nunca concatenado na consulta.
  const [ocorrencias, porMunicipio, porDia, porTipo, execucoes, totais, serie, lista] = await Promise.all([
    env.DB.prepare(
      `SELECT id, municipio_codigo, municipio_nome, escopo, tipo, casos, titulo, fonte, url, trecho,
              publicado_em, coletado_em, metodo
       FROM ocorrencias
       WHERE (? IS NULL OR municipio_codigo = ?)
       ORDER BY COALESCE(publicado_em, coletado_em) DESC
       LIMIT ?`,
    )
      .bind(municipioFoco, municipioFoco, LIMITE_OCORRENCIAS)
      .all(),

    // Casos por município usam o MAIOR valor noticiado, não a soma: boletins subsequentes
    // repetem o acumulado, então somar multiplicaria os mesmos casos.
    env.DB.prepare(
      `SELECT municipio_codigo AS codigo, MAX(municipio_nome) AS nome, MAX(casos) AS casos,
              COUNT(*) AS registros, MAX(COALESCE(publicado_em, coletado_em)) AS ultima
       FROM ocorrencias
       WHERE municipio_codigo IS NOT NULL AND (? IS NULL OR municipio_codigo = ?)
       GROUP BY municipio_codigo`,
    )
      .bind(municipioFoco, municipioFoco)
      .all(),

    env.DB.prepare(
      `SELECT dia, SUM(max_casos) AS casos FROM (
         SELECT substr(COALESCE(publicado_em, coletado_em), 1, 10) AS dia,
                municipio_codigo,
                MAX(casos) AS max_casos
         FROM ocorrencias
         WHERE municipio_codigo IS NOT NULL AND (? IS NULL OR municipio_codigo = ?)
         GROUP BY dia, municipio_codigo
       )
       GROUP BY dia
       ORDER BY dia`,
    )
      .bind(municipioFoco, municipioFoco)
      .all(),

    env.DB.prepare(
      `SELECT tipo, COUNT(*) AS total FROM ocorrencias
       WHERE (? IS NULL OR municipio_codigo = ?) GROUP BY tipo`,
    )
      .bind(municipioFoco, municipioFoco)
      .all(),

    env.DB.prepare(
      `SELECT id, iniciada_em, finalizada_em, status, fontes_ok, fontes_erro, itens_lidos,
              itens_relevantes, itens_novos, erro
       FROM execucoes ORDER BY iniciada_em DESC LIMIT 1`,
    ).all(),

    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM ocorrencias) AS registros,
         (SELECT COUNT(DISTINCT municipio_codigo) FROM ocorrencias WHERE municipio_codigo IS NOT NULL) AS municipios,
         (SELECT COUNT(*) FROM ocorrencias WHERE escopo = 'estadual') AS estaduais,
         (SELECT MAX(COALESCE(publicado_em, coletado_em)) FROM ocorrencias) AS ultima`,
    ).first(),

    // Série por semana epidemiológica vinda do Sinan: a base do diagrama de controle.
    env.DB.prepare(
      `SELECT ano, semana, SUM(confirmados) AS confirmados, SUM(notificacoes) AS notificacoes
       FROM sinan_serie
       WHERE (? IS NULL OR municipio_codigo = ?)
         AND (? IS NULL OR ano = ?)
       GROUP BY ano, semana
       ORDER BY ano, semana`,
    )
      .bind(municipioFoco, municipioFoco, ano, ano)
      .all(),

    // Lista completa para o seletor do topo. Fica fora do filtro de propósito:
    // alternar entre municípios é a operação mais comum do painel.
    env.DB.prepare(
      `SELECT municipio_codigo AS codigo, municipio_nome AS nome, confirmados, populacao
       FROM sinan_municipios
       ORDER BY confirmados DESC, municipio_nome ASC`,
    ).all(),
  ]);

  const municipios = porMunicipio.results as { codigo: string; nome: string; casos: number; registros: number; ultima: string }[];
  const totalCasos = municipios.reduce((s, m) => s + (m.casos ?? 0), 0);

  const oficial = await consultarOficial(env, ano);

  // Anos que têm agregado publicado, do mais recente para o mais antigo.
  const { results: linhasAno } = await env.DB.prepare(
    `SELECT ano FROM sinan_estado_ano ORDER BY ano DESC`,
  ).all<{ ano: number }>();

  const serieUltima = ultimaDaSerie(
    serie.results as { ano: number; semana: number; confirmados: number; notificacoes: number }[] | undefined,
  );
  // Camada de notícias consolidada: confirmado (preenche o que a base oficial ainda não
  // tem) e suspeito (casos que a imprensa relata e o Sinan não classifica). Mantidos
  // separados porque são conjuntos distintos, e nunca somados um no outro.
  const noticias = await consolidarNoticias(env, oficial, ano);

  return {
    geradoEm: new Date().toISOString(),
    municipioFoco,
    ano,
    anos: (linhasAno ?? []).map((l) => l.ano),
    listaMunicipios: lista.results ?? [],
    totalCasos,
    // Cada ponto leva as datas do período. É o que permite a interface mostrar
    // "SE 36 de 2026, de 30/08 a 05/09" em vez de só "SE 36/26", que se lê como
    // fração e faz o leitor achar que o ano tem 26 semanas.
    serie: (serie.results as { ano: number; semana: number; confirmados: number; notificacoes: number }[]).map(
      (p) => ({ ...p, ...intervaloDaSemana(p.ano, p.semana) }),
    ),
    serieUltima,
    noticias,
    oficial,
    registros: (totais?.registros as number) ?? 0,
    municipiosAfetados: (totais?.municipios as number) ?? 0,
    estaduais: (totais?.estaduais as number) ?? 0,
    ultimaPublicacao: (totais?.ultima as string) ?? null,
    ocorrencias: ocorrencias.results,
    porMunicipio: municipios,
    porDia: porDia.results,
    porTipo: porTipo.results,
    ultimaExecucao: execucoes.results[0] ?? null,
    fontes: [
      { id: 'sinan-dados-abertos', nome: 'Ministério da Saúde — e-SUS Sinan (API oficial)', tipo: 'sinan' },
      ...listarFontes().map((f) => ({ id: f.id, nome: f.nome, tipo: f.tipo })),
    ],
    fontesPorRodada: fontesDaRodada().map((f) => f.id),
  };
}

/**
 * Cabeçalhos do JSON que vai ao navegador: `no-store`.
 *
 * A borda da Cloudflare reescreve um `max-age` menor que o "Browser Cache TTL" da
 * zona (4 h por padrão) para esse valor. Foi assim que o painel serviu 7.663
 * notificações duas horas depois de o banco já ter 7.898. `no-store` não é reescrito,
 * e quem economiza banco é a Cache API no servidor, não o cache do navegador.
 */
const CABECALHOS_JSON_FRESCO = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

/**
 * Lê o parâmetro `ano` da URL. Devolve o ano pedido, `null` para o acumulado
 * histórico (`?ano=tudo`) ou o ano corrente quando o valor é ausente ou inválido.
 */
function interpretarAno(bruto: string | null): number | null {
  if (bruto === 'tudo') return null;
  const anoAtual = new Date().getUTCFullYear();
  const numero = Number(bruto);
  const plausivel = Number.isInteger(numero) && numero >= 2000 && numero <= anoAtual + 1;
  return plausivel ? numero : anoAtual;
}

/**
 * Rota do painel, com o fallback que mantém o site no ar.
 *
 * Aqui três coisas dependem do banco: o cache de borda é lido antes, mas o limite de
 * taxa grava em D1 e a consulta em si também. Por isso o try envolve a rota inteira,
 * e não só a consulta. Se qualquer etapa estourar, o painel serve a última publicação
 * íntegra guardada no cache de longa duração, com o cabeçalho X-Dados dizendo isso.
 */
async function rotaPainel(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  url: URL,
): Promise<Response> {
  if (request.method !== 'GET') return metodoNaoPermitido('GET');

  // Recorte normalizado: código fora da lista vira estado inteiro, para não
  // existir uma entrada de cache por sequência inventada de dígitos.
  const bruto = url.searchParams.get('municipio');
  const foco = bruto && CODIGOS_VALIDOS.has(bruto) ? bruto : null;

  // Ano também é normalizado, para não existir uma entrada de cache por ano inventado.
  // O padrão é o ano corrente: o painel existe para mostrar a situação de agora, e
  // abrir no acumulado desde 2022 fazia 2.061 casos parecerem a situação atual quando
  // o ano em curso tinha 112. O histórico continua acessível com ?ano=2022 ou ?ano=tudo.
  const ano = interpretarAno(url.searchParams.get('ano'));
  const parametros = new URLSearchParams();
  if (foco) parametros.set('municipio', foco);
  if (ano) parametros.set('ano', String(ano));
  const consulta = parametros.toString() ? `?${parametros}` : '';

  const chaveCache = new Request(`${url.origin}/api/painel${consulta}`, { method: 'GET' });
  const chaveFallback = new Request(`${url.origin}/__ultimo-painel${consulta}`, { method: 'GET' });

  try {
    // Cache de borda: a fonte muda a cada hora, então 60 s é seguro e reduz
    // de milhares de execuções por dia para 1.440 por variação.
    const emCache = await caches.default.match(chaveCache);
    if (emCache) {
      // A cópia guardada serve só para poupar o banco; quem responde ao navegador
      // recebe o mesmo conteúdo com no-store, pelo motivo acima.
      return comSeguranca(
        new Response(await emCache.text(), { headers: CABECALHOS_JSON_FRESCO }),
      );
    }

    const excedeu = await limiteExcedido(env, request, {
      rota: 'painel',
      maximo: 120,
      janelaSegundos: 60,
    });
    if (excedeu) return comSeguranca(excedeu);

    const corpo = await painel(env, foco, ano);
    // Serializa uma vez e monta três respostas a partir do mesmo texto.
    const texto = JSON.stringify(corpo);
    const tipos = 'application/json; charset=utf-8';

    // Cópia guardada na Cache API: TTL controlado por nós.
    const paraCache = new Response(texto, {
      headers: { 'Content-Type': tipos, 'Cache-Control': `public, max-age=${SEGUNDOS_CACHE_API}` },
    });
    ctx.waitUntil(caches.default.put(chaveCache, paraCache));

    // Cópia de longa duração: é o que o painel serve se o banco falhar. Sem isso,
    // uma indisponibilidade do D1 derruba o site inteiro, e o painel existe
    // justamente para estar no ar quando alguém precisa do número.
    const duradoura = new Response(texto, {
      headers: { 'Content-Type': tipos, 'Cache-Control': 'public, max-age=86400' },
    });
    ctx.waitUntil(caches.default.put(chaveFallback, duradoura));

    // Ao navegador, no-store. A borda da Cloudflare reescreve `max-age` curto para o
    // "Browser Cache TTL" da zona, que é de 4 horas: com max-age a resposta saía
    // do cache do navegador duas horas depois de publicada, e o painel mostrava
    // 7.663 notificações quando o banco já tinha 7.898. no-store não é reescrito.
    return comSeguranca(new Response(texto, { headers: CABECALHOS_JSON_FRESCO }));
  } catch (e) {
    const anterior = await caches.default.match(chaveFallback).catch(() => null);
    if (anterior) {
      console.error('[painel] banco indisponível, servindo o último válido:', e);
      const copia = new Response(anterior.body, anterior);
      copia.headers.set('Cache-Control', 'no-store');
      copia.headers.set('X-Dados', 'ultimo-valido');
      return comSeguranca(copia);
    }
    return comSeguranca(erroInterno('GET /api/painel', e));
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) {
      return comSeguranca(await env.ASSETS.fetch(request));
    }

    try {
      if (url.pathname === '/api/painel') {
        return await rotaPainel(request, env, ctx, url);
      }

      // Trilha de auditoria dos números: o que foi confirmado, o que pede revisão
      // e o que foi rejeitado, com o motivo de cada veredito.
      if (url.pathname === '/api/decisions') {
        if (request.method !== 'GET') return metodoNaoPermitido('GET');

        // Limite em faixas fixas: sem isso, ?limite=N cria cache infinito.
        const pedido = Number(url.searchParams.get('limite')) || 40;
        const limite = Math.min(60, Math.max(20, Math.ceil(pedido / 20) * 20));
        const chaveCache = new Request(`${url.origin}/api/decisions?limite=${limite}`, {
          method: 'GET',
        });

        const emCache = await caches.default.match(chaveCache);
        if (emCache) return comSeguranca(emCache);

        const excedeu = await limiteExcedido(env, request, {
          rota: 'decisions',
          maximo: 40,
          janelaSegundos: 60,
        });
        if (excedeu) return comSeguranca(excedeu);

        const resposta = json(await listarDecisoes(env, limite), {
          headers: {
            'Cache-Control': `public, max-age=${SEGUNDOS_CACHE_API}, stale-while-revalidate=300`,
          },
        });
        ctx.waitUntil(caches.default.put(chaveCache, resposta.clone()));
        return comSeguranca(resposta);
      }

      if (url.pathname === '/api/coletar') {
        if (request.method !== 'POST') return metodoNaoPermitido('POST');
        if (!env.COLLECT_TOKEN) return semTokenConfigurado('coleta sob demanda');

        const excedeu = await limiteExcedido(env, request, {
          rota: 'coletar',
          maximo: 6,
          janelaSegundos: 60,
        });
        if (excedeu) return comSeguranca(excedeu);

        if (!tokenConfere(request.headers.get('x-coletar-token'), env.COLLECT_TOKEN)) {
          return comSeguranca(json({ erro: 'Token inválido.' }, { status: 401 }));
        }
        return comSeguranca(json(await executarColeta(env)));
      }

      if (url.pathname === '/api/sincronizar-sinan') {
        if (request.method !== 'POST') return metodoNaoPermitido('POST');
        if (!env.COLLECT_TOKEN) return semTokenConfigurado('sincronização sob demanda');

        const excedeu = await limiteExcedido(env, request, {
          rota: 'sincronizar',
          maximo: 6,
          janelaSegundos: 60,
        });
        if (excedeu) return comSeguranca(excedeu);

        if (!tokenConfere(request.headers.get('x-coletar-token'), env.COLLECT_TOKEN)) {
          return comSeguranca(json({ erro: 'Token inválido.' }, { status: 401 }));
        }

        const corpo = (await request.json().catch(() => ({}))) as { paginas?: number };
        const paginas = Math.min(Math.max(1, Math.floor(Number(corpo.paginas) || 1)), 12);
        return comSeguranca(json({ resultados: await sincronizarVarias(env, paginas) }));
      }

      // Antes era público e devolvia SELECT *, incluindo o texto de erro das fontes
      // e URLs internas. Agora exige token e expõe só o estado da coleta.
      if (url.pathname === '/api/execucoes') {
        if (request.method !== 'GET') return metodoNaoPermitido('GET');
        if (!env.COLLECT_TOKEN) return semTokenConfigurado('consulta de execuções');
        if (!tokenConfere(request.headers.get('x-coletar-token'), env.COLLECT_TOKEN)) {
          return comSeguranca(json({ erro: 'Token inválido.' }, { status: 401 }));
        }

        const { results } = await env.DB.prepare(
          `SELECT id, iniciada_em, finalizada_em, status, fontes_ok, fontes_erro,
                  itens_lidos, itens_relevantes, itens_novos
           FROM execucoes ORDER BY iniciada_em DESC LIMIT 20`,
        ).all();
        return comSeguranca(json({ resultados: results }));
      }

      return comSeguranca(json({ erro: 'recurso não encontrado' }, { status: 404 }));
    } catch (e) {
      return comSeguranca(erroInterno(`${request.method} ${url.pathname}`, e));
    }
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Horária: algumas páginas da API oficial do e-SUS Sinan por invocação
    // (varredura completa em cerca de um dia, poupando créditos do Workers).
    // A cada 3h: coleta de notícias e boletins.
    if (controller.cron === '5 * * * *') {
      ctx.waitUntil(sincronizarVarias(env, 4));
    } else {
      ctx.waitUntil(executarColeta(env));
    }
  },
};
