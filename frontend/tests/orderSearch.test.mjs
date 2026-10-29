import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/orderSearch.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'order-search-test-'));
const modulePath = path.join(tempDir, 'orderSearch.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { matchesOrderSearch } = await import(pathToFileURL(modulePath).href);

const orders = [
  { client_name: 'Carlos Andrade', client_phone: '+55 (19) 99987-6969', order_tracking_code: 'LGI-ME262FD6E28BR', seller_name: 'Erick', products: [{ name: 'Enantato de Testosterona' }] },
  { client_name: 'Jorge Francisco Back', client_phone: '5548996057176', order_tracking_code: null, seller_name: 'Erick', products: [{ name: 'GHK-Cu 50mg' }] },
  { client_name: 'Ahmad Dia', client_phone: '5511948365689', order_tracking_code: null, seller_name: null, products: [{ name: 'GH ZPHC 80 UI' }] }
];
const find = (search) => orders.filter((order) => matchesOrderSearch(order, search)).map((order) => order.client_name);

test('buscar um nome traz só quem tem o nome (antes casava com todo telefone)', () => {
  assert.deepEqual(find('carlos'), ['Carlos Andrade']);
  assert.deepEqual(find('Jorge Francisco'), ['Jorge Francisco Back']);
});

test('ignora acento, maiúscula e espaço sobrando', () => {
  assert.deepEqual(find('  ÁHMAD '), ['Ahmad Dia']);
});

test('telefone com ou sem máscara', () => {
  assert.deepEqual(find('99987-6969'), ['Carlos Andrade']);
  assert.deepEqual(find('(48) 99605'), ['Jorge Francisco Back']);
});

test('rastreio, vendedor e produto', () => {
  assert.deepEqual(find('me262fd6'), ['Carlos Andrade']);
  assert.deepEqual(find('erick'), ['Carlos Andrade', 'Jorge Francisco Back']);
  assert.deepEqual(find('ghk'), ['Jorge Francisco Back']);
});

test('busca vazia traz todos; nada parecido não traz ninguém', () => {
  assert.equal(find('   ').length, 3);
  assert.deepEqual(find('zzzz'), []);
});
