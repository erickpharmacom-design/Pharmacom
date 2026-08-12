import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/orderNormalization.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'order-normalization-test-'));
const tempModulePath = path.join(tempDir, 'orderNormalization.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { calculateOrderFinalAmount, findTrackingValue, getExplicitDiscountSource, resolveOrderDiscount } = await import(
  pathToFileURL(tempModulePath).href
);

test('tracking lookup ignores unrelated generic fields', () => {
  const payload = {
    code: 'CLIENT-123',
    number: 'ORDER-456',
    status: 'paid',
    state: 'SP',
    shipment: { tracking_code: 'BR123456789' }
  };

  assert.equal(findTrackingValue(payload, ['tracking_code']), 'BR123456789');
  assert.equal(findTrackingValue(payload, ['tracking_status']), null);
});

test('tracking lookup does not crawl unrelated nested records', () => {
  const payload = {
    client: { tracking_code: 'NOT-A-SHIPMENT' },
    delivery: { tracking_code: 'VALID-TRACKING' }
  };

  assert.equal(findTrackingValue(payload, ['tracking_code']), 'VALID-TRACKING');
});

test('discount normalization only uses explicit API fields', () => {
  assert.equal(getExplicitDiscountSource({ subtotal: 150, total_amount: 140 }), undefined);
  assert.equal(getExplicitDiscountSource({ discount_amount: 10 }), 10);
});

test('discount resolution preserves a positive explicit value', () => {
  assert.equal(resolveOrderDiscount({
    explicitDiscount: 12.5,
    subtotal: 90,
    shippingValue: 0,
    insuranceValue: 0,
    paymentFeeValue: 0,
    totalAmount: 75,
  }), 12.5);
});

test('discount resolution recovers a discount when a legacy API returns zero', () => {
  assert.equal(resolveOrderDiscount({
    explicitDiscount: 0,
    subtotal: 90,
    shippingValue: 0,
    insuranceValue: 0,
    paymentFeeValue: 0,
    totalAmount: 75,
  }), 15);
});

test('discount resolution includes insurance in the gross amount', () => {
  assert.equal(resolveOrderDiscount({
    explicitDiscount: null,
    subtotal: 90,
    shippingValue: 0,
    insuranceValue: 0,
    paymentFeeValue: 0,
    totalAmount: 75,
  }), 15);
  assert.equal(resolveOrderDiscount({
    explicitDiscount: null,
    subtotal: 1610,
    shippingValue: 40,
    insuranceValue: 0,
    paymentFeeValue: 0,
    totalAmount: 1227,
  }), 423);
});

test('discount resolution matches sale 356 without double-counting insurance', () => {
  assert.equal(resolveOrderDiscount({
    explicitDiscount: null,
    subtotal: 580,
    shippingValue: 40,
    insuranceValue: 20,
    paymentFeeValue: 0,
    totalAmount: 600,
  }), 40);
});

test('final amount includes freight and insurance after discount', () => {
  assert.equal(calculateOrderFinalAmount({
    subtotal: 90,
    discount: 15,
    shippingValue: 0,
    insuranceValue: 13.5,
    paymentFeeValue: 0,
  }), 88.5);
  assert.equal(calculateOrderFinalAmount({
    subtotal: 90,
    discount: 50,
    shippingValue: 40,
    insuranceValue: 13.5,
    paymentFeeValue: 0,
  }), 93.5);
});
