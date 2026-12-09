/**
 * Prova o que o card de Confiança seleciona a partir da resposta de /api/decisions.
 *
 * Roda com:  node --experimental-strip-types --experimental-loader ./scripts/resolvedor.mjs scripts/verificar-confianca.ts
 *
 * O caso que importa é o da CLA-47: a segunda opinião de uma decisão antiga chega na
 * lista depois das seis recentes e, sem esta seleção, nunca aparecia na tela.
 */
import assert from 'node:assert/strict';
import { EXTRAS_TRILHA, JANELA_TRILHA, selecionarTrilha } from '../src/confianca.ts';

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

// Teto: com mais antigas em revisão do que o extra, o card não cresce além do limite.
const muitas = [decisao(900), decisao(899), ...Array.from({ length: 12 }, (_, i) => decisao(100 - i, { revisao: true }))];
assert.equal(
  selecionarTrilha(muitas, null).length,
  JANELA_TRILHA + EXTRAS_TRILHA,
  'o card não pode crescer sem teto',
);
assert.equal(
  selecionarTrilha(muitas, null, JANELA_TRILHA, 0).length,
  JANELA_TRILHA,
  'sem extras, volta ao corte original',
);

console.log(
  `OK: janela de ${JANELA_TRILHA} decisões mais até ${EXTRAS_TRILHA} com segunda opinião, filtro de município intacto e ordem preservada.`,
);
