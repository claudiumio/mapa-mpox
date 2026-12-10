/**
 * Prova o que o card de Confiança seleciona a partir da resposta de /api/decisions.
 *
 * Roda com:  node --experimental-strip-types --experimental-loader ./scripts/resolvedor.mjs scripts/verificar-confianca.ts
 *
 * O caso que importa é o da CLA-47: a segunda opinião de uma decisão antiga chega na
 * lista depois das seis recentes e, sem esta seleção, nunca aparecia na tela.
 */
import assert from 'node:assert/strict';
import { JANELA_TRILHA, selecionarTrilha } from '../src/confianca.ts';

// O contrato da janela é 6 decisões recentes. Se alguém mudar o número, o teste cai.
assert.equal(JANELA_TRILHA, 6, 'a janela do card é de 6 decisões recentes');

const decisao = (id: number, extras: { municipio?: string; revisao?: boolean; escopo?: string } = {}) => ({
  id,
  escopo: extras.escopo ?? 'ocorrencia',
  dados: { municipioCodigo: extras.municipio ?? '3304557' },
  ...(extras.revisao ? { revisao: { veredito: 'revisar' } } : {}),
});

// A lista vem como a API devolve: coleta, auditoria e então as ocorrências por id desc,
// com as antigas em revisão no fim.
const itens = [
  decisao(0, { escopo: 'coleta' }),
  decisao(0, { escopo: 'auditoria' }),
  ...[500, 499, 498, 497, 496, 495, 494, 493, 492, 491].map((id) => decisao(id)),
  decisao(322, { revisao: true }),
  decisao(117, { revisao: true }),
  decisao(63, { revisao: true }),
  decisao(40),
];

const semFoco = selecionarTrilha(itens, null);
assert.deepEqual(
  semFoco.map((d) => d.id),
  [500, 499, 498, 497, 496, 495, 322, 117, 63],
  `a janela recente deve manter ordem e corte, com as revisões antigas depois: ${semFoco.map((d) => d.id)}`,
);
assert.equal(semFoco.filter((d) => d.escopo !== 'ocorrencia').length, 0, 'coleta e auditoria não entram na trilha');
assert.equal(
  semFoco.filter((d) => Boolean(d.revisao)).length,
  3,
  'toda decisão com segunda opinião anexada precisa aparecer',
);
assert.equal(semFoco.at(-1)?.id, 63, 'decisão antiga sem segunda opinião não entra');
assert.equal(new Set(semFoco.map((d) => d.id)).size, semFoco.length, 'sem repetição de decisão');

// Filtro de município continua valendo, inclusive para as antigas.
const deOutroMunicipio = [...itens, decisao(20, { revisao: true, municipio: '3303302' })];
const soNiteroi = selecionarTrilha(deOutroMunicipio, '3303302');
assert.deepEqual(soNiteroi.map((d) => d.id), [20], `filtro de município deve valer: ${soNiteroi.map((d) => d.id)}`);

// Caso real de produção em 09/12: 5 decisões vigentes em revisar, todas com segunda
// opinião, todas precisam aparecer — inclusive a quinta, que o teto de 4 deixava fora.
const reais = [
  decisao(700),
  decisao(699),
  ...[322, 297, 117, 65, 63].map((id) => decisao(id, { revisao: true })),
];
const comReais = selecionarTrilha(reais, null);
assert.deepEqual(
  comReais.map((d) => d.id),
  [700, 699, 322, 297, 117, 65, 63],
  `as 5 segundas opiniões de produção precisam estar todas: ${comReais.map((d) => d.id)}`,
);

// Nenhuma segunda opinião fica de fora, qualquer que seja o tamanho da fila.
const doze = [
  decisao(900),
  decisao(899),
  ...Array.from({ length: 12 }, (_, i) => decisao(100 - i, { revisao: true })),
];
const comDoze = selecionarTrilha(doze, null);
assert.equal(
  comDoze.filter((d) => Boolean(d.revisao)).length,
  12,
  'toda decisão com segunda opinião entra, sem teto próprio na tela',
);
assert.deepEqual(
  comDoze.slice(0, 2).map((d) => d.id),
  [900, 899],
  'as recentes continuam na frente',
);
const janelaMenor = selecionarTrilha(doze, null, 2);
assert.equal(janelaMenor.length, 2 + 12, 'nenhuma segunda opinião pode desaparecer com a janela menor');
assert.equal(
  janelaMenor.filter((d) => Boolean(d.revisao)).length,
  12,
  'o número de segundas opiniões não depende da janela',
);

console.log(
  `OK: janela de ${JANELA_TRILHA} decisões recentes mais todas as decisões com segunda opinião, filtro de município intacto e ordem preservada.`,
);
