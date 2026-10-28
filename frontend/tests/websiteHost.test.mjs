import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/websiteHost.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'website-host-test-'));
const tempModulePath = path.join(tempDir, 'websiteHost.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { resolveWebsiteHost } = await import(pathToFileURL(tempModulePath).href);

const HYPERFLOW = 'https://hyperflow.example/website';

test('usa o backend próprio quando a variável existe', () => {
  assert.equal(
    resolveWebsiteHost('https://pharmacom-hub-api.fly.dev', HYPERFLOW),
    'https://pharmacom-hub-api.fly.dev/website'
  );
});

test('remove barras finais da URL', () => {
  assert.equal(resolveWebsiteHost('http://localhost:8080//', HYPERFLOW), 'http://localhost:8080/website');
});

test('cai para a Hyperflow quando a variável está ausente ou vazia', () => {
  assert.equal(resolveWebsiteHost(undefined, HYPERFLOW), HYPERFLOW);
  assert.equal(resolveWebsiteHost('', HYPERFLOW), HYPERFLOW);
  assert.equal(resolveWebsiteHost('   ', HYPERFLOW), HYPERFLOW);
});
