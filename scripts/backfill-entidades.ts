/**
 * Limpa as entidades HTML que já entraram no banco.
 *
 * O coletor passou a decodificar entidade numérica e nomeada na entrada; as matérias
 * gravadas antes disso guardam o código literal no título (13 de 107 em 26/11) e no
 * trecho (84). Aqui a releitura usa as MESMAS funções da coleta — `limparTextoFeed`
 * (decodifica e remove a marcação escapada) e `chaveTitulo` —, e regrava título,
 * trecho e, quando o título muda, a chave de deduplicação: sem isso a mesma matéria
 * voltaria como nova na próxima rodada, porque a chave nasce do título limpo.
 *
 * Por que script e não migração: os valores dependem do que está gravado, e uma
 * migração com literais ficaria congelada no retrato de hoje — matéria gravada entre a
 * leitura e a aplicação passaria em claro. Script idempotente: uma segunda execução
 * não encontra mais nada sujo e não escreve.
 *
 * Cinco dos 13 títulos sujos são a MESMA matéria de uma linha já gravada limpa (o Bing
 * entrega com entidades, o Google News sem), e é a chave decodificada que prova isso.
 * Nesses casos o resumo legível do duplicado é copiado para o registro que fica e a
 * linha duplicada é apagada — só o que já está no que fica. As decisões de auditoria da
 * linha apagada permanecem: elas guardam o próprio título no campo `dados`.
 *
 * Ensaio por padrão; escreve só com `--aplicar`:
 *   node --experimental-strip-types --experimental-loader ./scripts/resolvedor.mjs \
 *     scripts/backfill-entidades.ts --aplicar
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chaveTitulo, limparTextoFeed } from '../worker/coletor.ts';

interface Linha {
  id: string;
  titulo: string;
  titulo_chave: string;
  trecho: string | null;
}

const WRANGLER_JS = resolve('node_modules/wrangler/bin/wrangler.js');
const APLICAR = process.argv.includes('--aplicar');

function wrangler(args: string[]): string {
  return execFileSync(process.execPath, [WRANGLER_JS, 'd1', 'execute', 'mpox-rj', '--remote', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function selecionar<T>(sql: string): T[] {
  const saida = wrangler(['--json', '--command', sql]);
  const inicio = saida.indexOf('[');
  if (inicio < 0) return [];
  const dados = JSON.parse(saida.slice(inicio)) as { results?: T[] }[];
  return dados[0]?.results ?? [];
}

/** Literal SQL: aspas simples dobradas. */
const literal = (texto: string) => `'${texto.replace(/'/g, "''")}'`;

/**
 * Qual dos dois resumos informa mais. O agregador grava o texto do veículo junto com o
 * link base64, e a versão sem marcação vale mais do que a maior.
 */
function qualidadeDoTrecho(trecho: string | null): number {
  if (!trecho) return -1;
  return (trecho.includes('<') ? 0 : 100_000) + trecho.length;
}

const linhas = selecionar<Linha>(
  `SELECT id, titulo, titulo_chave, trecho FROM ocorrencias
   WHERE titulo LIKE '%&%' OR trecho LIKE '%&%'
   ORDER BY coletado_em`,
);

// O mapa de chaves precisa do banco inteiro: a matéria duplicada pode estar limpa e
// sem entidade nenhuma, e é ela que já ocupa a chave decodificada. O trecho dela vem
// junto, porque é com ele que o resumo do duplicado é comparado antes de sobrescrever.
const todas = selecionar<{ id: string; titulo_chave: string; trecho: string | null }>(
  `SELECT id, titulo_chave, trecho FROM ocorrencias`,
);
const donoDaChave = new Map(todas.map((l) => [l.titulo_chave, l.id]));
const trechoPorId = new Map(todas.map((l) => [l.id, l.trecho]));
/** Resumos que vieram de um duplicado: a linha que fica não pode reescrevê-los. */
const resumoDoDuplicado = new Map<string, string>();
const instrucoes: string[] = [];
const duplicadas: string[] = [];
let atualizadas = 0;

