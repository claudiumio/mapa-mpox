/**
 * Preenche a natureza (confirmado / suspeito) das notícias já coletadas.
 *
 * As matérias anteriores à coluna existirem ficaram todas como 'indefinido', e sem
 * isso a camada de suspeitos nasceria vazia mesmo com notícia no banco. Este script
 * relê título e trecho de cada ocorrência, aplica a mesma função que a coleta usa e
 * grava o resultado.
 *
 * Chama o wrangler pelo JS (`node bin/wrangler.js`) em vez do `.cmd`: assim o SQL vai
 * como argumento único, sem shell no meio quebrando o texto em espaços e vírgulas.
 * `--command` e não `--file`, porque com `--file` o wrangler devolve só as
 * estatísticas da execução, não as linhas da consulta.
 *
 * Roda com:
 *   node --experimental-strip-types --experimental-loader ./scripts/resolvedor.mjs \
 *     scripts/backfill-natureza.ts
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { classificarNatureza } from '../worker/coletor.ts';

interface Linha {
  id: string;
  titulo: string;
  trecho: string | null;
  natureza: string;
}

const WRANGLER_JS = resolve('node_modules/wrangler/bin/wrangler.js');

function wrangler(sql: string): string {
  return execFileSync(
    process.execPath,
    [WRANGLER_JS, 'd1', 'execute', 'mpox-rj', '--remote', '--json', '--command', sql],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
}

function linhas(sql: string): Linha[] {
  const saida = wrangler(sql);
  const inicio = saida.indexOf('[');
  if (inicio < 0) return [];
  const dados = JSON.parse(saida.slice(inicio)) as { results?: Linha[] }[];
  return dados[0]?.results ?? [];
}

const todas = linhas(`SELECT id, titulo, trecho, natureza FROM ocorrencias ORDER BY coletado_em`);
console.log(`ocorrências: ${todas.length}`);

const contagem = { confirmado: 0, suspeito: 0, indefinido: 0 };
const atualizacoes: string[] = [];

for (const l of todas) {
  if (!l.id) continue;
  const natureza = classificarNatureza(`${l.titulo ?? ''} ${l.trecho ?? ''}`);
  contagem[natureza] += 1;
  if (natureza !== l.natureza) {
    atualizacoes.push(`UPDATE ocorrencias SET natureza = '${natureza}' WHERE id = '${l.id.replace(/'/g, "''")}'`);
  }
}

console.log(`confirmado: ${contagem.confirmado}`);
console.log(`suspeito: ${contagem.suspeito}`);
console.log(`indefinido: ${contagem.indefinido}`);
console.log(`linhas a atualizar: ${atualizacoes.length}`);

if (atualizacoes.length > 0) {
  const LOTE = 40;
  for (let i = 0; i < atualizacoes.length; i += LOTE) {
    const fatia = atualizacoes.slice(i, i + LOTE);
    wrangler(fatia.join(';\n') + ';');
    console.log(`lote aplicado: ${Math.min(i + LOTE, atualizacoes.length)}/${atualizacoes.length}`);
  }
}

const resumo = wrangler(`SELECT natureza, COUNT(*) AS n FROM ocorrencias GROUP BY natureza`);
const inicio = resumo.indexOf('[');
console.log('depois:', resumo.slice(inicio, inicio + 400).replace(/\s+/g, ' '));
