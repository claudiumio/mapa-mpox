/**
 * Resolvedor mínimo para os testes rodarem direto no Node.
 *
 * O código do Worker importa sem extensão (`from './sinan'`), porque quem monta o
 * bundle é o wrangler. O Node ESM exige a extensão, então este hook tenta as
 * terminações usadas no projeto antes de desistir.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const EXTENSOES = ['.ts', '.tsx', '.mts', '.js', '/index.ts'];

export async function resolve(especificador, contexto, proximo) {
  const relativo = especificador.startsWith('./') || especificador.startsWith('../');
  const temExtensao = /\.(ts|tsx|mts|js|mjs|json)$/.test(especificador);

  if (relativo && !temExtensao && contexto.parentURL) {
    for (const extensao of EXTENSOES) {
      const candidato = new URL(especificador + extensao, contexto.parentURL);
      if (existsSync(fileURLToPath(candidato))) {
        return proximo(especificador + extensao, contexto);
      }
    }
  }

  return proximo(especificador, contexto);
}
