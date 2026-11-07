import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/dashboard/bi/goalChanges.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-changes-test-'));
const modulePath = path.join(tempDir, 'goalChanges.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { readGoalChange } = await import(pathToFileURL(modulePath).href);

// Meio-dia: o mesmo dia em qualquer fuso do Brasil.
const change = (overrides) => ({
  month: '2026-11',
  oldRevenueGoal: 50_000,
  newRevenueGoal: 60_000,
  changedBy: 'ana@pharmacom.com',
  changedAt: '2026-11-10T15:00:00Z',
  revenueAtChange: 20_000,
  ...overrides
});

test('meta definida antes do mês começar: sem ressalva', () => {
  const reading = readGoalChange(change({ oldRevenueGoal: null, changedAt: '2026-10-28T15:00:00Z', revenueAtChange: 0 }));
  assert.equal(reading.kind, 'created');
  assert.equal(reading.timing, 'before');
  assert.equal(reading.level, 'ok');
  assert.deepEqual(reading.reasons, []);
});

test('aumentar a meta no meio do mês não é suspeito', () => {
  const reading = readGoalChange(change());
  assert.equal(reading.kind, 'raised');
  assert.equal(reading.deltaPct, 20);
  assert.equal(reading.level, 'ok');
});

test('reduzir no meio do mês é alerta e mostra quanto da meta antiga já estava faturado', () => {
  const reading = readGoalChange(change({ newRevenueGoal: 40_000, changedAt: '2026-11-27T15:00:00Z', revenueAtChange: 41_000 }));
  assert.equal(reading.kind, 'lowered');
  assert.equal(reading.deltaPct, -20);
  assert.equal(reading.progressOfOldPct, 82);
  assert.equal(reading.level, 'alert');
  assert.deepEqual(reading.reasons, ['Reduzida no meio do mês com 82% da meta anterior já faturado']);
});

test('remover no meio do mês é alerta', () => {
  const reading = readGoalChange(change({ newRevenueGoal: null }));
  assert.equal(reading.kind, 'removed');
  assert.equal(reading.level, 'alert');
});

test('qualquer alteração depois do mês fechado é alerta', () => {
  const reading = readGoalChange(change({ changedAt: '2026-12-02T15:00:00Z' }));
  assert.equal(reading.timing, 'after');
  assert.equal(reading.level, 'alert');
});

test('alteração fora do painel pede atenção; com redução vira alerta e mostra os dois motivos', () => {
  const offPanel = readGoalChange(change({ changedBy: 'Fora do painel (postgres)', changedAt: '2026-10-20T15:00:00Z' }));
  assert.equal(offPanel.offPanel, true);
  assert.equal(offPanel.level, 'attention');

  const both = readGoalChange(change({ changedBy: 'Fora do painel (postgres)', newRevenueGoal: 45_000 }));
  assert.equal(both.level, 'alert');
  assert.equal(both.reasons.length, 2);
});

test('meta criada com o mês em andamento e vendas já feitas pede atenção', () => {
  const reading = readGoalChange(change({ oldRevenueGoal: null }));
  assert.equal(reading.kind, 'created');
  assert.equal(reading.progressOfOldPct, null);
  assert.equal(reading.level, 'attention');
});
