import assert from 'node:assert/strict';
import { desdeQuando, formatarData, formatarDataHora } from '../src/format.ts';

assert.equal(formatarData('2026-11-26'), '26/11/2026');
assert.equal(formatarData('2026-11-26', 'en'), '26 Nov 2026');
assert.equal(formatarData(null, 'en'), '—');
assert.equal(formatarDataHora('2026-11-26T14:30:00Z', 'en').includes('26/11/2026'), false);
assert.match(desdeQuando(new Date(Date.now() - 2 * 86400000).toISOString(), 'en'), /^2 days ago$/);
assert.match(desdeQuando(new Date(Date.now() - 2 * 86400000).toISOString()), /^há 2 dias$/);

console.log('OK: datas, horas e idades relativas seguem o idioma ativo.');
