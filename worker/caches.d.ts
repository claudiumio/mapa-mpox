/**
 * O runtime de Workers expõe `caches.default` (o cache de borda da zona), mas o
 * `lib.dom` do TypeScript só declara `caches.open`. Esta augmentação descreve a
 * plataforma, então o código de aplicação usa `caches.default` sem cast.
 */
export {};

declare global {
  interface CacheStorage {
    readonly default: {
      match(chave: Request): Promise<Response | undefined>;
      put(chave: Request, resposta: Response): Promise<void>;
    };
  }
}
