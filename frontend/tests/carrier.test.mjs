import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/carrier.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile,
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'carrier-test-'));
const tempModulePath = path.join(tempDir, 'carrier.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { suggestCarrier } = await import(pathToFileURL(tempModulePath).href);

test('estados da lista Jadlog sugerem Jadlog', () => {
  assert.equal(suggestCarrier('MG'), 'jadlog');
  assert.equal(suggestCarrier(' rj '), 'jadlog');
});

test('demais estados sugerem Loggi', () => {
  assert.equal(suggestCarrier('SP'), 'loggi');
  assert.equal(suggestCarrier('PR'), 'loggi');
});

test('sem UF válida não sugere nada', () => {
  assert.equal(suggestCarrier(''), null);
  assert.equal(suggestCarrier(undefined), null);
  assert.equal(suggestCarrier('São Paulo'), null);
});

test('configuração da tela Envios tem prioridade sobre a regra padrão', () => {
  const configured = new Map([['SP', 'correios'], ['MG', 'loggi']]);
  assert.equal(suggestCarrier('SP', configured), 'correios');
  assert.equal(suggestCarrier('MG', configured), 'loggi');
  assert.equal(suggestCarrier('RJ', configured), 'jadlog');
});
