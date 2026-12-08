/**
 * Prova que o link da matéria só chega ao `<a href>` como http(s).
 *
 * Roda com:  pnpm test:url-externa
 *
 * O feed é conteúdo de terceiro: um `javascript:` no campo `link` vira href no
 * domínio do painel no clique. O caso veio do #33, e o teste chama `urlExterna`
 * pela porta de entrada, não a regex por dentro.
 */
import assert from 'node:assert/strict';
import { urlExterna } from '../src/texto.ts';

assert.equal(urlExterna('https://exemplo.test/materia?id=7'), 'https://exemplo.test/materia?id=7');
assert.equal(urlExterna(' http://exemplo.test/nota '), 'http://exemplo.test/nota');
assert.equal(urlExterna('javascript:alert(1)'), null);
assert.equal(urlExterna('news.google.com/rss/articles/CBMi'), null);
assert.equal(urlExterna(null), null);

console.log('OK: urlExterna devolve http(s) inteiro e null para esquema ou texto inválido.');
