/**
 * Limpa o trecho que vem do feed. O Google News entrega HTML com link de
 * redirecionamento embutido, o que não serve para leitura na página.
 */
const ENTIDADES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&ndash;': '–',
  '&mdash;': '—',
};

export function limparTrecho(bruto: string | null | undefined): string {
  if (!bruto) return '';
  let texto = bruto
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTIDADES[m.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // O agregador repete o título no começo do trecho; não vale repetir na tela.
  if (texto.length < 20) texto = '';
  return texto;
}

/** Nome curto da fonte, sem o sufixo do agregador. */
export function limparTituloAgregador(titulo: string): string {
  return titulo.replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '').trim();
}
