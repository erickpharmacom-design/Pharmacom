import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/dashboard/bi/partnerResults.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'partner-results-test-'));
const modulePath = path.join(tempDir, 'partnerResults.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { summarizePartnerResults, hasActivity } = await import(pathToFileURL(modulePath).href);

const line = (overrides) => ({ revenue: 0, cmv: 0, cost: 0, result: 0, newClients: 0, ...overrides });

test('totais do filtro: retorno e CAC do conjunto, não média das linhas', () => {
  const totals = summarizePartnerResults([
    line({ revenue: 10_000, cmv: 4_000, cost: 2_000, result: 4_000, newClients: 4 }),
    line({ revenue: 3_000, cmv: 1_000, result: 2_000, newClients: 1 })
  ]);
  assert.equal(totals.result, 6_000);
  assert.equal(totals.returnPct, 300);
  assert.equal(totals.cac, 400);
});

test('sem custo: retorno e CAC "—" (null), não infinito', () => {
  const totals = summarizePartnerResults([line({ revenue: 3_000, cmv: 1_000, result: 2_000, newClients: 2 })]);
  assert.equal(totals.returnPct, null);
  assert.equal(totals.cac, null);
});

test('parceiro só aparece com venda ou custo no período', () => {
  assert.equal(hasActivity(line({})), false);
  assert.equal(hasActivity(line({ cost: 10 })), true);
  assert.equal(hasActivity(line({ revenue: 10 })), true);
});
