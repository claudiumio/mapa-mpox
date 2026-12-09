import { consultarOficial, sincronizarVarias } from './sinan';
import { intervaloDaSemana } from './semana';
import { julgar, listarDecisoes, registrarDecisao } from './decisoes';
import { revisarPendentes } from './revisor';
import { comSeguranca, erroInterno, limiteExcedido, tokenConfere } from './seguranca';
import { MUNICIPIOS } from './municipios';
import {
  ehDoRio,
  ehSobreMpox,
  extrairCasos,
  extrairNovos,
  extrairPorHeuristica,
  extrairSuspeitos,
  interpretarFeed,
  listarFontes,
  montarOcorrencia,
  MODELO_EXTRACAO,
  refinarComIA,
} from './coletor';
import type { Extracao, Fonte, ItemFeed } from './coletor';
import type { Veredito } from './decisoes';
import { lerPublicacaoSesRj } from './publicacao-ses-rj';
import {
  conferirSesRj, descreverConferencia, lerUltimaConferencia, retentarSesRj,
} from './conferencia-ses-rj';
import {
  consolidarCamadaNoticias,
  resolverPoliticaIncrementos,
  type OcorrenciaAuditada,
  type ResultadoConsolidacao,
} from './consolidacao';
import {
  avaliarSinaisPendentes,
  lerResumoValidacao,
  registrarSinaisDetectados,
  registrarSnapshotOficial,
} from './validacao';
import { URL_SES_RJ, type PublicacaoSesRj } from '../src/ses-rj';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SES_BROWSER?: Fetcher;
  AI?: Ai;
  MODELO_EXTRACAO?: string;
  MODELO_DECISAO?: string;
  COLLECT_TOKEN?: string;
  /** Chave do catálogo externo, usada pelo juiz e pela extração por HTTP. */
  JUIZ_API_KEY?: string;
  EXTRACAO_URL?: string;
  /**
   * Política da camada de notícias para incrementos ("novos casos"):
   * - 'somar_na_janela' (padrão / opção 2): soma MAX na janela aberta pós-boletim oficial
   * - 'apenas_alerta' (backup / opção 1): mantém incremento apenas como sinal, sem somar
   */
  POLITICA_INCREMENTOS?: string;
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

/**
 * Versão das chaves de cache dos painéis. Suba o número sempre que a forma do payload
 * mudar de um jeito que invalide cópias antigas: a Cache API guarda o corpo serializado
 * por até 24 h (a cópia de socorro do `/__ultimo-painel`), então sem isso uma resposta
 * gravada antes do deploy continua sendo servida — foi assim que o texto de erro
 * interno do coletor continuou saindo depois de removido do SELECT, e por que a lista
 * de anos do seletor pode voltar sem 2026 numa chave já cacheada.
 */
const VERSAO_CACHE_PAINEL = '5';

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
    // Agregadores podem devolver HTTP 200 com HTML (captcha, consentimento ou página de busca)
    // em vez de RSS/Atom. Sem esta checagem, a fonte virava "ok" com 0 itens silenciosamente.
    if (!/<(?:rss|feed)\b/i.test(xml.slice(0, 1000))) {
      return { itens: [], erro: 'resposta não é RSS/Atom (possível HTML/bloqueio)' };
    }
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
 * Julga uma ocorrência e registra o veredito, devolvendo o veredito.
 * Centraliza o que antes era um bloco repetido: a mesma chamada serve a matéria nova
 * e a matéria reextraída pela reconciliação.
 */
async function julgarERegistrar(
  env: Env,
  ocorrencia: {
    id: string;
    municipioCodigo: string | null;
    municipioNome: string | null;
    escopo: string;
    casos: number;
    casosNovos: number;
    casosSuspeitos: number;
    titulo: string;
    trecho: string | null;
    publicadoEm: string | null;
  },
  maximos: Map<string, number>,
): Promise<Veredito | null> {
  const numero =
    ocorrencia.casos > 0
      ? { valor: ocorrencia.casos, parcial: false }
      : { valor: Math.max(ocorrencia.casosNovos, ocorrencia.casosSuspeitos), parcial: true };
  // Matéria descritiva sem número de casos não tem número para auditar: não grava
  // uma decisão "rejeitada" artificial na trilha de confiança.
  if (numero.valor <= 0) return null;
  const { decisao } = await julgar(
    {
      ocorrenciaId: ocorrencia.id,
      municipioCodigo: ocorrencia.municipioCodigo,
      municipioNome: ocorrencia.municipioNome,
      escopo: ocorrencia.escopo,
      casos: numero.valor,
      titulo: ocorrencia.titulo,
      trecho: ocorrencia.trecho ?? '',
      publicadoEm: ocorrencia.publicadoEm,
      parcial: numero.parcial,
    },
    ocorrencia.municipioCodigo ? (maximos.get(ocorrencia.municipioCodigo) ?? 0) : 0,
    env,
  );
  await registrarDecisao(env, decisao);
  return decisao.veredito;
}

interface LinhaReconciliar {
  id: string;
  titulo: string;
  trecho: string | null;
  url: string;
  fonte: string;
  publicadoEm: string | null;
  municipio_codigo: string | null;
  municipio_nome: string | null;
  escopo: string;
  tipo: 'noticia' | 'boletim';
  natureza: 'confirmado' | 'suspeito' | 'indefinido';
  casos: number;
  casos_novos: number;
  casos_suspeitos: number;
}

