export class ErroApi extends Error {
  readonly status: number;
  readonly retryAfterSegundos: number | null;

  constructor(status: number, retryAfterSegundos: number | null) {
    super(`Falha HTTP ${status}`);
    this.name = 'ErroApi';
    this.status = status;
    this.retryAfterSegundos = retryAfterSegundos;
  }
}

export async function getJSON<T>(url: string): Promise<T> {
  const resposta = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resposta.ok) {
    const retry = Number(resposta.headers.get('Retry-After'));
    throw new ErroApi(resposta.status, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  return resposta.json() as Promise<T>;
}
