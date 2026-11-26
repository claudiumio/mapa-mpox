/**
 * Gera public/sobrescrito-manual.json SÓ COM LEITURA — nenhuma escrita no D1.
 *
 * Quando a cota de escrita do banco esgota, a camada de notícias e o perfil ficam
 * dormentes no painel mesmo com os dados disponíveis para leitura. Este script
 * calcula fora do Worker exatamente o que a consolidação calcularia dentro dele e
 * grava num arquivo estático com prazo de validade. O Worker usa o arquivo enquanto
 * válido e volta ao banco sozinho depois — sem deploy para desfazer.
 *
 * Cada número carrega fonte e data, porque dado manual sem procedência é rumor.
 *
 * Roda com: node scripts/gerar-override.mjs
 * (usa --experimental-strip-types + resolvedor como os outros scripts)
 *
 * Parâmetros de ambiente, ambos opcionais:
 *   ANO=<ano>                 recorte da camada de notícias (padrão: ano corrente)
 *   VALIDO_ATE=<ISO-8601>     prazo do arquivo (padrão: 48 h a partir de agora)
 * Um prazo no passado é recusado: o Worker ignoraria o arquivo em silêncio.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { semanaEpidemiologica } from '../worker/semana.ts';

const WRANGLER_JS = resolve('node_modules/wrangler/bin/wrangler.js');

function consultar(sql) {
  const saida = execFileSync(
    process.execPath,
    [WRANGLER_JS, 'd1', 'execute', 'mpox-rj', '--remote', '--json', '--command', sql],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  const inicio = saida.indexOf('[');
  if (inicio < 0) return [];
  return JSON.parse(saida.slice(inicio))[0].results ?? [];
}

const agora = new Date();
const ANO = (() => {
  const bruto = process.env.ANO;
  if (!bruto) return agora.getUTCFullYear();
  const ano = Number(bruto);
  const teto = agora.getUTCFullYear() + 1;
  if (!Number.isInteger(ano) || ano < 2000 || ano > teto) {
    throw new Error(`ANO inválido: ${bruto} (use um ano entre 2000 e ${teto})`);
  }
  return ano;
})();

/**
 * Prazo do arquivo. O Worker compara `validoAte` com o relógio e ignora o arquivo
 * vencido sem erro — por isso a data no passado é recusada aqui, e não descoberta
 * depois do deploy.
 */
const VALIDO_ATE = (() => {
  const bruto = process.env.VALIDO_ATE ?? new Date(agora.getTime() + 48 * 3600_000).toISOString();
  const data = new Date(bruto);
  if (Number.isNaN(data.getTime())) throw new Error(`VALIDO_ATE inválido: ${bruto}`);
  if (data <= agora) throw new Error(`VALIDO_ATE precisa estar no futuro: ${bruto}`);
  return data.toISOString();
})();

/* ---------- 1. Camada de notícias, espelhando consolidarNoticias ---------- */

// Sem as colunas novas (migração pendente), cai para a versão legada: os campos
// novos voltam zerados e a consolidação usa só o acumulado — igual ao painel atual.
let ocorrencias;
try {
  ocorrencias = consultar(
    `SELECT id, municipio_codigo AS codigo, municipio_nome AS nome, natureza,` +
      ` casos, casos_novos, casos_suspeitos, fonte, COALESCE(publicado_em, coletado_em) AS publicadoEm` +
      ` FROM ocorrencias WHERE (casos > 0 OR casos_novos > 0 OR casos_suspeitos > 0)`,
  );
} catch {
  ocorrencias = consultar(
    `SELECT id, municipio_codigo AS codigo, municipio_nome AS nome, natureza,` +
      ` casos, 0 AS casos_novos, 0 AS casos_suspeitos, fonte, COALESCE(publicado_em, coletado_em) AS publicadoEm` +
      ` FROM ocorrencias WHERE casos > 0`,
  );
  console.log('colunas novas ausentes: override sem casos novos/suspeitos');
}
const decisoes = consultar(
  `SELECT referencia, MAX(id) AS maxId FROM decisoes WHERE escopo = 'ocorrencia' GROUP BY referencia`,
);
const ultimas = new Map();
for (const d of decisoes) {
  const linha = consultar(
    `SELECT veredito, confianca FROM decisoes WHERE id = ${Number(d.maxId)}`,
  )[0];
  if (linha) ultimas.set(d.referencia, linha);
}

