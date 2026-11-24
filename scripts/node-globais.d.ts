/**
 * O mínimo do Node que os scripts usam, declarado à mão.
 *
 * O projeto não depende de @types/node: o Worker roda em outro runtime e o bundle
 * não deve carregar tipos de Node. Os scripts de verificação, porém, precisam de
 * `process` para ler argumentos e devolver código de saída. Declarar aqui é mais
 * barato e mais honesto do que instalar o pacote inteiro para dois membros.
 */

declare const process: {
  argv: string[];
  exit(codigo?: number): never;
};
