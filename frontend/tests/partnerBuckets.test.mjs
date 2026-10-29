import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/dashboard/bi/partnerBuckets.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'partner-buckets-test-'));
const modulePath = path.join(tempDir, 'partnerBuckets.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { bucketPartnerResults, defaultGranularity } = await import(pathToFileURL(modulePath).href);

const sales = [
  { date: '2026-10-01', amount: 100 },
  { date: '2026-10-05T15:00:00', amount: 50 },
  { date: '2026-10-06', amount: 25.5 },
  { date: '2026-09-30', amount: 999 }
];
const leads = [
  { date: '2026-10-05', phone: '(38) 99999-0000' },
  { date: '2026-10-06', phone: '38999990000' },
  { date: '2026-10-06', phone: '38988880000' }
];

test('por dia: uma faixa por dia, da mais recente para a mais antiga, ignorando fora do período', () => {
  const rows = bucketPartnerResults(sales, leads, '2026-10-01', '2026-10-06', 'day');
  assert.equal(rows.length, 6);
  assert.equal(rows[0].label, '06/10');
  assert.deepEqual([rows[0].revenue, rows[0].acquisitions, rows[0].leads], [25.5, 1, 2]);
  assert.deepEqual([rows[5].revenue, rows[5].acquisitions], [100, 1]);
});

test('por semana: segunda a domingo, cortada nas pontas do período', () => {
  const rows = bucketPartnerResults(sales, leads, '2026-10-01', '2026-10-06', 'week');
  assert.deepEqual(rows.map((row) => row.label), ['05/10 – 06/10', '01/10 – 04/10']);
  assert.deepEqual([rows[0].revenue, rows[0].acquisitions, rows[0].leads], [75.5, 2, 2]);
  assert.deepEqual([rows[1].revenue, rows[1].acquisitions], [100, 1]);
});

test('por mês: lead repetido no mês conta uma vez', () => {
  const rows = bucketPartnerResults(sales, leads, '2026-09-01', '2026-10-31', 'month');
  assert.deepEqual(rows.map((row) => row.label), ['out/26', 'set/26']);
  assert.deepEqual([rows[0].revenue, rows[0].acquisitions, rows[0].leads], [175.5, 3, 2]);
  assert.equal(rows[1].revenue, 999);
});

test('granularidade padrão pelo tamanho do período', () => {
  assert.equal(defaultGranularity('2026-10-01', '2026-10-29'), 'day');
  assert.equal(defaultGranularity('2026-08-01', '2026-10-29'), 'week');
  assert.equal(defaultGranularity('2026-01-01', '2026-10-29'), 'month');
});
