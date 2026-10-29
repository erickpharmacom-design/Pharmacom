import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/dashboard/bi/stockStatus.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stock-status-test-'));
const modulePath = path.join(tempDir, 'stockStatus.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { stockStatus } = await import(pathToFileURL(modulePath).href);

test('situação do estoque pela cobertura e pelo mínimo', () => {
  assert.equal(stockStatus({ stock: 0, minimumStock: 5, coverageDays: 0 }), 'out');
  assert.equal(stockStatus({ stock: 3, minimumStock: 0, coverageDays: 5 }), 'critical');
  assert.equal(stockStatus({ stock: 3, minimumStock: 5, coverageDays: 60 }), 'critical');
  assert.equal(stockStatus({ stock: 10, minimumStock: 0, coverageDays: 15 }), 'attention');
  assert.equal(stockStatus({ stock: 6, minimumStock: 5, coverageDays: null }), 'attention');
  assert.equal(stockStatus({ stock: 50, minimumStock: 5, coverageDays: 90 }), 'ok');
  assert.equal(stockStatus({ stock: 50, minimumStock: 0, coverageDays: null }), 'ok');
});
