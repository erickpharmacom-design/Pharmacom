import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/settings/permissionDraft.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'permission-draft-test-'));
const modulePath = path.join(tempDir, 'permissionDraft.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { toggleAction, setArea, changedAreas } = await import(pathToFileURL(modulePath).href);

const off = { view: false, create: false, edit: false, delete: false, admin: false };

test('marcar uma ação liga o "ver"', () => {
  assert.deepEqual(toggleAction(off, 'create'), { ...off, view: true, create: true });
});

test('desligar o "ver" desliga tudo', () => {
  assert.deepEqual(toggleAction({ view: true, create: true, edit: true, delete: false, admin: true }, 'view'), off);
});

test('liberar tudo não inclui "ver como admin"', () => {
  assert.deepEqual(setArea(true), { view: true, create: true, edit: true, delete: true, admin: false });
  assert.deepEqual(setArea(false), off);
});

test('só as áreas alteradas vão para o servidor', () => {
  const saved = { cash: off, orders: setArea(true) };
  const draft = { cash: { ...off, view: true }, orders: setArea(true) };
  assert.deepEqual(Object.keys(changedAreas(saved, draft)), ['cash']);
});
