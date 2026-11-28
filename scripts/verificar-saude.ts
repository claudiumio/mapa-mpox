/**
 * Confere a checagem 6 do `pnpm saude` contra um painel falso servido por HTTP local.
 *
 * A regra que este teste protege: progresso da varredura ausente é estado normal logo
 * depois de uma publicação aceita (`sinan_sync` é zerado e a passagem nova só grava a
 * primeira linha no tick seguinte), então não pode virar alarme; mas progresso ausente
 * com a publicação também velha continua sendo o congelamento que se quer ver.
 *
 * Roda o script de verdade, com uma URL de mentira no argumento, e lê o relatório --json:
 * é o mesmo caminho que o operador usa.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const executar = promisify(execFile);

let falhas = 0;
function conferir(condicao: boolean, mensagem: string): void {
  if (condicao) {
    console.log(`  ok   ${mensagem}`);
  } else {
    console.error(`  FALHOU ${mensagem}`);
    falhas += 1;
  }
}

export interface Checagem {
  id: string;
  nivel: string;
  medido: string;
}

const HTML = `<html><body>${'<p>painel mpox rj</p>'.repeat(400)}</body></html>`;

function horasAtras(horas: number): string {
  return new Date(Date.now() - horas * 3600_000).toISOString();
}

function painelFalso(progressoEm: string | null, publicadaEm: string): Record<string, unknown> {
  return {
    geradoEm: new Date().toISOString(),
    listaMunicipios: Array.from({ length: 92 }, (_, i) => `3300${String(i).padStart(2, '0')}`),
    sesRj: {
      conferidoEm: horasAtras(1),
      atualizadoEm: horasAtras(20),
      totais: { confirmados: 437 },
      conferencia: null,
    },
    serie: [],
    ocorrencias: [],
    ultimaExecucao: {
      status: 'finalizada',
      finalizada_em: horasAtras(1),
      iniciada_em: horasAtras(1.2),
      fontes_ok: 5,
      fontes_erro: 0,
    },
    oficial: {
      progresso: progressoEm === null ? null : { atualizadoEm: progressoEm },
      estado: { concluidaEm: publicadaEm },
    },
    fontes: [],
    totalCasos: 437,
  };
}

async function rodarSaude(painel: Record<string, unknown>): Promise<{ relatorio: { checagens: Checagem[]; ok: boolean }; codigo: number }> {
  const servidor = createServer((req, res) => {
    if (req.url === '/api/painel') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(painel));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(HTML);
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const porta = (servidor.address() as AddressInfo).port;
  try {
    const { stdout } = await executar(
      process.execPath,
      ['--experimental-strip-types', 'scripts/saude-painel.ts', `http://127.0.0.1:${porta}`, '--json'],
      { cwd: process.cwd(), maxBuffer: 4 * 1024 * 1024 },
    );
    return { relatorio: JSON.parse(stdout) as { checagens: Checagem[]; ok: boolean }, codigo: 0 };
  } catch (erro) {
    const saida = (erro as { stdout?: string }).stdout ?? '';
    if (saida.trim() === '') throw erro;
    return {
      relatorio: JSON.parse(saida) as { checagens: Checagem[]; ok: boolean },
      codigo: (erro as { code?: number }).code ?? 1,
    };
  } finally {
    await new Promise<void>((ok) => servidor.close(() => ok()));
  }
}

const sinan = (relatorio: { checagens: Checagem[] }) =>
  relatorio.checagens.find((c) => c.id === 'sinan');

console.log('saúde: progresso ausente logo após publicação aceita');
const recente = await rodarSaude(painelFalso(null, horasAtras(0.2)));
conferir(
  sinan(recente.relatorio)?.nivel === 'ok',
  `progresso ausente com publicação de 0,2 h devia ser ok, veio ${sinan(recente.relatorio)?.nivel}`,
);
conferir(recente.relatorio.ok, `o relatório inteiro devia passar, veio ${JSON.stringify(recente.relatorio.checagens.filter((c) => c.nivel === 'critico').map((c) => c.id))}`);

console.log('saúde: progresso ausente com publicação velha');
const velho = await rodarSaude(painelFalso(null, horasAtras(60)));
conferir(
  sinan(velho.relatorio)?.nivel === 'critico',
  `progresso ausente com publicação de 60 h devia ser crítico, veio ${sinan(velho.relatorio)?.nivel}`,
);
conferir(velho.relatorio.ok === false, 'o relatório devia acusar falha crítica');

console.log('saúde: varredura em curso fresca');
const andando = await rodarSaude(painelFalso(horasAtras(1), horasAtras(20)));
conferir(
  sinan(andando.relatorio)?.nivel === 'ok',
  `progresso de 1 h devia ser ok, veio ${sinan(andando.relatorio)?.nivel}`,
);

console.log('saúde: varredura em curso parada');
const parado = await rodarSaude(painelFalso(horasAtras(9), horasAtras(20)));
conferir(
  sinan(parado.relatorio)?.nivel === 'critico',
  `progresso de 9 h devia ser crítico, veio ${sinan(parado.relatorio)?.nivel}`,
);

console.log('saúde: progresso ilegível com publicação recente');
const lixo = await rodarSaude(painelFalso('garbage', horasAtras(0.2)));
conferir(
  sinan(lixo.relatorio)?.nivel === 'critico',
  `data ilegível devia ser crítico mesmo com publicação recente, veio ${sinan(lixo.relatorio)?.nivel}`,
);

if (falhas > 0) {
  console.error(`\nFALHOU em ${falhas} verificação(ões).`);
  process.exit(1);
}
console.log('\nOK: a checagem 6 distingue passagem recém-iniciada de varredura congelada.');
