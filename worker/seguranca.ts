/**
 * Endurecimento das respostas e do acesso à API.
 *
 * O painel serve dado público, então a ameaça aqui não é vazamento de segredo:
 * é custo e disponibilidade. Cada chamada a /api/painel executa sete
 * consultas no D1 e devolve ~120 KB, então um script trivial derruba a cota do
 * plano gratuito. As defesas abaixo cobrem três frentes: cabeçalhos que
 * impedem o navegador de executar ou enquadrar coisa estranha, limite de
 * requisições por IP, e comparação de token sem vazar tempo.
 */

type Env = { DB: D1Database };

const CABECALHOS_SEGURANCA: Record<string, string> = {
  // Só carrega o que o painel realmente usa: bundle próprio, tiles do OSM e fontes locais.
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    // Leaflet aplica style inline nos elementos do mapa; sem isso o mapa quebra.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
    "font-src 'self' data:",
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
};

/** Aplica os cabeçalhos de segurança sem tocar no corpo da resposta. */
export function comSeguranca(resposta: Response): Response {
  const nova = new Response(resposta.body, resposta);
  for (const [nome, valor] of Object.entries(CABECALHOS_SEGURANCA)) {
    nova.headers.set(nome, valor);
  }
  return nova;
}

/** IP do cliente segundo o Cloudflare; cai para um marcador quando ausente. */
export function ipDoCliente(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'desconhecido';
}

/**
 * Compara dois tokens sem sair no primeiro caractere diferente. A diferença de
 * tempo entre `a !== b` e uma comparação completa é minúscula, mas é barato
 * fechar essa porta.
 */
export function tokenConfere(recebido: string | null, esperado: string | undefined): boolean {
  if (!esperado || recebido === null) return false;
  if (recebido.length !== esperado.length) return false;
  let diferenca = 0;
  for (let i = 0; i < esperado.length; i++) {
    diferenca |= recebido.charCodeAt(i) ^ esperado.charCodeAt(i);
  }
  return diferenca === 0;
}

export interface OpcoesLimite {
  rota: string;
  /** Requisições permitidas por janela. */
  maximo: number;
  /** Tamanho da janela em segundos. */
  janelaSegundos: number;
}

/**
 * Contador de janela fixa no D1. Devolve uma resposta 429 quando o IP estoura o
 * limite, ou null quando a requisição pode seguir. A gravação é um UPSERT, então
 * duas requisições simultâneas não perdem contagem.
 */
export async function limiteExcedido(
  env: Env,
  request: Request,
  { rota, maximo, janelaSegundos }: OpcoesLimite,
): Promise<Response | null> {
  const agora = Date.now();
  const janela = Math.floor(agora / (janelaSegundos * 1000));
  const chave = `${ipDoCliente(request)}|${rota}|${janela}`;
  const expira = new Date((janela + 1) * janelaSegundos * 1000 + 60_000).toISOString();

  try {
    const linha = await env.DB.prepare(
      `INSERT INTO limites (chave, contagem, expira_em)
       VALUES (?, 1, ?)
       ON CONFLICT (chave) DO UPDATE SET contagem = contagem + 1
       RETURNING contagem`,
    )
      .bind(chave, expira)
      .first<{ contagem: number }>();

    // Faxina oportunista: uma em cada 50 requisições remove janelas vencidas.
    if (Math.random() < 0.02) {
      await env.DB.prepare(`DELETE FROM limites WHERE expira_em < ?`)
        .bind(new Date().toISOString())
        .run();
    }

    const contagem = linha?.contagem ?? 1;
    if (contagem <= maximo) return null;

    const segundosParaVirar = Math.max(1, (janela + 1) * janelaSegundos - Math.floor(agora / 1000));
    return new Response(
      JSON.stringify({
        erro: 'Muitas requisições. Aguarde e tente de novo.',
        limite: maximo,
        janelaSegundos,
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Retry-After': String(segundosParaVirar),
        },
      },
    );
  } catch {
    // Se o contador falhar, não bloqueia o painel público: segue a requisição.
    return null;
  }
}

/**
 * Resposta de erro sem detalhe interno. O texto do erro vai para o log do
 * Worker, que só o operador lê; o cliente recebe um identificador para
 * correlacionar quando reportar.
 */
export function erroInterno(contexto: string, erro: unknown): Response {
  const id = crypto.randomUUID().slice(0, 8);
  console.error(`[${id}] ${contexto}:`, erro);
  return new Response(
    JSON.stringify({ erro: 'Falha interna ao processar a requisição.', referencia: id }),
    {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  );
}
