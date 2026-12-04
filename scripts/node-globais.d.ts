/**
 * O mínimo do Node que os scripts usam, declarado à mão.
 *
 * O projeto não depende de @types/node: o Worker roda em outro runtime e o bundle
 * não deve carregar tipos de Node. Os scripts de verificação e de manutenção, porém,
 * precisam de `process`, `execFileSync` e afins. Declarar o subconjunto aqui é mais
 * barato e mais honesto do que instalar o pacote inteiro para três módulos.
 *
 * Se um dia um script precisar de mais superfície do que isto, a decisão muda de
 * lugar: instala-se @types/node e remove-se este arquivo.
 */

declare const process: {
  argv: string[];
  /** Caminho do próprio Node, usado para chamar binários JS sem depender do shell. */
  execPath: string;
  platform: 'aix' | 'darwin' | 'freebsd' | 'linux' | 'openbsd' | 'sunos' | 'win32';
  exit(codigo?: number): never;
  /** Código de saída do processo; deixar terminar sozinho não trunca stdout em pipe. */
  exitCode?: number;
};

declare module 'node:child_process' {
  interface OpcoesExec {
    encoding?: 'utf8' | 'buffer';
    maxBuffer?: number;
    shell?: boolean;
  }
  export function execFileSync(arquivo: string, argumentos: string[], opcoes?: OpcoesExec): string;
}

declare module 'node:fs' {
  export function writeFileSync(caminho: string, dados: string): void;
  export function readFileSync(caminho: string, codificacao: 'utf8'): string;
  export function existsSync(caminho: string): boolean;
  export function mkdirSync(caminho: string, opcoes?: { recursive?: boolean }): void;
  export function mkdtempSync(prefixo: string): string;
}

declare module 'node:os' {
  export function tmpdir(): string;
}

declare module 'node:path' {
  export function dirname(caminho: string): string;
  export function join(...partes: string[]): string;
  export function resolve(...partes: string[]): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
}
