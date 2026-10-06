import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/authHost.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'auth-host-test-'));
const tempModulePath = path.join(tempDir, 'authHost.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { resolveAuthWebsiteHost } = await import(pathToFileURL(tempModulePath).href);

const HYPERFLOW = 'https://hyperflow.example/website';

test('usa o backend próprio quando VITE_AUTH_API_URL existe', () => {
  assert.equal(
    resolveAuthWebsiteHost('https://pharmacom-hub-api.fly.dev', HYPERFLOW),
    'https://pharmacom-hub-api.fly.dev/website'
  );
});

test('remove barras finais da URL', () => {
  assert.equal(resolveAuthWebsiteHost('http://localhost:8080//', HYPERFLOW), 'http://localhost:8080/website');
});

test('cai para a Hyperflow quando a variável está ausente ou vazia', () => {
  assert.equal(resolveAuthWebsiteHost(undefined, HYPERFLOW), HYPERFLOW);
  assert.equal(resolveAuthWebsiteHost('', HYPERFLOW), HYPERFLOW);
  assert.equal(resolveAuthWebsiteHost('   ', HYPERFLOW), HYPERFLOW);
});