console.log(`linhas com "&" no texto: ${linhas.length}`);

for (const linha of linhas) {
  // As mesmas funções da coleta: decodificar e remover a marcação que o agregador
  // escapou. Só decodificar deixaria o `<a href>` que era para sair.
  const tituloLimpo = limparTextoFeed(linha.titulo ?? '');
  const trechoLimpo = linha.trecho ? limparTextoFeed(linha.trecho) : null;
  const tituloMudou = tituloLimpo !== linha.titulo;
  const trechoMudou = trechoLimpo !== linha.trecho;
  if (!tituloMudou && !trechoMudou) continue;

  const chaveLimpa = tituloMudou ? chaveTitulo(tituloLimpo) : linha.titulo_chave;
  const donoId = donoDaChave.get(chaveLimpa);
  const dono = donoId && donoId !== linha.id ? donoId : undefined;

  if (dono) {
    // Mesma matéria em duas linhas: a chave decodificada é a prova. O resumo legível
    // do duplicado passa para o registro que fica antes de apagar o outro.
    const trechoDoDono = trechoPorId.get(dono) ?? null;
    if (qualidadeDoTrecho(trechoLimpo) > qualidadeDoTrecho(trechoDoDono)) {
      instrucoes.push(
        `UPDATE ocorrencias SET trecho = ${literal(trechoLimpo ?? '')} WHERE id = ${literal(dono)};`,
      );
      trechoPorId.set(dono, trechoLimpo);
      resumoDoDuplicado.set(dono, trechoLimpo ?? '');
    }
    instrucoes.push(
      `DELETE FROM ocorrencias WHERE id = ${literal(linha.id)} AND titulo = ${literal(linha.titulo)};`,
    );
    duplicadas.push(linha.id);
    console.log(`duplicada: ${linha.id} (${linha.titulo_chave}) é a mesma matéria de ${dono} (${chaveLimpa})`);
    continue;
  }

  const campos = [`titulo = ${literal(tituloLimpo)}`];
  if (tituloMudou) campos.push(`titulo_chave = ${literal(chaveLimpa)}`);
  // O resumo desta linha só é reescrito se ele ainda for o dela: quando um duplicado
  // já deixou aqui o resumo dele, este UPDATE não pode desfazer a escolha.
  if (trechoMudou && !resumoDoDuplicado.has(linha.id)) {
    campos.push(`trecho = ${literal(trechoLimpo ?? '')}`);
  }
  instrucoes.push(`UPDATE ocorrencias SET ${campos.join(', ')} WHERE id = ${literal(linha.id)};`);
  // A chave passa a estar ocupada por esta linha: sem isto, duas linhas sujas com
  // codificações diferentes do mesmo título tentariam gravar a mesma chave e o
  // índice único derrubaria o lote no meio.
  donoDaChave.set(chaveLimpa, linha.id);
  trechoPorId.set(linha.id, resumoDoDuplicado.get(linha.id) ?? trechoLimpo);
  atualizadas++;
  if (tituloMudou) console.log(`título: ${linha.id} ${linha.titulo_chave} -> ${chaveLimpa}`);
}

console.log(`títulos atualizados: ${atualizadas}; duplicadas a apagar: ${duplicadas.length}`);
console.log(`instruções SQL: ${instrucoes.length}`);

if (!APLICAR) {
  console.log('\nEnsaio: nada foi escrito. Repita com --aplicar para gravar.');
  process.exit(0);
}

const arquivo = join(tmpdir(), `backfill-entidades-${Date.now()}.sql`);
writeFileSync(arquivo, instrucoes.join('\n') + '\n');
wrangler(['--file', arquivo]);
console.log(`\naplicado a partir de ${arquivo}`);

const restantes = selecionar<{ n: number }>(
  `SELECT COUNT(*) AS n FROM ocorrencias WHERE titulo LIKE '%&#%' OR trecho LIKE '%&#%'`,
);
console.log(`linhas ainda com entidade numérica: ${restantes[0]?.n ?? '?'}`);
