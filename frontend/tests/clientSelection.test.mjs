import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/clientSelection.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'client-selection-test-'));
const tempModulePath = path.join(tempDir, 'clientSelection.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { findClientRecordById } = await import(pathToFileURL(tempModulePath).href);

test('selects the requested client instead of the first API record', () => {
  const records = [
    { id: 10, full_name: 'Primeiro cliente' },
    { id: 42, full_name: 'Cliente selecionado' }
  ];

  assert.deepEqual(findClientRecordById(records, 42), records[1]);
});

test('matches numeric client ids returned as strings', () => {
  assert.equal(findClientRecordById([{ id: '42' }], 42)?.id, '42');
});

test('does not fall back to another client when the id is absent', () => {
  assert.equal(findClientRecordById([{ id: 10 }], 42), undefined);
});
