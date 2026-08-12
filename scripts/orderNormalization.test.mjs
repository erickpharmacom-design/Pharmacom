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

const { findTrackingValue, getExplicitDiscountSource } = await import(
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
