import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { estadoBlocoIndicadores, PAGINAS_DA_VARREDURA } from '../src/ses.ts';

const progresso = (pagina: number, paginasAprox = 76) => ({
  pagina,
  paginasAprox,
  atualizadoEm: '2026-11-29T00:05:37Z',
});

assert.deepEqual(estadoBlocoIndicadores(null, null, false), { tipo: 'sem-publicacao' });
assert.deepEqual(estadoBlocoIndicadores(undefined, undefined, false), { tipo: 'sem-publicacao' });

assert.deepEqual(estadoBlocoIndicadores(null, progresso(28), false), {
  tipo: 'varredura',
  pagina: 29,
  paginas: 76,
});

assert.deepEqual(estadoBlocoIndicadores(null, progresso(0, 0), false), {
  tipo: 'varredura',
  pagina: 1,
  paginas: PAGINAS_DA_VARREDURA,
});

assert.deepEqual(estadoBlocoIndicadores(null, progresso(128, 76), false), {
  tipo: 'varredura',
  pagina: 76,
  paginas: 76,
});

const estadoVazio = {
  confirmados: 450,
  provaveis: 13,
  notificacoes: 1710,
  descartados: 606,
  semClassificacao: 641,
  obitos: 1,
  hospitalizados: 44,
  emUti: 6,
  encerrados: 400,
  encerrados60d: 398,
  semEncerramento: 2,
  registrosNacionais: 74000,
  comLacunas: 0,
  concluidaEm: '2026-11-29T00:05:37Z',
};
assert.deepEqual(estadoBlocoIndicadores(estadoVazio, null, false), { tipo: 'dados' });

assert.deepEqual(estadoBlocoIndicadores(null, null, true), { tipo: 'dados' });

const fonte = readFileSync(fileURLToPath(new URL('../src/components/Indicadores.tsx', import.meta.url)), 'utf8');
const componente = fonte.slice(fonte.indexOf('export default function Indicadores'));
assert.equal(
  /return\s+null/.test(componente),
  false,
  'Indicadores voltou a sumir com a seção inteira: o bloco tem de renderizar e dizer por que está vazio',
);
assert.match(componente, /situacao\.tipo !== 'dados'/, 'o estado vazio perdeu a linha que explica a ausência');

console.log('OK: o bloco de indicadores aparece e explica a ausência em todos os estados do dado.');
