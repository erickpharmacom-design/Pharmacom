import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/lib/freshRequests.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-requests-test-'));
const tempModulePath = path.join(tempDir, 'freshRequests.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { requestFresh, freshHeaders } = await import(pathToFileURL(tempModulePath).href);

test('sem pedido de atualização não manda no-cache', () => {
  assert.deepEqual(freshHeaders(true, 1_000), {});
});

test('depois de "Atualizar" manda no-cache por 5 segundos', () => {
  requestFresh(10_000);
  assert.deepEqual(freshHeaders(true, 10_000), { 'Cache-Control': 'no-cache' });
  assert.deepEqual(freshHeaders(true, 14_999), { 'Cache-Control': 'no-cache' });
  assert.deepEqual(freshHeaders(true, 15_000), {});
});

test('nunca manda no-cache para a Hyperflow', () => {
  requestFresh(20_000);
  assert.deepEqual(freshHeaders(false, 20_000), {});
});
