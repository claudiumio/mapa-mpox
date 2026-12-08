import { decodificarEntidades } from './entidades';

/**
 * Limpa o trecho que vem do feed. O Google News entrega HTML com link de
 * redirecionamento embutido, o que não serve para leitura na página.
 *
 * A decodificação vem antes da remoção das tags porque o agregador escapa a própria
 * marcação: o `<a href="…">` só existe depois de `&lt;a …&gt;` virar tag. Título e
 * trecho podem vir sujos do banco enquanto o backfill de entidades não roda, então
 * a limpeza acontece também aqui, na borda de exibição.
 */
function limparTrecho(bruto: string | null | undefined): string {
  if (!bruto) return '';
  let texto = decodificarEntidades(
    bruto.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'),
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // O agregador repete o título no começo do trecho; não vale repetir na tela.
  if (texto.length < 20) texto = '';
  return texto;
}

/**
 * Link da matéria, do jeito que o feed entregou. O painel abre a fonte num `<a href>`,
 * e o feed é conteúdo de terceiro: um `javascript:` no campo `link` só precisa passar
 * pelo filtro de relevância para ser gravado e, no clique, rodar no domínio do painel.
 * A limpeza fica na exibição e não na coleta porque as linhas já gravadas continuam
 * valendo — o banco guarda o que o feed mandou.
 */
export function urlExterna(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const alvo = new URL(url.trim());
    return alvo.protocol === 'https:' || alvo.protocol === 'http:' ? alvo.href : null;
  } catch {
    return null;
  }
}

/** Nome curto da fonte, sem o sufixo do agregador. */
export function limparTituloAgregador(titulo: string): string {
  return decodificarEntidades(titulo)
    .replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '')
    .trim();
}

/**
 * O feed costuma repetir o título dentro do resumo, às vezes seguido do nome do
 * veículo. Repetir isso na leitura ocupa espaço sem informar nada, então o
 * trecho só é exibido quando acrescenta algo ao título.
 */
export function trechoUtil(titulo: string, trecho: string | null | undefined): string {
  const limpo = limparTrecho(trecho);
  if (!limpo) return '';

  const chave = (t: string) =>
    t
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const alvo = chave(limparTituloAgregador(titulo));
  const candidato = chave(limpo);

  if (!alvo) return limpo;
  // Sem nada além do título, ou com o título inteiro dentro, não vale repetir.
  if (candidato === alvo) return '';
  if (candidato.startsWith(alvo) && candidato.length < alvo.length + 40) return '';

  return limpo;
}
