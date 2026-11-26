/**
 * Entidades HTML de feeds.
 *
 * Os agregadores entregam título e resumo com entidades: o Google News usa as
 * numéricas (`&#231;`, `&#xE7;`) e as latinas nomeadas, o Bing e os feeds diretos
 * variam. Sem decodificar na entrada, o código literal entra no banco e aparece na
 * tela — foi o caso real de "Refor&#231;o e preven&#231;&#227;o: Rio de Janeiro
 * recebe novas doses".
 *
 * Uma tabela só, usada pelo coletor e pelo front. As numéricas cobrem o que os
 * feeds de fato emitem; as nomeadas são as latinas e as tipográficas que aparecem
 * em texto jornalístico. Entidade desconhecida fica como veio: inventar um
 * caractere seria pior do que mostrar o código.
 */

const NOMEADAS: Record<string, string> = {
  // Marcação.
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  // Latinas minúsculas.
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  ccedil: 'ç',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  iacute: 'í',
  icirc: 'î',
  ntilde: 'ñ',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  uuml: 'ü',
  // Latinas maiúsculas.
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Ccedil: 'Ç',
  Eacute: 'É',
  Ecirc: 'Ê',
  Iacute: 'Í',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Uacute: 'Ú',
  // Tipográficas.
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  middot: '·',
  bull: '•',
  deg: '°',
  ordf: 'ª',
  ordm: 'º',
  euro: '€',
};

/** Entidade do texto: nome (`&ccedil;`), decimal (`&#231;`) ou hexadecimal (`&#xE7;`). */
const ENTIDADE = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/g;

export function decodificarEntidades(texto: string): string {
  // Sem "&" não há o que decodificar, e a maioria dos textos não tem.
  if (!texto.includes('&')) return texto;

  return texto.replace(ENTIDADE, (original, decimal?: string, hexa?: string, nome?: string) => {
    if (nome !== undefined) {
      // `in`, e não a leitura direta: o nome aceito é qualquer palavra, e
      // `&constructor;` acharia um membro herdado de Object.prototype e gravaria o
      // código-fonte da função no título.
      return Object.hasOwn(NOMEADAS, nome) ? NOMEADAS[nome] : original;
    }

    const codigo = decimal !== undefined ? Number(decimal) : Number.parseInt(hexa ?? '', 16);
    // Fora da faixa Unicode, substituto solto (não é caractere) ou controle: manter
    // o código visível é mais honesto do que gravar um byte inválido.
    if (!Number.isFinite(codigo) || codigo < 0x20 || codigo > 0x10ffff) return original;
    if (codigo >= 0xd800 && codigo <= 0xdfff) return original;
    return String.fromCodePoint(codigo);
  });
}