const oficialAno = new Map(
  consultar(`SELECT municipio_codigo AS codigo, confirmados FROM sinan_municipios_ano WHERE ano = ${ANO}`).map(
    (m) => [m.codigo, m.confirmados ?? 0],
  ),
);
const acumuladoPor = new Map(
  consultar(`SELECT municipio_codigo AS codigo, confirmados FROM sinan_municipios`).map((m) => [
    m.codigo,
    m.confirmados ?? 0,
  ]),
);

function julgada(id) {
  const d = ultimas.get(id);
  return d && d.veredito === 'confirmada' && Number(d.confianca ?? 0) >= 0.7;
}

const porMun = new Map();
const estadual = { confirmado: null, suspeito: null };
for (const o of ocorrencias) {
  if (!julgada(o.id)) continue;
  if (String(o.publicadoEm ?? '').slice(0, 4) !== String(ANO)) continue;
  const casos = Number(o.casos) || 0;
  const novos = Number(o.casos_novos) || 0;
  const susp = Number(o.casos_suspeitos) || 0;
  let acum = casos;
  if (o.natureza === 'suspeito' && novos === 0 && susp === 0) {
    // Linha legada de número único suspeito: o casos pertence ao balde suspeito.
    if (!o.codigo) {
      if (!estadual.suspeito || casos > estadual.suspeito.total)
        estadual.suspeito = { total: casos, fonte: o.fonte, publicadoEm: o.publicadoEm };
      continue;
    }
  } else if (o.natureza === 'suspeito' && susp === 0 && casos > 0) {
    if (!o.codigo) {
      if (!estadual.suspeito || casos > estadual.suspeito.total)
        estadual.suspeito = { total: casos, fonte: o.fonte, publicadoEm: o.publicadoEm };
      continue;
    }
    acum = 0;
  }
  const sus = Math.max(susp, o.natureza === 'suspeito' && novos === 0 && susp === 0 ? casos : 0);
  if (!o.codigo) {
    if (acum > 0 && (!estadual.confirmado || acum > estadual.confirmado.total))
      estadual.confirmado = { total: acum, fonte: o.fonte, publicadoEm: o.publicadoEm };
    if (sus > 0 && (!estadual.suspeito || sus > estadual.suspeito.total))
      estadual.suspeito = { total: sus, fonte: o.fonte, publicadoEm: o.publicadoEm };
    continue;
  }
  const atual = porMun.get(o.codigo) ?? {
    nome: o.nome,
    acum: 0,
    novos: 0,
    susp: 0,
    fonte: null,
    publicadoEm: null,
  };
  if (acum > atual.acum) {
    atual.acum = acum;
    atual.fonte = o.fonte;
    atual.publicadoEm = o.publicadoEm;
  }
  if (novos > atual.novos) atual.novos = novos;
  if (sus > atual.susp) atual.susp = sus;
  if (o.nome) atual.nome = o.nome;
  porMun.set(o.codigo, atual);
}

const confirmados = [];
const suspeitos = [];
for (const [codigo, a] of porMun) {
  const off = Number(oficialAno.get(codigo) ?? 0);
  let efetivo = Math.max(a.acum, off + a.novos);
  if (off >= 50 && efetivo > off * 3) {
    console.log(`[teto desvio] ${a.nome}: oficial ${off}, noticiado ${efetivo} — mantém oficial`);
    efetivo = off;
  }
  const acumulado = Number(acumuladoPor.get(codigo) ?? 0);
  if (efetivo > acumulado && acumulado > 0) {
    console.log(`[teto acumulado] ${a.nome}: ${efetivo} passa do acumulado ${acumulado} — mantém oficial`);
    efetivo = off;
  }
  if (efetivo > off) {
    confirmados.push({
      codigo,
      nome: a.nome,
      oficial: off,
      noticiado: efetivo,
      diferenca: efetivo - off,
      fonte: a.fonte,
      publicadoEm: a.publicadoEm,
    });
  }
  if (a.susp > 0) {
    suspeitos.push({
      codigo,
      nome: a.nome,
      oficial: off,
      noticiado: a.susp,
      diferenca: a.susp,
      fonte: a.fonte,
      publicadoEm: a.publicadoEm,
    });
  }
}

