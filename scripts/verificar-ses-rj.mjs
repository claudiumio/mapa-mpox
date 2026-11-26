import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  julgarRetratoSesRj, lerPublicacaoSesRj, salvarPublicacaoSesRj,
} from '../worker/publicacao-ses-rj.ts';

const agora = new Date('2026-11-25T18:00:00Z');
const sinan = { confirmados: 112, notificacoes: 508, atualizadoEm: '2026-11-24T03:53:50Z' };
const retrato = {
  ano: 2026,
  atualizadoEm: '2026-11-25T11:00:00-03:00',
  totais: { confirmados: 444, notificacoes: 1632, descartados: 583, provaveis: 13, investigacao: 592, obitos: 1 },
  municipios: [
    { codigo: '3304557', nome: 'Rio de Janeiro', confirmados: 315, populacao: 6730729, incidencia: 4.68 },
    { codigo: '3303302', nome: 'Niterói', confirmados: 30, populacao: 516787, incidencia: 5.81 },
    { codigo: '3304904', nome: 'São Gonçalo', confirmados: 23, populacao: 960196, incidencia: 2.4 },
  ],
  serie: [{ semana: 47, confirmados: 25, notificacoes: 60 }],
  indicadores: [{ id: 'sintomas', recorte: 'fonte', unidade: 'percentual', linhas: [{ grupo: 'Febre', valor: 52.5 }] }],
};

const publicacao = julgarRetratoSesRj(retrato, 2026, sinan, agora);
assert.equal(publicacao.totais.confirmados, 444);
assert.equal(publicacao.totais.notificacoes, 1632);
assert.equal(publicacao.atualizadoEm, '2026-11-25T14:00:00.000Z');
assert.equal(publicacao.decisao.diferencaMunicipios, 76);
assert.deepEqual(publicacao.decisao.sinan, sinan);
assert.throws(() => julgarRetratoSesRj(retrato, 2025, sinan, agora), /Recorte/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, atualizadoEm: '2026-11-26T14:00:00Z' }, 2026, sinan, agora), /data/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, totais: { ...retrato.totais, confirmados: 0 } }, 2026, sinan, agora), /Totais estaduais/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, municipios: [] }, 2026, sinan, agora), /Subtotal/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, municipios: [...retrato.municipios, retrato.municipios[0]] }, 2026, sinan, agora), /duplicado/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, serie: [] }, 2026, sinan, agora), /Série/);
const zero = julgarRetratoSesRj({
  ...retrato,
  totais: { confirmados: 0, notificacoes: 0, descartados: 0, provaveis: 0, investigacao: 0, obitos: 0 },
  municipios: [], serie: [], indicadores: [],
}, 2026, null, agora);
assert.equal(zero.totais.confirmados, 0);
assert.equal(zero.decisao.sinan, null);

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0012_ses_rj.sql', import.meta.url), 'utf8'));
const db = { prepare: (sql) => ({ bind: (...args) => ({
  run: async () => ({ meta: sqlite.prepare(sql).run(...args) }),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
}) }) };
assert.equal(await lerPublicacaoSesRj(db, null), null);
assert.equal(await lerPublicacaoSesRj(db, 2026), null);
assert.equal(await salvarPublicacaoSesRj(db, publicacao), true);
assert.equal(await salvarPublicacaoSesRj(db, { ...publicacao, atualizadoEm: '2026-11-24T00:00:00.000Z' }), false);
assert.deepEqual(await lerPublicacaoSesRj(db, 2026), publicacao);
const corrigida = { ...publicacao, conferidoEm: '2026-11-25T21:00:00.000Z' };
assert.equal(await salvarPublicacaoSesRj(db, corrigida), true);
assert.deepEqual(await lerPublicacaoSesRj(db, 2026), corrigida);
assert.equal(await lerPublicacaoSesRj(db, 2025), null);
sqlite.close();
console.log('OK: seleção da fonte, validação, recorte e retenção da publicação SES-RJ');