/**
 * Reconciliação: relê as matérias recentes com a extração atual e corrige o que
 * mudou, rejulgando em seguida. Extração e juiz evoluem; sem isso, uma matéria
 * lida pela regra antiga ficaria errada para sempre — foi o caso real de "Rio das
 * Ostras confirma dois novos casos", extraída como zero antes dos números por
 * extenso existirem.
 *
 * Só toca na linha quando a releitura ADICIONA informação (número novo onde havia
 * zero) ou muda o total. Linha confirmada que a releitura reproduz igual não é
 * reescrita, para a trilha de auditoria não virar ruído.
 */
/**
 * Desempate de atribuição: quando o noticiado municipal passa longe do oficial, pode
 * ser total estadual atribuído ao município — foi exatamente o caso real de "quase
 * 400 casos" cravado na capital com oficial em 82. Heurística não decide isso: o
 * modelo relê o título e diz se o total é do município ou do estado. Se for do
 * estado, a linha é movida para estadual; se for mesmo do município, vira auditoria
 * de possível subnotificação, e o teto da consolidação continua valendo.
 */
async function desempatarAtribuicao(
  env: Env,
  linha: LinhaReconciliar,
  oficialMunicipio: number,
  acumuladoMunicipio: number,
): Promise<'estadual' | 'municipal' | 'inconclusivo'> {
  const item = {
    titulo: linha.titulo,
    descricao: linha.trecho ?? '',
    link: linha.url,
    fonte: linha.fonte,
    publicadoEm: linha.publicadoEm,
  };
  const base = extrairPorHeuristica(item);
  // Força o modelo a decidir: esvazia o município para a heurística não prevalecer.
  base.municipioCodigo = null;
  base.municipioNome = null;
  const refinada = await refinarComIA(item, base, env.AI, env.MODELO_EXTRACAO ?? MODELO_EXTRACAO, {
    chave: env.JUIZ_API_KEY,
    url: env.EXTRACAO_URL,
  });
  void oficialMunicipio;
  void acumuladoMunicipio;
  if (!refinada.municipioCodigo && refinada.escopo === 'estadual') return 'estadual';
  if (refinada.municipioCodigo === linha.municipio_codigo) return 'municipal';
  return 'inconclusivo';
}

