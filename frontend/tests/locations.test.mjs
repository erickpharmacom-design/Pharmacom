import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/services/locations.service.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: sourceFile,
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'locations-service-test-'));
const tempModulePath = path.join(tempDir, 'locations.service.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { BRAZIL_STATES, getMunicipalitiesByState } = await import(pathToFileURL(tempModulePath).href);

test('lists all 27 Brazilian states grouped by region', () => {
  assert.equal(BRAZIL_STATES.length, 27);
  assert.deepEqual(
    BRAZIL_STATES.filter((state) => state.region === 'Sudeste').map((state) => state.code),
    ['ES', 'MG', 'RJ', 'SP']
  );
});

test('loads, sorts and caches municipalities from the IBGE route', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    assert.match(String(url), /localidades\/estados\/SP\/municipios\?orderBy=nome$/);
    return new Response(JSON.stringify([
      { id: 3550308, nome: 'São Paulo' },
      { id: 3509502, nome: 'Campinas' },
    ]), { status: 200 });
  };

  try {
    const firstLoad = await getMunicipalitiesByState('sp');
    const cachedLoad = await getMunicipalitiesByState('SP');

    assert.deepEqual(firstLoad, [
      { id: 3509502, name: 'Campinas' },
      { id: 3550308, name: 'São Paulo' },
    ]);
    assert.deepEqual(cachedLoad, firstLoad);
    assert.notEqual(cachedLoad, firstLoad);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects an invalid state before making a request', async () => {
  await assert.rejects(() => getMunicipalitiesByState('XX'), /estado válido/);
});
