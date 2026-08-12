import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/manualSale.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'manual-sale-test-'));
const tempModulePath = path.join(tempDir, 'manualSale.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const {
  buildManualSaleInsuranceFields,
  calculateManualSaleGrandTotal,
  calculateManualSaleInsurance,
  calculateManualSaleTotals,
  isCompleteManualSaleAddress,
  normalizeManualPercentageInput,
  normalizeManualSaleSellerId,
  parseManualSaleDiscount,
  parseManualSaleInsuranceBase,
  parseManualSaleShippingValue,
} = await import(
  pathToFileURL(tempModulePath).href
);

test('manual sale total includes quantities and applies a fixed discount', () => {
  const totals = calculateManualSaleTotals(
    [
      { price: 240, quantity: 2 },
      { price: 90, quantity: 1 }
    ],
    { type: 'fixed', value: 70 }
  );

  assert.deepEqual(totals, {
    subtotal: 570,
    discount: 70,
    total: 500
  });
});

test('insurance base can use the final total after percentage discount', () => {
  const totals = calculateManualSaleTotals(
    [{ price: 600, quantity: 1 }],
    { type: 'percentage', value: 10 }
  );

  assert.equal(totals.total, 540);
});

test('insurance uses the seller-provided base and calculates fifteen percent', () => {
  const insuranceBase = parseManualSaleInsuranceBase('125050');

  assert.equal(insuranceBase, 1250.5);
  assert.equal(calculateManualSaleInsurance(insuranceBase), 187.58);
});

test('manual sale payload sends fifteen percent as the insurance charge', () => {
  assert.deepEqual(buildManualSaleInsuranceFields(true, 150), {
    insurance_base_value: 22.5,
    insurance_rate: 15,
    insurance_value: 22.5
  });
});

test('manual sale grand total adds freight and insurance after discount', () => {
  assert.equal(calculateManualSaleGrandTotal(200, 30, 22.5), 252.5);
});

test('manual sale freight parses a positive currency input', () => {
  assert.equal(parseManualSaleShippingValue('3050'), 30.5);
  assert.throws(() => parseManualSaleShippingValue(''), /frete maior que zero/);
});

test('manual sale rejects an empty seller instead of coercing it to zero', () => {
  assert.equal(normalizeManualSaleSellerId(''), undefined);
  assert.equal(normalizeManualSaleSellerId('   '), undefined);
  assert.equal(normalizeManualSaleSellerId('12'), 12);
});

test('manual sale requires a complete delivery address', () => {
  assert.equal(isCompleteManualSaleAddress(undefined), false);
  assert.equal(isCompleteManualSaleAddress({ zipCode: '', street: '', number: '' }), false);
  assert.equal(isCompleteManualSaleAddress({
    zipCode: '30110-028',
    street: 'Rua da Bahia',
    number: '100',
    neighborhood: 'Centro',
    city: 'Belo Horizonte',
    state: 'MG'
  }), true);
});

test('insurance requires a positive manual base', () => {
  assert.throws(
    () => parseManualSaleInsuranceBase(''),
    /valor total usado no cálculo do seguro/
  );
});

test('percentage input keeps one decimal separator with two decimal places', () => {
  assert.equal(normalizeManualPercentageInput('12,345.6abc'), '12.34');
});

test('discount parser treats fixed values as cents', () => {
  assert.deepEqual(parseManualSaleDiscount(true, 'fixed', '2500'), {
    type: 'fixed',
    value: 25
  });
});

test('discount parser rejects 100 percent', () => {
  assert.throws(
    () => parseManualSaleDiscount(true, 'percentage', '100'),
    /menor que 100%/
  );
});
