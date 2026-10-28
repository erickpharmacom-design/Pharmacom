import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/payloadGuards.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');

const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'payload-guards-test-'));
const tempModulePath = path.join(tempDir, 'payloadGuards.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { normalizeOptionalDate, sanitizeDateLikeFields } = await import(
  pathToFileURL(tempModulePath).href
);

test('normalizeOptionalDate returns valid date text unchanged', () => {
  assert.equal(normalizeOptionalDate('2026-04-22'), '2026-04-22');
});

test('normalizeOptionalDate converts missing value to null', () => {
  assert.equal(normalizeOptionalDate(undefined), null);
});

test('sanitizeDateLikeFields converts empty date strings to null', () => {
  const payload = sanitizeDateLikeFields({
    birth_date: '',
    start_date: '   ',
    dueDate: '',
    notDateField: ''
  });

  assert.equal(payload.birth_date, null);
  assert.equal(payload.start_date, null);
  assert.equal(payload.dueDate, null);
  assert.equal(payload.notDateField, '');
});

test('sanitizeDateLikeFields keeps date when update does not change value', () => {
  const payload = sanitizeDateLikeFields({
    client_id: 7,
    birth_date: '1994-10-08',
    full_name: 'Cliente Teste'
  });

  assert.equal(payload.birth_date, '1994-10-08');
  assert.equal(payload.client_id, 7);
  assert.equal(payload.full_name, 'Cliente Teste');
});

test('sanitizeDateLikeFields also protects inventory timestamp fields', () => {
  const payload = sanitizeDateLikeFields({
    moved_at: '',
    created_at: '   ',
    notes: 'movimentacao'
  });

  assert.equal(payload.moved_at, null);
  assert.equal(payload.created_at, null);
  assert.equal(payload.notes, 'movimentacao');
});