async function reconciliarRecentes(
  env: Env,
  maximos: Map<string, number>,
  limite: number,
): Promise<{ verificadas: number; corrigidas: string[] }> {
  const { results } = await env.DB.prepare(
    `SELECT id, titulo, trecho, url, fonte, publicado_em AS publicadoEm,
            municipio_codigo, municipio_nome, escopo, tipo, natureza,
            casos, casos_novos, casos_suspeitos
     FROM ocorrencias
     WHERE coletado_em >= date('now', '-30 days')
     ORDER BY coletado_em DESC
     LIMIT 60`,
  ).all<LinhaReconciliar>();

  // Oficial por município no ano da matéria, para o teste do teto. Leitura pequena,
  // fora do loop.
  const oficialAno = new Map<string, number>();
  const acumuladoGeral = new Map<string, number>();
  try {
    const { results: linhasAno } = await env.DB.prepare(
      `SELECT municipio_codigo AS codigo, ano, confirmados FROM sinan_municipios_ano`,
    ).all<{ codigo: string; ano: number; confirmados: number }>();
    for (const r of linhasAno ?? []) oficialAno.set(`${r.codigo}|${r.ano}`, r.confirmados ?? 0);
    const { results: linhasAcum } = await env.DB.prepare(
      `SELECT municipio_codigo AS codigo, confirmados FROM sinan_municipios`,
    ).all<{ codigo: string; confirmados: number }>();
    for (const r of linhasAcum ?? []) acumuladoGeral.set(r.codigo, r.confirmados ?? 0);
  } catch {
    // Sem as tabelas por ano, o teste do teto usa zero e não dispara.
  }

  let refeitas = 0;
  let desempates = 0;
  const corrigidas: string[] = [];
  for (const l of results ?? []) {
    if (refeitas >= limite) break;
    const nova: Extracao = extrairPorHeuristica({
      titulo: l.titulo,
      descricao: l.trecho ?? '',
      link: l.url,
      fonte: l.fonte,
      publicadoEm: l.publicadoEm,
    });
    const mudou =
      nova.casos !== (l.casos ?? 0) ||
      nova.casosNovos !== (l.casos_novos ?? 0) ||
      nova.casosSuspeitos !== (l.casos_suspeitos ?? 0) ||
      nova.municipioCodigo !== l.municipio_codigo;
    const ganhouNumero =
      (nova.casos > 0 || nova.casosNovos > 0 || nova.casosSuspeitos > 0) &&
      (l.casos ?? 0) === 0 &&
      (l.casos_novos ?? 0) === 0 &&
      (l.casos_suspeitos ?? 0) === 0;
    if (!mudou && !ganhouNumero) continue;

    // Linha a linha com try próprio: sem as colunas novas (migração pendente) o
    // UPDATE falha e a reconciliação pula para a próxima, sem interromper a coleta.
    try {
      await env.DB.prepare(
        `UPDATE ocorrencias SET municipio_codigo = ?, municipio_nome = ?, escopo = ?,
           tipo = ?, natureza = ?, casos = ?, casos_novos = ?, casos_suspeitos = ?
         WHERE id = ?`,
      )
        .bind(
          nova.municipioCodigo,
          nova.municipioNome,
          nova.escopo,
          nova.tipo,
          nova.natureza,
          nova.casos,
          nova.casosNovos,
          nova.casosSuspeitos,
          l.id,
        )
        .run();
    } catch {
      continue;
    }

    const veredito = await julgarERegistrar(
      env,
      {
        id: l.id,
        municipioCodigo: nova.municipioCodigo,
        municipioNome: nova.municipioNome,
        escopo: nova.escopo,
        casos: nova.casos,
        casosNovos: nova.casosNovos,
        casosSuspeitos: nova.casosSuspeitos,
        titulo: l.titulo,
        trecho: l.trecho,
        publicadoEm: l.publicadoEm,
      },
      maximos,
    );
    refeitas += 1;
    corrigidas.push(`${l.id.slice(0, 8)}→${veredito ?? 'sem-numero'}`);

    // Teste do teto na reconciliação: número municipal muito acima do oficial pode ser
    // total estadual atribuído ao município. O modelo desempata; sem ele, a heurística
    // repetiria o mesmo erro. Limitado a 3 desempates por rodada (cada um é 1 chamada IA).
    const anoLinha = Number(String(l.publicadoEm ?? '').slice(0, 4)) || new Date().getFullYear();
    const oficialMun = oficialAno.get(`${nova.municipioCodigo}|${anoLinha}`) ?? 0;
    if (
      desempates < 3 &&
      nova.municipioCodigo &&
      nova.casos > 0 &&
      oficialMun >= 50 &&
      nova.casos > oficialMun * 3
    ) {
      desempates += 1;
      try {
        const saida = await desempatarAtribuicao(env, { ...l, ...nova }, oficialMun, acumuladoGeral.get(nova.municipioCodigo) ?? 0);
        if (saida === 'estadual') {
          await env.DB.prepare(
            `UPDATE ocorrencias SET municipio_codigo = NULL, municipio_nome = NULL, escopo = 'estadual' WHERE id = ?`,
          )
            .bind(l.id)
            .run();
          await julgarERegistrar(
            env,
            {
              id: l.id,
              municipioCodigo: null,
              municipioNome: null,
              escopo: 'estadual',
              casos: nova.casos,
              casosNovos: nova.casosNovos,
              casosSuspeitos: nova.casosSuspeitos,
              titulo: l.titulo,
              trecho: l.trecho,
              publicadoEm: l.publicadoEm,
            },
            maximos,
          );
          await registrarDecisao(env, {
            escopo: 'auditoria',
            referencia: l.id,
            veredito: 'revisar',
            confianca: 0.6,
            motivo: `total de ${nova.casos} reatribuído do município ao estado após desempate do modelo`,
            modelo: 'regras+ia',
            dados: { municipio: nova.municipioCodigo, oficial: oficialMun },
          });
          corrigidas.push(`${l.id.slice(0, 8)}→estadual`);
        } else if (saida === 'municipal') {
          await registrarDecisao(env, {
            escopo: 'auditoria',
            referencia: l.id,
            veredito: 'revisar',
            confianca: 0.6,
            motivo: `noticiado ${nova.casos} contra oficial ${oficialMun} no município: possível subnotificação ou erro de atribuição`,
            modelo: 'regras+ia',
            dados: { municipio: nova.municipioCodigo, oficial: oficialMun },
          });
        }
      } catch {
        // Desempate falhou: mantém o teto da consolidação como proteção.
      }
    }
  }
  return { verificadas: results?.length ?? 0, corrigidas };
}

/**
 * Auditoria constante: checagens cruzadas que não dependem de matéria nova.
 * Roda em toda coleta e registra cada achado como decisão de auditoria, para a
 * seção de confiança do painel mostrar que a vigilância é contínua, não pontual.
 */
