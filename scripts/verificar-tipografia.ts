import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * O piso tipográfico mora num lugar só.
 *
 * O 12px já esteve repetido em cada regra que precisava dele, e uma regra nova
 * nascia com 11px sem ninguém notar. Aqui a lista de corpos é fechada: cada
 * `font-size` do styles.css é um dos dois tokens, um valor declarado em CORPOS,
 * ou uma das três exceções, e a exceção só vale no bloco dela. Um valor novo,
 * para cima ou para baixo, reprova e obriga quem mexeu a declarar o corpo aqui.
 *
 * Onde este portão termina: ele lê o styles.css e mais nada. `fontSize` inline
 * em componente TSX fica fora do alcance, e não se cobre isso varrendo pixel no
 * TSX. Dentro do SVG o texto é medido em unidade do viewBox, não em pixel, e uma
 * varredura de `12px` ali reprovaria o bpmn.tsx com razão de ser: os 16,7
 * unidades dele são os 12px do piso na tela, o que este arquivo confere pelo
 * `--bpmn-texto` e pela escala do diagrama.
 */
const ler = (caminho: string) => readFileSync(fileURLToPath(new URL(caminho, import.meta.url)), 'utf8');

const css = ler('../src/styles.css');
const fonteBpmn = ler('../src/components/bpmn.tsx');

const PISO = 12;

/** Corpos literais admitidos, todos em ou acima do piso. */
const CORPOS = new Set([
  '12.5px',
  '13px',
  '13.5px',
  '14px',
  '14.5px',
  '15px',
  '16px',
  '17px',
  '17.5px',
  '18px',
  '19px',
  '20px',
  '21px',
  '22px',
  '23px',
  '24px',
  '26px',
  '27px',
  '31px',
  '36px',
  '38px',
  '46px',
  '52px',
]);

/**
 * As três únicas regras que podem ficar abaixo do piso, cada uma presa ao
 * seletor e ao valor dela. O par é o que vale: o mesmo 10px numa regra de prosa
 * reprova.
 *
 * A marca e a etiqueta de abertura são texto de ornamento, lido depois do
 * título. A atribuição do Leaflet é controle de terceiro, e o texto dela não é
 * nosso. Nenhuma das três é prosa que alguém leia em sequência.
 */
const EXCECOES: Record<string, string> = {
  '.site-marca-nome span': '8.5px',
  '.abertura-etiqueta': '10.5px',
  '.mapa-container .leaflet-control-attribution': '10px',
};

/**
 * Regras do CSS com o seletor e o corpo. Um bloco dentro de `@media` também casa,
 * porque o corpo de um at-rule contém chaves e não entra no padrão: o que sobra
 * é a regra interna com o seletor dela.
 */
const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, '');

const regras = [...semComentario.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  seletor: m[1].trim(),
  corpo: m[2],
}));

const seletores = (regra: string) => regra.split(',').map((s) => s.trim());

const definicoes = css.match(/--texto-min:\s*([^;]+);/g) ?? [];
assert.equal(definicoes.length, 1, 'o --texto-min tem de ser definido uma vez só');
assert.match(definicoes[0], /--texto-min:\s*12px;/, 'o piso declarado é 12px');

let declaracoes = 0;
const fora: string[] = [];
for (const { seletor, corpo } of regras) {
  for (const encontrada of corpo.matchAll(/font-size:\s*([^;}]+)/g)) {
    const valor = encontrada[1].trim();
    declaracoes += 1;
    if (/var\(--(texto-min|bpmn-texto)\)/.test(valor)) continue;
    if (CORPOS.has(valor)) continue;
    const excecaoDoPar = Object.entries(EXCECOES).some(
      ([nome, esperado]) => esperado === valor && seletores(seletor).includes(nome),
    );
    if (excecaoDoPar) continue;
    fora.push(`${seletor} { font-size: ${valor} }`);
  }
}

const globais = (css.match(/font-size:\s*[^;}]+/g) ?? []).length;
assert.equal(declaracoes, globais, `a varredura por bloco achou ${declaracoes} declarações e o CSS tem ${globais}`);

assert.deepEqual(
  fora,
  [],
  `corpo fora da lista fechada: ${fora.join(' | ')} — use um token ou declare o valor em CORPOS`,
);

for (const valor of CORPOS) {
  assert.ok(parseFloat(valor) >= PISO, `CORPOS não pode listar ${valor}, abaixo do piso de ${PISO}px`);
}

