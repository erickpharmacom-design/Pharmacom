import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/purchases/purchaseMath.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'purchase-test-'));
const modulePath = path.join(tempDir, 'purchaseMath.mjs');
await fs.writeFile(modulePath, transpiled.outputText);
const { pricePurchase, addDays } = await import(pathToFileURL(modulePath).href);

test('prévia: US$ 10.000 com freteiro a 30% rateia US$ 3.000 pelo valor (igual ao backend)', () => {
  const priced = pricePurchase({
    currency: 'USD',
    exchangeRate: 5,
    freightMode: 'percent',
    freightValue: 30,
    items: [
      { quantity: 100, unitPrice: 20 },
      { quantity: 80, unitPrice: 100 }
    ]
  });
  assert.equal(priced.goods, 10000);
  assert.equal(priced.freight, 3000);
  assert.equal(priced.totalBrl, 65000);
  assert.equal(priced.items[0].freightShareBrl, 3000);
  assert.equal(priced.items[0].finalUnitCost, 130);
  assert.equal(priced.items[1].finalUnitCost, 650);
});

test('prévia: compra em real sem cotação; linha sem quantidade não quebra', () => {
  const priced = pricePurchase({ currency: 'BRL', exchangeRate: null, freightMode: 'fixed', freightValue: 100, items: [{ quantity: 10, unitPrice: 50 }, { quantity: 0, unitPrice: 9 }] });
  assert.equal(priced.totalBrl, 600);
  assert.equal(priced.items[0].finalUnitCost, 60);
  assert.equal(priced.items[1].finalUnitCost, 0);
  assert.equal(addDays('2026-11-25', 10), '2026-12-05');
});
