/**
 * Confere a captura da SES-RJ contra o painel oficial, num Chromium local.
 *
 * O coletor do Worker fala com o navegador pelo binding do Browser Run; aqui o
 * mesmo código de página (`coletarDaPagina`) roda sobre um Chromium headless
 * conectado por CDP, então o que se verifica é a leitura real do site, não uma
 * fixture. Também confere a planilha municipal que já foi baixada do painel.
 *
 * Roda com:
 *   CHROMIUM_WS=ws://127.0.0.1:9222/devtools/browser/<id> \
 *   node --experimental-strip-types --experimental-loader ./scripts/resolvedor.mjs \
 *   scripts/conferir-ses-rj.ts 2026 2025
 */
import puppeteer from '@cloudflare/puppeteer';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RetratoSesRj } from '../src/ses-rj.ts';
import { coletarDaPagina, planilhaParaMunicipios } from '../worker/ses-rj.ts';

const endereco = process.env.CHROMIUM_WS;
if (!endereco) throw new Error('Defina CHROMIUM_WS com o endereço do navegador (ex.: ws://127.0.0.1:9222/devtools/browser/<id>).');

const anos = process.argv.slice(2).map(Number).filter(Number.isInteger);
const alvos = anos.length ? anos : [new Date().getUTCFullYear()];

function conferir(condicao: boolean, mensagem: string): void {
  if (!condicao) throw new Error(mensagem);
}

function conferirRetrato(retrato: RetratoSesRj): void {
  const { confirmados, notificacoes, descartados, provaveis, investigacao, obitos } = retrato.totais;
  conferir(
    confirmados + descartados + provaveis + investigacao === notificacoes,
    `totais não fecham: ${JSON.stringify(retrato.totais)}`,
  );
  conferir(obitos <= confirmados, `óbitos (${obitos}) acima dos confirmados (${confirmados})`);
  conferir(Number.isFinite(Date.parse(retrato.atualizadoEm)), 'data de atualização inválida');

  const codigos = new Set<string>();
  let totalMunicipal = 0;
  for (const municipio of retrato.municipios) {
    conferir(!codigos.has(municipio.codigo), `município duplicado: ${municipio.nome}`);
    conferir(municipio.codigo.length === 7, `código fora do padrão IBGE de 7 dígitos: ${municipio.codigo}`);
    conferir(municipio.populacao > 0, `população ausente em ${municipio.nome}`);
    conferir(
      Math.abs(municipio.incidencia - (municipio.confirmados / municipio.populacao) * 100_000) <= 0.011,
      `incidência incoerente em ${municipio.nome}`,
    );
    codigos.add(municipio.codigo);
    totalMunicipal += municipio.confirmados;
  }
  conferir(totalMunicipal <= confirmados, `subtotal municipal ${totalMunicipal} acima de ${confirmados}`);
  conferir(confirmados === 0 || totalMunicipal > 0, 'ano com casos confirmados sem planilha municipal');

  const semanas = new Set<number>();
  for (const ponto of retrato.serie) {
    conferir(!semanas.has(ponto.semana), `semana duplicada: ${ponto.semana}`);
    conferir(ponto.semana >= 1 && ponto.semana <= 53, `semana fora do calendário: ${ponto.semana}`);
    conferir(ponto.confirmados <= ponto.notificacoes, `semana ${ponto.semana} com confirmados acima das notificações`);
    semanas.add(ponto.semana);
  }

  for (const indicador of retrato.indicadores) {
    for (const linha of indicador.linhas) {
      conferir(linha.grupo.trim().length > 0, `indicador ${indicador.id} com grupo vazio`);
      if (indicador.unidade === 'percentual') {
        conferir(Number.isFinite(linha.valor) && linha.valor >= 0 && linha.valor <= 100, `percentual fora de faixa em ${indicador.id}/${linha.grupo}: ${linha.valor}`);
      } else {
        conferir(Number.isInteger(linha.valor) && linha.valor >= 0, `contagem inválida em ${indicador.id}/${linha.grupo}: ${linha.valor}`);
      }
    }
  }
}

function resumir(retrato: RetratoSesRj): string {
  const linhas = [
    `${retrato.ano}: ${retrato.totais.confirmados} confirmados / ${retrato.totais.notificacoes} notificados, atualizado em ${retrato.atualizadoEm}`,
    `municípios: ${retrato.municipios.length} linhas, ${retrato.municipios.reduce((s, m) => s + m.confirmados, 0)} casos`,
    `série: ${retrato.serie.length} semanas (${retrato.serie[0]?.semana ?? '-'} a ${retrato.serie.at(-1)?.semana ?? '-'})`,
  ];
  for (const indicador of retrato.indicadores) {
    const total = indicador.linhas.reduce((s, l) => s + l.valor, 0);
    linhas.push(
      `  ${indicador.id} (${indicador.recorte}, ${indicador.unidade}): ${indicador.linhas.length} linhas, soma ${total.toFixed(2)}`,
    );
  }
  return linhas.join('\n');
}

/**
 * A planilha municipal é o único pedaço da captura que não vem do DOM, e vale
 * conferir a leitura com um arquivo baixado à mão. O arquivo é opcional: sem ele o
 * teste segue para a coleta ao vivo, que baixa e lê a planilha da própria sessão.
 * `PLANILHA=/caminho/arquivo.xlsx` aponta para outra cópia.
 */
async function conferirPlanilhaBaixada(): Promise<void> {
  const caminho = process.env.PLANILHA;
  if (!caminho) {
    console.log('planilha de exemplo: pulada (defina PLANILHA para conferir um .xlsx baixado)');
    return;
  }
  const base64 = execFileSync('base64', ['-w', '0', caminho], { encoding: 'utf8' }).trim();
  const municipios = await planilhaParaMunicipios(base64);
  const soma = municipios.reduce((s, m) => s + m.confirmados, 0);
  conferir(municipios.length > 0, 'planilha de exemplo sem município');
  conferir(soma > 0, 'planilha de exemplo sem caso confirmado');
  console.log(`planilha de exemplo: ${municipios.length} municípios, ${soma} casos`);
}

const socket = new WebSocket(endereco);
await new Promise<void>((ok, falha) => {
  socket.onopen = () => ok();
  socket.onerror = () => falha(new Error('não consegui abrir o CDP do Chromium local'));
});
const transporte: {
  send: (dados: string) => void;
  close: () => void;
  onmessage?: (dados: string) => void;
  onclose?: () => void;
} = {
  send: (dados) => socket.send(dados),
  close: () => socket.close(),
};
socket.onmessage = (evento) => transporte.onmessage?.(String(evento.data));
socket.onclose = () => transporte.onclose?.();

const navegador = await puppeteer.connect({ transport: transporte });
try {
  await conferirPlanilhaBaixada();
  for (const ano of alvos) {
    const pagina = await navegador.newPage();
    try {
      const inicio = Date.now();
      const retrato = await coletarDaPagina(pagina, ano);
      conferirRetrato(retrato);
      console.log(`\n${resumir(retrato)} (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
      writeFileSync(join(process.env.HOME ?? tmpdir(), `.capy/work/retrato-ses-rj-${ano}.json`), JSON.stringify(retrato, null, 2));
    } finally {
      await pagina.close();
    }
  }
  console.log('\ncaptura da SES-RJ conferida');
} finally {
  await navegador.disconnect();
}