/**
 * A conferência reversa: cada exceção tem de continuar existindo no bloco dela.
 * Sem isso, tirar a regra do CSS deixaria uma exceção fantasma autorizando o
 * valor em outro lugar.
 *
 * Contam só os blocos daquele seletor que declaram corpo. O CSS divide o mesmo
 * seletor em mais de um bloco o tempo todo, e um bloco sem `font-size` não diz
 * nada sobre o corpo. Mas todo bloco que declara corpo tem de carregar o valor
 * da exceção: um segundo bloco com outro corpo vence a cascata e reprova.
 */
for (const [seletor, valor] of Object.entries(EXCECOES)) {
  assert.ok(parseFloat(valor) < PISO, `${seletor} está em ${valor}, que não é exceção ao piso`);
  const declarantes = regras
    .filter((r) => seletores(r.seletor).includes(seletor))
    .map((r) => [...r.corpo.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim()))
    .filter((valores) => valores.length > 0);
  assert.ok(declarantes.length > 0, `a exceção ${seletor} desapareceu do CSS`);
  for (const valores of declarantes) {
    for (const corpo of valores) {
      assert.equal(
        corpo,
        valor,
        `${seletor} declara ${corpo} onde a exceção é ${valor}; se a exceção acabou, tire-a de EXCECOES`,
      );
    }
  }
}

const usos = css.match(/font-size:\s*var\(--texto-min\)/g) ?? [];
assert.ok(usos.length >= 60, `esperado o token em pelo menos 60 regras, achei ${usos.length}`);

/**
 * Dentro do SVG o texto é medido em unidades do viewBox, não em pixels. O corpo
 * precisa da compensação da escala, senão o piso não vale na tela. A escala não
 * é número solto: sai da largura mínima declarada no CSS e do viewBox declarado
 * no componente. Mudar qualquer um dos dois move a escala, e este teste reprova
 * se o corpo deixar de dar o piso.
 */
const corpoBpmn = css.match(/--bpmn-texto:\s*([\d.]+)px;/);
assert.ok(corpoBpmn, 'o corpo do texto do BPMN precisa de token próprio');
const corpo = Number(corpoBpmn[1]);

const rolagem = regras.find((r) => r.seletor === '.bpmn-rolagem svg');
assert.ok(rolagem, '.bpmn-rolagem svg é quem garante a largura mínima do diagrama');
const minWidth = /min-width:\s*(\d+)px/.exec(rolagem.corpo);
assert.ok(minWidth, '.bpmn-rolagem svg precisa declarar min-width em px');

const viewBox = /viewBox=\{`0 0 (\d+) \$\{altura\}`\}/.exec(fonteBpmn);
assert.ok(viewBox, 'o viewBox do diagrama precisa estar declarado no componente, com a largura em unidades');

const larguraMinima = Number(minWidth[1]);
const unidades = Number(viewBox[1]);
const escala = larguraMinima / unidades;
assert.ok(escala > 0 && escala <= 1, `escala de ${escala.toFixed(3)} não fecha entre ${larguraMinima}px e ${unidades} unidades`);
assert.ok(
  corpo * escala >= PISO,
  `o corpo do BPMN renderiza ${(corpo * escala).toFixed(2)}px na largura mínima de ${larguraMinima}px, abaixo do piso de ${PISO}px`,
);

const regrasBpmn = css.match(/font-size:\s*var\(--bpmn-texto\)/g) ?? [];
assert.equal(regrasBpmn.length, 4, `as quatro regras de texto do BPMN usam o corpo compensado, achei ${regrasBpmn.length}`);

/**
 * O avanço de linha dentro do viewBox existe para as linhas não encostarem. Se
 * alguém mexer no corpo sem mexer no avanço, a entrelinha aperta de novo.
 */
const avanco = fonteBpmn.match(/const AVANCO = ([\d.]+);/);
assert.ok(avanco, 'o avanço de linha do BPMN tem de ser uma constante nomeada');
assert.ok(
  Number(avanco[1]) >= corpo * 1.2,
  `avanço de ${avanco[1]} para corpo de ${corpo} aperta a entrelinha (mínimo 1,2 vez o corpo)`,
);

console.log(
  `OK: piso de ${PISO}px num token só, ${usos.length} regras usando o token, ` +
    `${CORPOS.size + Object.keys(EXCECOES).length} corpos na lista fechada, ` +
    `BPMN em ${corpo} unidades (${(corpo * escala).toFixed(2)}px a ${larguraMinima}px, escala ${escala.toFixed(2)}) ` +
    `e avanço de ${avanco[1]}.`,
);
