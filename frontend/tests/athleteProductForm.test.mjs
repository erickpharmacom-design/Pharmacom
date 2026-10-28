import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';

const sourceFile = path.resolve('src/pages/athletes/AthletesPage.tsx');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const quantityListSource = sourceCode.slice(
  sourceCode.indexOf('interface ProductQuantityInputProps'),
  sourceCode.indexOf('const AthletesPage')
);

test('product quantity is typed manually without the native number spinner', () => {
  assert.equal(quantityListSource.includes('type="text"'), true, 'quantity input should use type="text"');
  assert.equal(quantityListSource.includes('inputMode="numeric"'), true, 'quantity input should request a numeric keyboard');
  assert.equal(quantityListSource.includes('type="number"'), false, 'quantity input should not render the native spinner');
});

test('new partner form fills the barter total from selected product cost', () => {
  assert.match(
    sourceCode,
    /if \(editingAthlete\) return;[\s\S]*?const totalBarterCost = selectedProductsCost > 0[\s\S]*?formatMoneyFromCents\(String\(Math\.round\(selectedProductsCost \* 100\)\)\)/
  );
});
