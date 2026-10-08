import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/orderCache.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'order-cache-test-'));
const tempModulePath = path.join(tempDir, 'orderCache.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { updateCachedOrders } = await import(pathToFileURL(tempModulePath).href);

test('aplica a mudança quando o período já tem pedidos no cache', () => {
  const orders = [{ id: 1, printed: false }];
  const result = updateCachedOrders(orders, (list) => list.map((o) => ({ ...o, printed: true })));
  assert.deepEqual(result, [{ id: 1, printed: true }]);
});

test('não grava lista vazia quando o período ainda não carregou', () => {
  assert.equal(updateCachedOrders(undefined, () => []), undefined);
});
