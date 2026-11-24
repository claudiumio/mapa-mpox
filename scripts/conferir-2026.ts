/**
 * Confere os casos por semana epidemiológica de 2026 por um caminho independente do
 * código do painel.
 *
 * Método: monta um mapa data → semana a partir das datas publicadas pelo Sinan (uma
 * linha por semana, sete dias cada) e conta os casos lidos direto da API, comparando
 * com o que o painel está servindo. Se a regra de semana estiver errada em algum dia,
 * ou se a agregação perder registros, os dois números divergem.
 *
 * Roda com: node --experimental-strip-types scripts/conferir-2026.ts
 */
import { CALENDARIO_OFICIAL } from './tabela-oficial.ts';

const ANO = Number(process.argv[2] ?? 2026);
const BASE = process.argv[3] ?? 'https://mpox.aeglelabs.dev';
const API = 'https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox';

function somarDia(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const paraIso = (br: string) => {
  const [dia, mes, ano] = br.split('/');
  return `${ano}-${mes}-${dia}`;
};

// Mapa data → semana, direto das datas oficiais. Nenhuma aritmética de semana aqui.
const semanaPorData = new Map<string, number>();
for (const linha of CALENDARIO_OFICIAL) {
  if (linha.ano !== ANO) continue;
  const inicio = paraIso(linha.inicio);
  for (let i = 0; i < 7; i++) semanaPorData.set(somarDia(inicio, i), linha.semana);
}

console.log(`calendário oficial de ${ANO}: ${semanaPorData.size} dias mapeados`);

interface Registro {
  co_uf_res?: string;
  classi_fin?: string;
  dt_sin_pri?: string;
  dt_notific?: string;
}

const contagem = new Map<number, number>();
let rj = 0;
let confirmados = 0;
let semData = 0;
let foraDoCalendario = 0;
const datasFora = new Set<string>();

for (let pagina = 0; pagina < 80; pagina++) {
  const url = `${API}?limit=1000&offset=${pagina}&_=${Date.now()}${Math.random()}`;
  const r = await fetch(url, { headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } });
  if (!r.ok) {
    console.error(`página ${pagina}: HTTP ${r.status}`);
    break;
  }
  const corpo = (await r.json()) as { mpox?: Registro[] };
  const lista = corpo.mpox ?? [];
  if (lista.length === 0) break;

  for (const reg of lista) {
    if (String(reg.co_uf_res) !== '33') continue;
    rj += 1;
    if (reg.classi_fin !== '1') continue;
    confirmados += 1;

    const data = String(reg.dt_sin_pri ?? '').slice(0, 10);
    if (!data) {
      semData += 1;
      continue;
    }
    const semana = semanaPorData.get(data);
    if (!semana) {
      foraDoCalendario += 1;
      datasFora.add(data.slice(0, 7));
      continue;
    }
    contagem.set(semana, (contagem.get(semana) ?? 0) + 1);
  }
}

console.log(`registros do RJ: ${rj} · confirmados: ${confirmados}`);
console.log(`confirmados sem data: ${semData}`);
console.log(`confirmados fora do calendário de ${ANO}: ${foraDoCalendario}`, [...datasFora].slice(0, 6).join(' '));

// O que o painel está servindo.
const painel = (await (await fetch(`${BASE}/api/painel?_=${Date.now()}`)).json()) as {
  serie: { ano: number; semana: number; confirmados: number }[];
};
const doPainel = new Map<number, number>();
for (const p of painel.serie) {
  if (p.ano === ANO) doPainel.set(p.semana, p.confirmados);
}

const semanas = [...new Set([...contagem.keys(), ...doPainel.keys()])].sort((a, b) => a - b);
let divergentes = 0;
const linhas: string[] = [];

for (const s of semanas) {
  const direto = contagem.get(s) ?? 0;
  const servido = doPainel.get(s) ?? 0;
  const marca = direto === servido ? '  ' : ' X';
  if (direto !== servido) divergentes += 1;
  linhas.push(`${marca} SE ${String(s).padStart(2, '0')} · direto ${String(direto).padStart(3)} · painel ${String(servido).padStart(3)}`);
}

const totalDireto = [...contagem.values()].reduce((a, b) => a + b, 0);
const totalPainel = [...doPainel.values()].reduce((a, b) => a + b, 0);

console.log('\n' + linhas.join('\n'));
console.log(`\ntotal direto ${totalDireto} · total no painel ${totalPainel} · semanas divergentes ${divergentes}`);

if (divergentes > 0 || totalDireto !== totalPainel) {
  console.error('\nFALHOU: a série do painel não reproduz a contagem direta do calendário oficial.');
  process.exit(1);
}

console.log('\nOK: a série do painel reproduz, semana a semana, a contagem feita pelas datas oficiais.');