const montar = (linhas) => {
  linhas.sort((x, y) => y.diferenca - x.diferenca);
  return {
    total: linhas.reduce((s, l) => s + l.diferenca, 0),
    municipiosComDado: linhas.length,
    atualizadoEm: linhas.reduce(
      (maior, l) => (l.publicadoEm && (!maior || l.publicadoEm > maior) ? l.publicadoEm : maior),
      null,
    ),
    municipios: linhas.slice(0, 12),
  };
};

const noticias = {
  confirmados: montar(confirmados),
  suspeitos: montar(suspeitos),
  estadual: { confirmado: estadual.confirmado, suspeito: estadual.suspeito },
};

/* ---------- 2. Perfil, lendo o Sinan direto (leitura não gasta cota) ---------- */

function sexoDe(v) {
  const s = String(v ?? '').trim();
  return s === '1' ? 'M' : s === '2' ? 'F' : 'NI';
}
function faixaDe(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 120) return 'NI';
  if (n <= 17) return '0-17';
  if (n <= 29) return '18-29';
  if (n <= 39) return '30-39';
  if (n <= 49) return '40-49';
  return '50+';
}

// Cubo completo: municipio|ano|sexo|faixa -> confirmados. O Worker filtra por recorte.
const cubo = new Map();
const API = 'https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox';
let rj = 0;
for (let pagina = 0; pagina < 80; pagina++) {
  const r = await fetch(`${API}?limit=1000&offset=${pagina}&_=${Date.now()}${Math.random()}`, {
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!r.ok) break;
  const corpo = await r.json();
  const lista = corpo.mpox ?? [];
  if (lista.length === 0) break;
  for (const x of lista) {
    if (String(x.co_uf_res) !== '33') continue;
    if (x.classi_fin !== '1') continue;
    rj += 1;
    const periodo = semanaEpidemiologica(String(x.dt_sin_pri ?? x.dt_notific ?? ''));
    if (!periodo) continue;
    const cod6 = String(x.id_mn_resi ?? '').trim();
    if (!cod6) continue;
    for (const chave of [
      `${cod6}|${periodo.ano}|${sexoDe(x.cs_sexo)}|${faixaDe(x.nu_idade_n)}`,
      `*|${periodo.ano}|${sexoDe(x.cs_sexo)}|${faixaDe(x.nu_idade_n)}`,
    ]) {
      cubo.set(chave, (cubo.get(chave) ?? 0) + 1);
    }
  }
  process.stdout.write(`\rpágina ${pagina} · RJ: ${rj}`);
}
console.log(`\nregistros confirmados do RJ lidos: ${rj}`);

const perfil = {};
for (const [chave, casos] of cubo) {
  const [cod, ano, sexo, faixa] = chave.split('|');
  (perfil[`${cod}|${ano}`] ??= { porSexo: {}, porFaixa: {} });
  const p = perfil[`${cod}|${ano}`];
  p.porSexo[sexo] = (p.porSexo[sexo] ?? 0) + casos;
  p.porFaixa[faixa] = (p.porFaixa[faixa] ?? 0) + casos;
}
const paraLista = (obj) =>
  Object.entries(obj).map(([grupo, casos]) => ({ grupo, casos }));
const perfilFinal = {};
for (const [chave, p] of Object.entries(perfil)) {
  perfilFinal[chave] = { porSexo: paraLista(p.porSexo), porFaixa: paraLista(p.porFaixa) };
}

const saida = {
  geradoEm: new Date().toISOString(),
  validoAte: VALIDO_ATE,
  motivo:
    'Complemento manual temporário enquanto a escrita no banco está indisponível; calculado só por leitura, com as mesmas regras da consolidação automática.',
  noticias,
  perfil: perfilFinal,
};

writeFileSync('public/sobrescrito-manual.json', JSON.stringify(saida));
console.log(
  `override gravado: confirmados+${noticias.confirmados.total} suspeitos+${noticias.suspeitos.total} ` +
    `estadual=${estadual.confirmado?.total ?? 0} ` +
    `combinações de perfil=${Object.keys(perfilFinal).length}`,
);