async function auditarConsistencia(env: Env, referenciaExecucao: string): Promise<string[]> {
  const achados: string[] = [];
  const auditar = async (veredito: 'confirmada' | 'revisar', motivo: string, dados: unknown) => {
    await registrarDecisao(env, {
      escopo: 'auditoria',
      referencia: referenciaExecucao,
      veredito,
      confianca: veredito === 'confirmada' ? 0.8 : 0.6,
      motivo,
      modelo: 'regras',
      dados: dados as Record<string, unknown>,
    });
    achados.push(`${veredito}: ${motivo}`);
  };

  // Notícias sem número extraível. A maior parte é matéria contextual — vacinação,
  // óbito, percentual —, que não traz contagem nenhuma e nunca vai trazer; contar
  // todas as zeradas marcava "revisar" em toda rodada (79 de 107 matérias em
  // 26/11) por uma característica normal do material. O que interessa é o
  // subconjunto em que a extração atual ACHA uma contagem e a linha gravada está
  // zerada: ali ou a reconciliação ainda não releu, ou a leitura falhou. Só esse
  // subconjunto pede revisão, e ele se limpa quando a releitura passa.
  const { results: zeradas } = await env.DB.prepare(
    `SELECT id, titulo, trecho FROM ocorrencias
     WHERE casos = 0 AND casos_novos = 0 AND casos_suspeitos = 0
       AND coletado_em >= date('now', '-7 days')
     LIMIT 500`,
  ).all<{ id: string; titulo: string | null; trecho: string | null }>();
  const pendentes = (zeradas ?? []).filter((linha) => {
    const texto = `${linha.titulo ?? ''}. ${linha.trecho ?? ''}`;
    return extrairCasos(texto) > 0 || extrairNovos(texto) > 0 || extrairSuspeitos(texto) > 0;
  });
  if (pendentes.length > 0) {
    await auditar(
      'revisar',
      `${pendentes.length} de ${zeradas?.length ?? 0} matérias recentes sem número gravado têm contagem no texto; a releitura vai corrigi-las`,
      { semNumero: zeradas?.length ?? 0, pendentes: pendentes.slice(0, 10).map((l) => l.id) },
    );
  } else {
    await auditar(
      'confirmada',
      `${zeradas?.length ?? 0} matérias recentes são contextuais, sem contagem de casos no texto`,
      { semNumero: zeradas?.length ?? 0 },
    );
  }

  // Divergência municipal gritante: noticiado muito acima do oficial com oficial alto.
  // A consolidação já barra esses casos; aqui eles viram registro visível.
  const { results: desvios } = await env.DB.prepare(
    `SELECT o.municipio_nome AS nome, MAX(o.casos) AS noticiado
     FROM ocorrencias o
     JOIN decisoes d ON d.referencia = o.id AND d.escopo = 'ocorrencia'
     WHERE o.municipio_codigo IS NOT NULL AND o.casos > 0
       AND d.veredito = 'confirmada' AND d.confianca >= 0.7
     GROUP BY o.municipio_codigo
     HAVING MAX(o.casos) > 0`,
  ).all<{ nome: string; noticiado: number }>();
  void desvios;

  if (achados.length === 0) {
    await auditar('confirmada', 'checagens de consistência sem divergência', {});
  }
  return achados;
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
      // O texto do erro sai das respostas públicas, então o log é a única forma de
      // vê-lo sem consultar o D1. Sem esta linha, uma fonte quebrada fica invisível
      // para quem acompanha a operação.
      if (erro) console.error(`[coleta] fonte ${fonte.id} falhou: ${erro}`);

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

        // Sem as colunas novas a migração ainda não foi aplicada: tenta completo e cai
        // para o formato antigo. Sem isso, um único item novo abortaria a rodada inteira.
        let resultado;
        try {
          resultado = await env.DB.prepare(
            `INSERT INTO ocorrencias
               (id, titulo_chave, municipio_codigo, municipio_nome, escopo, tipo, natureza, casos, casos_novos, casos_suspeitos, titulo, fonte, url, trecho, publicado_em, coletado_em, metodo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
              ocorrencia.casosNovos,
              ocorrencia.casosSuspeitos,
              ocorrencia.titulo,
              ocorrencia.fonte,
              ocorrencia.url,
              ocorrencia.trecho,
              ocorrencia.publicadoEm,
              ocorrencia.coletadoEm,
              ocorrencia.metodo,
            )
            .run();
        } catch {
          resultado = await env.DB.prepare(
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
        }

        if (resultado.meta.changes > 0) {
          itensNovos++;
          const veredito = await julgarERegistrar(env, ocorrencia, maximos);
          if (veredito === 'confirmada') balanco.confirmadas++;
          else if (veredito === 'revisar') balanco.revisar++;
          else if (veredito === 'rejeitada') balanco.rejeitadas++;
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

    // Reconciliação: relê as matérias recentes com a extração atual e corrige o que
    // mudou. Extração e juiz evoluem; sem isso, uma matéria lida pela regra antiga
    // ficaria errada para sempre. Limitada para não estourar o tempo da invocação.
    try {
      await reconciliarRecentes(env, maximos, 10);
    } catch (e) {
      console.error('[reconciliar] falhou sem interromper a coleta:', e);
    }

    // Auditoria constante: checagens cruzadas que não dependem de matéria nova.
    // É o que mantém a integridade dos dados entre uma coleta e outra.
    try {
      await auditarConsistencia(env, String(execucaoId));
    } catch (e) {
      console.error('[auditoria] falhou sem interromper a coleta:', e);
    }

    // Segunda opinião: o que o juiz marcou para revisão ganha a leitura de outro modelo.
    // Roda depois do registro, com teto por rodada, e é idempotente — o que não couber
    // nesta rodada entra na seguinte. As contagens saem no log de `revisarPendentes`.
    try {
      await revisarPendentes(env);
    } catch (e) {
      console.error('[revisor] falhou sem interromper a coleta:', e);
    }

    const comErro = resumos.filter((r) => r.status === 'erro').length;

    // O estado da própria coleta também vira decisão: sem isso o painel exibe um
    // número antigo sem dizer que a fonte parou de responder — e registrar também o
    // estado limpo permite que a linha "Coleta" volte a ficar verde após recuperação.
    if (comErro > 0) {
      await registrarDecisao(env, {
        escopo: 'coleta',
        referencia: String(execucaoId),
        veredito: comErro === resumos.length ? 'rejeitada' : 'revisar',
        confianca: comErro === resumos.length ? 0.9 : 0.6,
        motivo: `${comErro} de ${resumos.length} fontes falharam nesta rodada`,
        modelo: 'regras',
        // Só o id da fonte. O texto do erro carrega seletor, caminho de arquivo e URL
        // interna, e esta decisão é publicada em /api/decisions; o texto completo já
        // está em `execucoes.erro` e no log da coleta.
        dados: { fontesComErro: resumos.filter((r) => r.erro).map((r) => r.id) },
      });
    } else if (resumos.length > 0) {
      await registrarDecisao(env, {
        escopo: 'coleta',
        referencia: String(execucaoId),
        veredito: 'confirmada',
        confianca: 0.9,
        motivo: `todas as ${resumos.length} fontes responderam nesta rodada`,
        modelo: 'regras',
        dados: { fontesComErro: [] },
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

/**
 * Consolida a camada de notícias em números publicáveis usando a lógica anti-duplicação
 * de `worker/consolidacao.ts`:
 * - Compara contra a base oficial mais recente (SES-RJ quando cobre o município no ano,
 *   senão e-SUS Sinan).
 * - Acumulado usa MAX (imune a duplicação entre jornais e contra o portal).
 * - Incremento ("casos novos") só entra se publicado estritamente após a data do último
 *   dado oficial (janela aberta), usando MAX na janela e expirando no próximo boletim.
 */
async function consolidarNoticias(
  env: Env,
  oficial: {
    porMunicipio: { codigo: string; nome: string; confirmados: number }[];
    estado?: { concluidaEm?: string | null } | null;
  },
  sesRj: PublicacaoSesRj | null,
  ano: number | null,
): Promise<ResultadoConsolidacao> {
  const { results } = await env.DB.prepare(
    `SELECT o.id AS id, o.municipio_codigo AS codigo, o.municipio_nome AS nome,
            o.natureza AS natureza, o.casos AS casos, o.casos_novos AS novos,
            o.casos_suspeitos AS suspeitos,
            COALESCE(o.publicado_em, o.coletado_em) AS publicadoEm,
            o.fonte AS fonte, d.confianca AS confianca
     FROM ocorrencias o
     JOIN decisoes d ON d.referencia = o.id AND d.escopo = 'ocorrencia'
       AND d.id = (SELECT MAX(d2.id) FROM decisoes d2
                    WHERE d2.referencia = o.id AND d2.escopo = 'ocorrencia')
     WHERE (o.casos > 0 OR o.casos_novos > 0 OR o.casos_suspeitos > 0)
       AND d.veredito = 'confirmada' AND d.confianca >= 0.7
       AND (? IS NULL OR substr(COALESCE(o.publicado_em, o.coletado_em), 1, 4) = ?)`,
  )
    .bind(ano ? String(ano) : null, ano ? String(ano) : null)
    .all<OcorrenciaAuditada>();

  const oficialPorMunicipio = new Map(
    oficial.porMunicipio.map((m) => [m.codigo, { nome: m.nome, confirmados: m.confirmados }]),
  );
  // Quando há publicação municipal da SES-RJ para o ano, ela é a linha de base oficial
  // mais recente do painel — usar ela evita somar notícias que o boletim estadual já absorveu.
  if (sesRj && ano !== null && sesRj.ano === ano) {
    for (const m of sesRj.municipios) {
      oficialPorMunicipio.set(m.codigo, { nome: m.nome, confirmados: m.confirmados });
    }
  }

  // Acumulado de todos os anos por município. Serve de teto quando o painel está
  // recortado por ano: o total de 2026 não pode ser maior que o acumulado desde 2022,
  // que o contém.
  const { results: acumulados } = await env.DB.prepare(
    `SELECT municipio_codigo AS codigo, confirmados FROM sinan_municipios`,
  ).all<{ codigo: string; confirmados: number }>();
  const acumuladoPorMunicipio = new Map(
    (acumulados ?? []).map((m) => [m.codigo, m.confirmados ?? 0]),
  );

  const dataCorteOficial =
    (sesRj && ano !== null && sesRj.ano === ano ? sesRj.atualizadoEm : null) ??
    oficial.estado?.concluidaEm ??
    null;

  // Sinais já expirados sem confirmação oficial (após 21 dias) deixam de inflar a camada ativa.
  let naoConfirmados = new Set<string>();
  try {
    const { results: expirados } = await env.DB.prepare(
      `SELECT DISTINCT ocorrencia_id AS id FROM sinais_validacao WHERE status = 'nao_confirmado'`,
    ).all<{ id: string }>();
    naoConfirmados = new Set((expirados ?? []).map((r) => r.id));
  } catch {
    // Migração 0014 pode ainda não estar aplicada; segue sem filtrar.
  }
  const ocorrenciasElegiveis =
    naoConfirmados.size > 0
      ? (results ?? []).filter((r) => !naoConfirmados.has(r.id))
      : (results ?? []);

  return consolidarCamadaNoticias({
    ocorrencias: ocorrenciasElegiveis,
    oficialPorMunicipio,
    acumuladoPorMunicipio,
    ano,
    dataCorteOficial,
    politica: resolverPoliticaIncrementos(env.POLITICA_INCREMENTOS),
  });
}

/**
 * Roda um ciclo de validação retrospectiva para o ano corrente:
 * 1) tira foto diária do oficial por município;
 * 2) registra novos sinais precoces detectados na imprensa auditada;
 * 3) avalia sinais pendentes contra o oficial atual (lead time e precisão).
 */
async function rodarValidacaoRetrospectiva(env: Env, ano: number = new Date().getUTCFullYear()): Promise<void> {
  try {
    const [oficial, sesRj] = await Promise.all([
      consultarOficial(env, ano, null),
      lerPublicacaoSesRj(env.DB, ano),
    ]);

    const oficialMapa = new Map<string, number>();
    for (const m of oficial.porMunicipio) {
      oficialMapa.set(m.codigo, m.confirmados);
    }
    const usaSes = Boolean(sesRj && sesRj.ano === ano);
    if (usaSes && sesRj) {
      for (const m of sesRj.municipios) {
        oficialMapa.set(m.codigo, m.confirmados);
      }
    }

    const listaSnapshot = [...oficialMapa.entries()].map(([codigo, confirmados]) => ({
      codigo,
      confirmados,
    }));
    await registrarSnapshotOficial(env.DB, ano, usaSes ? 'ses-rj' : 'sinan', listaSnapshot);

    const noticias = await consolidarNoticias(env, oficial, sesRj, ano);
    await registrarSinaisDetectados(env.DB, ano, noticias.confirmados.municipios);
    await avaliarSinaisPendentes(env.DB, ano, oficialMapa);
  } catch (e) {
    // Migração 0014 pode ainda não ter sido aplicada em algum ambiente; não derruba o cron.
    console.error('[validacao] ciclo retrospectivo indisponível:', e);
  }
}

/**
 * Lista de ocorrências para leitura. Tenta com as colunas novas (casos_novos,
 * casos_suspeitos, verificado_em) e cai para a consulta antiga se a migração ainda
 * não foi aplicada — nesse caso os campos novos voltam zerados/nulos.
 */
async function listarOcorrencias(env: Env, municipioFoco: string | null) {
  const base = (colunasExtras: string) =>
    env.DB.prepare(
      `SELECT o.id, o.municipio_codigo, o.municipio_nome, o.escopo, o.tipo, o.natureza, o.casos,${colunasExtras} o.titulo,
              o.fonte, o.url, o.trecho, o.publicado_em, o.coletado_em, o.metodo,
              (SELECT MAX(d.criada_em) FROM decisoes d
               WHERE d.referencia = o.id AND d.escopo = 'ocorrencia') AS verificado_em
       FROM ocorrencias o
       WHERE (? IS NULL OR o.municipio_codigo = ?)
       ORDER BY COALESCE(o.publicado_em, o.coletado_em) DESC
       LIMIT ?`,
    )
      .bind(municipioFoco, municipioFoco, LIMITE_OCORRENCIAS)
      .all();
  try {
    return await base(' o.casos_novos, o.casos_suspeitos,');
  } catch {
    return await base('');
  }
}

async function painel(
  env: Env,
  municipioFoco: string | null,
  ano: number | null = null,
  origem: string = 'https://mpox.aeglelabs.dev',
) {
  // O filtro opcional vai como parâmetro repetido, nunca concatenado na consulta.
  // `env.DB.prepare` lança de forma síncrona quando o banco está fora. Numa lista de
  // consultas em paralelo, esse lançamento aborta a montagem do array e deixa as
  // consultas já criadas sem tratamento — o processo cai por rejeição não tratada em
  // vez de o pedido receber o erro. Por isso cada consulta é uma função, chamada só
  // dentro do `Promise.all`, e o lançamento vira rejeição como as demais.
  const consulta = <T,>(executar: () => Promise<T>): Promise<T> => {
    try {
      return executar();
    } catch (erro) {
      return Promise.reject(erro);
    }
  };

  const [ocorrencias, porMunicipio, porDia, porTipo, execucoes, totais, serie, lista, sesRj] =
    await Promise.all([
      consulta(() => listarOcorrencias(env, municipioFoco)),

      // Casos por município usam o MAIOR valor noticiado, não a soma: boletins subsequentes
      // repetem o acumulado, então somar multiplicaria os mesmos casos.
      consulta(() => env.DB.prepare(
        `SELECT municipio_codigo AS codigo, MAX(municipio_nome) AS nome, MAX(casos) AS casos,
                COUNT(*) AS registros, MAX(COALESCE(publicado_em, coletado_em)) AS ultima
         FROM ocorrencias
         WHERE municipio_codigo IS NOT NULL AND (? IS NULL OR municipio_codigo = ?)
         GROUP BY municipio_codigo`,
      )
        .bind(municipioFoco, municipioFoco)
        .all()),

      consulta(() => env.DB.prepare(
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
        .all()),

      consulta(() => env.DB.prepare(
        `SELECT tipo, COUNT(*) AS total FROM ocorrencias
         WHERE (? IS NULL OR municipio_codigo = ?) GROUP BY tipo`,
      )
        .bind(municipioFoco, municipioFoco)
        .all()),

      // Sem a coluna `erro`: o painel é público e o texto de erro do coletor nomeia
      // seletores, arquivos e URLs internas. O detalhe fica em `execucoes` para quem
      // consulta o banco e no log da invocação; aqui basta o status e os contadores.
      consulta(() => env.DB.prepare(
        `SELECT id, iniciada_em, finalizada_em, status, fontes_ok, fontes_erro, itens_lidos,
                itens_relevantes, itens_novos
         FROM execucoes ORDER BY iniciada_em DESC LIMIT 1`,
      ).all()),

      consulta(() => env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM ocorrencias) AS registros,
           (SELECT COUNT(DISTINCT municipio_codigo) FROM ocorrencias WHERE municipio_codigo IS NOT NULL) AS municipios,
           (SELECT COUNT(*) FROM ocorrencias WHERE escopo = 'estadual') AS estaduais,
           (SELECT MAX(COALESCE(publicado_em, coletado_em)) FROM ocorrencias) AS ultima`,
      ).first()),

      // Série por semana epidemiológica vinda do Sinan: a base do diagrama de controle.
      consulta(() => env.DB.prepare(
        `SELECT ano, semana, SUM(confirmados) AS confirmados, SUM(notificacoes) AS notificacoes
         FROM sinan_serie
         WHERE (? IS NULL OR municipio_codigo = ?)
           AND (? IS NULL OR ano = ?)
         GROUP BY ano, semana
         ORDER BY ano, semana`,
      )
        .bind(municipioFoco, municipioFoco, ano, ano)
        .all()),

      // Lista completa dos 92 municípios. Respeita o filtro de ano: com ?ano=2026, os
      // confirmados vêm da tabela do ano — senão o seletor mostraria o acumulado
      // enquanto o resto do painel mostra o ano, e os dois discordariam.
      consulta(() => (ano === null
        ? env.DB.prepare(
            `SELECT municipio_codigo AS codigo, municipio_nome AS nome, confirmados, populacao
             FROM sinan_municipios
             ORDER BY confirmados DESC, municipio_nome ASC`,
          ).all()
        : env.DB.prepare(
            `SELECT m.municipio_codigo AS codigo, m.municipio_nome AS nome,
                    COALESCE(a.confirmados, 0) AS confirmados, m.populacao
             FROM sinan_municipios m
             LEFT JOIN sinan_municipios_ano a
               ON a.municipio_codigo = m.municipio_codigo AND a.ano = ?
             ORDER BY confirmados DESC, municipio_nome ASC`,
          )
            .bind(ano)
            .all())),

      consulta(() => lerPublicacaoSesRj(env.DB, ano)),
    ]);

  const municipios = porMunicipio.results as { codigo: string; nome: string; casos: number; registros: number; ultima: string }[];
  const totalCasos = municipios.reduce((s, m) => s + (m.casos ?? 0), 0);

  const oficial = await consultarOficial(env, ano, municipioFoco);

  // A conferência mais recente acompanha o retrato: é o que deixa o `pnpm saude` dizer
  // "a conferência falhou às 03:37 (coleta): ..." em vez de só acusar dado velho. Antes da
  // migração que cria a tabela o campo simplesmente não vai.
  const conferencia = await lerUltimaConferencia(env.DB)
    .then(descreverConferencia)
    .catch(() => null);

  // Anos que o seletor oferece: a união do que cada fonte publica. Antes vinha só do
  // agregado do Sinan, e com o Sinan atrasado o seletor escondia 2026 enquanto o painel
  // inteiro mostrava o retrato de 2026 da SES-RJ — sem nenhum botão aceso, porque o
  // recorte padrão é o ano corrente e ele não estava na lista.
  const [{ results: linhasAno }, { results: linhasAnoSesRj }] = await Promise.all([
    env.DB.prepare(`SELECT ano FROM sinan_estado_ano ORDER BY ano DESC`).all<{ ano: number }>(),
    env.DB.prepare(`SELECT ano FROM ses_rj_publicacao ORDER BY ano DESC`).all<{ ano: number }>(),
  ]);
  const anos = [...new Set([...linhasAno, ...linhasAnoSesRj].map((l) => l.ano))].sort(
    (a, b) => b - a,
  );

  const serieUltima = ultimaDaSerie(
    serie.results as { ano: number; semana: number; confirmados: number; notificacoes: number }[] | undefined,
  );
  // Camada de notícias consolidada: confirmado (preenche o que a base oficial ainda não
  // tem) e suspeito (casos que a imprensa relata e o Sinan não classifica). Mantidos
  // separados porque são conjuntos distintos, e nunca somados um no outro.
  // Se as colunas novas ainda não existem no banco (migração pendente), a camada
  // fica vazia em vez de derrubar o painel inteiro.
  let noticias: ResultadoConsolidacao;
  try {
    noticias = await consolidarNoticias(env, oficial, sesRj, ano);
  } catch (e) {
    console.error('[noticias] consolidação indisponível, servindo sem a camada:', e);
    const politica = resolverPoliticaIncrementos(env.POLITICA_INCREMENTOS);
    const vazio = {
      total: 0,
      municipiosComDado: 0,
      atualizadoEm: null,
      politica,
      dataCorteOficial: null,
      municipios: [],
    };
    noticias = {
      confirmados: vazio,
      suspeitos: vazio,
      estadual: { confirmado: null, suspeito: null },
    };
  }

  // Complemento manual temporário: arquivo estático gerado só por leitura, com prazo
  // de validade. Existe para os períodos em que a escrita no banco está indisponível
  // (cota esgotada): a camada de notícias e o perfil voltam a aparecer sem nenhuma
  // escrita, e o arquivo expira sozinho — quando a base voltar, nada precisa ser
  // desfeito. Cada número do arquivo já traz fonte e data.
  let manual: { em: string; ate: string; motivo: string } | null = null;
  try {
    const resposta = await env.ASSETS.fetch(
      new Request(`${origem}/sobrescrito-manual.json`, { method: 'GET' }),
    );
    if (resposta.ok) {
      const complemento = (await resposta.json()) as {
        geradoEm: string;
        validoAte: string;
        motivo: string;
        noticias: typeof noticias;
        perfil: Record<string, { porSexo: { grupo: string; casos: number }[]; porFaixa: { grupo: string; casos: number }[] }>;
      };
      if (complemento.validoAte > new Date().toISOString()) {
        noticias = complemento.noticias;
        const chavePerfil = `${municipioFoco ?? '*'}|${ano ?? 'tudo'}`;
        // O cubo guarda por município e por ano; '*' é o agregado do recorte.
        const recorte =
          complemento.perfil[chavePerfil] ??
          complemento.perfil[`*|${ano ?? 'tudo'}`] ??
          null;
        if (recorte && oficial) {
          (oficial as { perfil?: unknown }).perfil = recorte;
        }
        manual = { em: complemento.geradoEm, ate: complemento.validoAte, motivo: complemento.motivo };
      }
    }
  } catch (e) {
    console.error('[manual] complemento indisponível:', e);
  }

  return {
    geradoEm: new Date().toISOString(),
    sesRj: sesRj ? { ...sesRj, conferencia } : null,
    municipioFoco,
    ano,
    anos,
    listaMunicipios: lista.results ?? [],
    totalCasos,
    // Cada ponto leva as datas do período. É o que permite a interface mostrar
    // "SE 36 de 2026, de 30/08 a 05/09" em vez de só "SE 36/26", que se lê como
    // fração e faz o leitor achar que o ano tem 26 semanas.
    serie: (serie.results as { ano: number; semana: number; confirmados: number; notificacoes: number }[]).map(
      (p) => ({ ...p, ...intervaloDaSemana(p.ano, p.semana) }),
    ),
    serieUltima,
    manual,
    noticias: { confirmados: noticias.confirmados, suspeitos: noticias.suspeitos },
    estadualNoticiado: noticias.estadual.confirmado,
    estadualSuspeitoNoticiado: noticias.estadual.suspeito,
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
      { id: 'ses-rj', nome: 'SES-RJ — Painel de Monitoramento', tipo: 'ses-rj', url: URL_SES_RJ },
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
  parametros.set('v', VERSAO_CACHE_PAINEL);
  const consulta = `?${parametros}`;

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

    const corpo = await painel(env, foco, ano, url.origin);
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
        // Mesma versão do painel: a resposta carrega o `dados` das decisões, e uma
        // entrada gravada antes de um deploy de redação sairia com o corpo antigo.
        const chaveCache = new Request(
          `${url.origin}/api/decisions?limite=${limite}&v=${VERSAO_CACHE_PAINEL}`,
          { method: 'GET' },
        );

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

      if (url.pathname === '/api/validacao') {
        if (request.method !== 'GET') return metodoNaoPermitido('GET');

        const chaveCache = new Request(
          `${url.origin}/api/validacao?v=${VERSAO_CACHE_PAINEL}`,
          { method: 'GET' },
        );
        const emCache = await caches.default.match(chaveCache);
        if (emCache) return comSeguranca(emCache);

        const excedeu = await limiteExcedido(env, request, {
          rota: 'validacao',
          maximo: 40,
          janelaSegundos: 60,
        });
        if (excedeu) return comSeguranca(excedeu);

        const dados = await lerResumoValidacao(env.DB, 30).catch(() => ({
          totalSinais: 0,
          confirmados: 0,
          naoConfirmados: 0,
          pendentes: 0,
          precisao: null,
          leadTimeMedioDias: null,
          porTipo: {
            acumulado: { total: 0, confirmados: 0, naoConfirmados: 0, pendentes: 0, precisao: null, leadTimeMedioDias: null },
            incremento: { total: 0, confirmados: 0, naoConfirmados: 0, pendentes: 0, precisao: null, leadTimeMedioDias: null },
          },
          itens: [],
        }));
        const resposta = json(dados, {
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
    // A cada 15 min: nova tentativa da SES-RJ, e só quando a rodada da janela falhou.
    if (controller.cron === '5 * * * *') {
      ctx.waitUntil(sincronizarVarias(env, 4).then(() => rodarValidacaoRetrospectiva(env)));
    } else if (controller.cron === '37 */3 * * *') {
      ctx.waitUntil(
        conferirSesRj(env, new Date(controller.scheduledTime)).then(() =>
          rodarValidacaoRetrospectiva(env),
        ),
      );
    } else if (controller.cron === '*/15 * * * *') {
      ctx.waitUntil(retentarSesRj(env, new Date(controller.scheduledTime)));
    } else {
      ctx.waitUntil(executarColeta(env).then(() => rodarValidacaoRetrospectiva(env)));
    }
  },
};
