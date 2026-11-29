import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cabecalhos = readFileSync(fileURLToPath(new URL('../public/_headers', import.meta.url)), 'utf8');
const linha = cabecalhos.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
assert.ok(linha, 'o _headers perdeu a Content-Security-Policy');

const diretivas = new Map(
  linha[1].split(';').map((d) => {
    const [nome, ...valores] = d.trim().split(/\s+/);
    return [nome, valores];
  }),
);

const script = diretivas.get('script-src') ?? [];
assert.deepEqual(
  script,
  ['\'self\'', 'https://static.cloudflareinsights.com'],
  'script-src tem de ficar fechado para todo o resto: só o beacon do Web Analytics entra',
);
assert.equal(script.includes('\'unsafe-inline\''), false, 'unsafe-inline em script-src abre a página inteira');
assert.equal(script.some((v) => v.includes('*')), false, 'curinga em script-src aceita qualquer subdomínio');

const connect = diretivas.get('connect-src') ?? [];
assert.deepEqual(connect, ['\'self\'', 'https://cloudflareinsights.com'], 'connect-src só abre o host da medição');

assert.deepEqual(diretivas.get('default-src'), ['\'self\'']);
assert.deepEqual(diretivas.get('object-src'), ['\'none\'']);
assert.deepEqual(diretivas.get('base-uri'), ['\'none\'']);
assert.deepEqual(diretivas.get('frame-ancestors'), ['\'none\'']);

console.log('OK: o CSP abre duas exceções nomeadas para o beacon e mantém o resto fechado.');
