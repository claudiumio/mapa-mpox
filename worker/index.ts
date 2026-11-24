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
             (id, titulo_chave, municipio_codigo, municipio_nome, escopo, tipo, casos, titulo, fonte, url, trecho, publicado_em, coletado_em, metodo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
          .bind(
            ocorrencia.id,
            ocorrencia.tituloChave,
            ocorrencia.municipioCodigo,
            ocorrencia.municipioNome,
            ocorrencia.escopo,
            ocorrencia.tipo,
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

async function painel(env: Env, municipioFoco: string | null) {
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
       GROUP BY ano, semana
       ORDER BY ano, semana`,
    )
      .bind(municipioFoco, municipioFoco)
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

  const oficial = await consultarOficial(env);

  return {
    geradoEm: new Date().toISOString(),
    municipioFoco,
    listaMunicipios: lista.results ?? [],
    totalCasos,
    serie: serie.results ?? [],
    serieUltima: ultimaDaSerie(serie.results as { ano: number; semana: number; confirmados: number; notificacoes: number }[] | undefined),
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
  const chaveCache = new Request(
    `${url.origin}/api/painel${foco ? `?municipio=${foco}` : ''}`,
    { method: 'GET' },
  );
  const chaveFallback = new Request(
    `${url.origin}/__ultimo-painel${foco ? `?municipio=${foco}` : ''}`,
    { method: 'GET' },
  );

  try {
    // Cache de borda: a fonte muda a cada hora, então 60 s é seguro e reduz
    // de milhares de execuções por dia para 1.440 por variação.
    const emCache = await caches.default.match(chaveCache);
    if (emCache) return comSeguranca(emCache);

    const excedeu = await limiteExcedido(env, request, {
      rota: 'painel',
      maximo: 120,
      janelaSegundos: 60,
    });
    if (excedeu) return comSeguranca(excedeu);

    const corpo = await painel(env, foco);
    const resposta = json(corpo, {
      headers: {
        'Cache-Control': `public, max-age=${SEGUNDOS_CACHE_API}, stale-while-revalidate=300`,
      },
    });
    ctx.waitUntil(caches.default.put(chaveCache, resposta.clone()));

    // Cópia de longa duração: é o que o painel serve se o banco falhar. Sem isso,
    // uma indisponibilidade do D1 derruba o site inteiro, e o painel existe
    // justamente para estar no ar quando alguém precisa do número.
    const duradoura = new Response(resposta.clone().body, resposta);
    duradoura.headers.set('Cache-Control', 'public, max-age=86400');
    ctx.waitUntil(caches.default.put(chaveFallback, duradoura));

    return comSeguranca(resposta);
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
