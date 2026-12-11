export type Idioma = 'pt-BR' | 'en';

/**
 * Idioma da primeira visita. Escolha gravada vence sempre; sem escolha, decide a
 * primeira língua do navegador: português abre em pt-BR, qualquer outra em inglês.
 */
export function idiomaInicial(salvo: string | null, linguagens: readonly string[]): Idioma {
  if (salvo === 'pt-BR' || salvo === 'en') return salvo;
  return /^pt(-|$)/i.test(linguagens[0] ?? '') ? 'pt-BR' : 'en';
}
