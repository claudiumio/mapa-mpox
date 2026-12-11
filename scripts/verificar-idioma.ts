import assert from 'node:assert/strict';
import { desdeQuando, formatarData, formatarDataHora } from '../src/format.ts';
import { idiomaInicial } from '../src/idioma-inicial.ts';

assert.equal(formatarData('2026-11-26'), '26/11/2026');
assert.equal(formatarData('2026-11-26', 'en'), '26 Nov 2026');
assert.equal(formatarData(null, 'en'), '—');
assert.equal(formatarDataHora('2026-11-26T14:30:00Z', 'en').includes('26/11/2026'), false);
assert.match(desdeQuando(new Date(Date.now() - 2 * 86400000).toISOString(), 'en'), /^2 days ago$/);
assert.match(desdeQuando(new Date(Date.now() - 2 * 86400000).toISOString()), /^há 2 dias$/);

assert.equal(idiomaInicial(null, ['pt-BR', 'en-US', 'es']), 'pt-BR', 'sem escolha e navegador pt abre em pt-BR');
assert.equal(idiomaInicial(null, ['pt-PT']), 'pt-BR', 'variante de português abre em pt-BR');
assert.equal(idiomaInicial(null, ['en-US', 'pt-BR']), 'en', 'sem escolha e navegador en abre em en');
assert.equal(idiomaInicial(null, []), 'en', 'navegador sem língua declarada abre em en');
assert.equal(idiomaInicial('pt-BR', ['en-US']), 'pt-BR', 'escolha gravada pt vence o navegador en');
assert.equal(idiomaInicial('en', ['pt-BR']), 'en', 'escolha gravada en vence o navegador pt');

console.log('OK: idioma inicial segue o navegador na primeira visita, escolha gravada vence, e datas e idades relativas seguem o idioma ativo.');
