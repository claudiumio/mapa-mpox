/**
 * Confere a regra de semana epidemiológica contra as datas publicadas pelo Sinan.
 *
 * Roda com:  pnpm test:semana
 * (equivale a: node --experimental-strip-types scripts/verificar-semana.ts)
 *
 * O teste não repete a fórmula: ele verifica, para cada semana do calendário
 * oficial, que todos os sete dias daquele intervalo retornam exatamente aquela
 * semana e que o intervalo reconstruído bate com as datas publicadas. Se a regra
 * voltar a ser ISO (segunda-feira), isto quebra em 2026, onde a SE 1 começa em 04/01.
 */
import { CALENDARIO_OFICIAL } from './tabela-oficial.ts';
import { intervaloDaSemana, semanaEpidemiologica } from '../worker/semana.ts';

function paraIso(dataBr: string): string {
  const [dia, mes, ano] = dataBr.split('/');
  return `${ano}-${mes}-${dia}`;
}

function somarDia(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

let diasConferidos = 0;
const falhas: string[] = [];

for (const oficial of CALENDARIO_OFICIAL) {
  const inicio = paraIso(oficial.inicio);
  const fim = paraIso(oficial.fim);

  const calculado = intervaloDaSemana(oficial.ano, oficial.semana);
  if (calculado.inicio !== inicio || calculado.fim !== fim) {
    falhas.push(
      `intervalo SE ${oficial.semana}/${oficial.ano}: esperado ${inicio}..${fim}, veio ${calculado.inicio}..${calculado.fim}`,
    );
  }

  // Um intervalo oficial tem sempre sete dias.
  if (somarDia(inicio, 6) !== fim) {
    falhas.push(`calendário oficial inconsistente em SE ${oficial.semana}/${oficial.ano}`);
  }

  for (let i = 0; i < 7; i++) {
    const dia = somarDia(inicio, i);
    const obtida = semanaEpidemiologica(dia);
    diasConferidos += 1;
    if (!obtida || obtida.ano !== oficial.ano || obtida.semana !== oficial.semana) {
      falhas.push(
        `${dia} deveria ser SE ${oficial.semana}/${oficial.ano}, veio ${obtida ? `SE ${obtida.semana}/${obtida.ano}` : 'null'}`,
      );
    }
  }
}

// Casos que distinguem a regra brasileira da ISO 8601.
const casosCriticos: { data: string; semana: number; ano: number; porque: string }[] = [
  { data: '2025-12-29', semana: 53, ano: 2025, porque: 'a virada pertence à SE 53 de 2025, não à SE 1 de 2026' },
  { data: '2026-01-01', semana: 53, ano: 2025, porque: 'feriado ainda na última semana do ano anterior' },
  { data: '2026-01-04', semana: 1, ano: 2026, porque: 'primeiro dia da SE 1 de 2026' },
  { data: '2026-01-10', semana: 1, ano: 2026, porque: 'sábado fecha a SE 1, não abre a seguinte' },
  { data: '2026-01-11', semana: 2, ano: 2026, porque: 'domingo abre a SE 2' },
  { data: '2026-11-22', semana: 47, ano: 2026, porque: 'domingo que abre a SE 47' },
  { data: '2026-11-28', semana: 47, ano: 2026, porque: 'sábado que fecha a SE 47' },
  { data: '2026-12-20', semana: 51, ano: 2026, porque: 'primeiro dia da SE 51' },
];

for (const caso of casosCriticos) {
  const obtida = semanaEpidemiologica(caso.data);
  if (!obtida || obtida.ano !== caso.ano || obtida.semana !== caso.semana) {
    falhas.push(
      `${caso.data} deveria ser SE ${caso.semana}/${caso.ano} (${caso.porque}), veio ${obtida ? `SE ${obtida.semana}/${obtida.ano}` : 'null'}`,
    );
  }
}

console.log(`semanas conferidas: ${CALENDARIO_OFICIAL.length}`);
console.log(`dias conferidos: ${diasConferidos}`);
console.log(`casos críticos: ${casosCriticos.length}`);

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas.slice(0, 12)) console.error('  ' + f);
  if (falhas.length > 12) console.error(`  ... e mais ${falhas.length - 12}`);
  process.exit(1);
}

console.log('\nOK: todos os dias caem na semana epidemiológica que o Sinan publica.');
