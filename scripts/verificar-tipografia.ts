import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * O piso tipográfico mora num lugar só.
 *
 * O 12px já esteve repetido em cada regra que precisava dele, e uma regra nova
 * nascia com 11px sem ninguém notar. Aqui o piso é lido do token e o literal é
 * proibido, para a próxima regra não poder divergir em silêncio.
 */
const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8');

const definicoes = css.match(/--texto-min:\s*([^;]+);/g) ?? [];
assert.equal(definicoes.length, 1, 'o --texto-min tem de ser definido uma vez só');
assert.match(definicoes[0], /--texto-min:\s*12px;/, 'o piso declarado é 12px');

const literais = css.match(/font-size:\s*12px/g) ?? [];
assert.equal(literais.length, 0, 'nenhuma regra pode fixar 12px no lugar do token');

const usos = css.match(/font-size:\s*var\(--texto-min\)/g) ?? [];
assert.ok(usos.length >= 60, `esperado o token em pelo menos 60 regras, achei ${usos.length}`);

/**
 * Dentro do SVG o texto é medido em unidades do viewBox, não em pixels. O corpo
 * precisa da compensação da escala, senão o piso não vale na tela: a 720px de
 * largura a escala é 0,72 e um corpo de 12 unidades renderiza 8,6px.
 */
const corpoBpmn = css.match(/--bpmn-texto:\s*([\d.]+)px;/);
assert.ok(corpoBpmn, 'o corpo do texto do BPMN precisa de token próprio');
const corpo = Number(corpoBpmn[1]);
assert.ok(corpo * 0.72 >= 12, `o corpo do BPMN renderiza ${(corpo * 0.72).toFixed(2)}px a 720px, abaixo do piso`);

const regrasBpmn = css.match(/font-size:\s*var\(--bpmn-texto\)/g) ?? [];
assert.equal(regrasBpmn.length, 4, `as quatro regras de texto do BPMN usam o corpo compensado, achei ${regrasBpmn.length}`);

/**
 * O avanço de linha dentro do viewBox existe para as linhas não encostarem. Se
 * alguém mexer no corpo sem mexer no avanço, a entrelinha aperta de novo.
 */
const avanco = readFileSync(fileURLToPath(new URL('../src/components/bpmn.tsx', import.meta.url)), 'utf8').match(
  /const AVANCO = ([\d.]+);/,
);
assert.ok(avanco, 'o avanço de linha do BPMN tem de ser uma constante nomeada');
assert.ok(
  Number(avanco[1]) >= corpo * 1.2,
  `avanço de ${avanco[1]} para corpo de ${corpo} aperta a entrelinha (mínimo 1,2 vez o corpo)`,
);

console.log(
  `OK: piso de 12px num token só, ${usos.length} regras usando o token, corpo do BPMN em ${corpo} unidades (${(corpo * 0.72).toFixed(2)}px na largura mínima) e avanço de ${avanco[1]}.`,
);
