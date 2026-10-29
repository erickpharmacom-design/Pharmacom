import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/cartQuote.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cart-quote-test-'));
const modulePath = path.join(tempDir, 'cartQuote.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { computeCartQuote } = await import(pathToFileURL(modulePath).href);

const base = { subtotal: 300, shipping: 25, includeInsurance: true, freeShipping: false, freeInsurance: false, discount: null };

test('seguro é 15% de produtos + frete, como no checkout', () => {
  const quote = computeCartQuote(base);
  assert.equal(quote.insurance, 48.75);
  assert.equal(quote.gross, 373.75);
  assert.equal(quote.totalPix, 373.75);
  assert.equal(quote.totalCard, 325);
  assert.equal(quote.sentDiscount, null);
});

test('frete e seguro grátis viram um desconto fixo somado ao do vendedor', () => {
  const quote = computeCartQuote({ ...base, freeShipping: true, freeInsurance: true, discount: { type: 'fixed', value: 30 } });
  assert.equal(quote.freeShippingDiscount, 25);
  assert.equal(quote.freeInsuranceDiscount, 48.75);
  assert.equal(quote.totalDiscount, 103.75);
  assert.equal(quote.totalPix, 270);
  assert.deepEqual(quote.sentDiscount, { type: 'fixed', value: 103.75 });
});

test('percentual do vendedor vira reais sobre a mesma base do checkout', () => {
  const quote = computeCartQuote({ ...base, includeInsurance: false, freeShipping: true, discount: { type: 'percentage', value: 10 } });
  assert.equal(quote.sellerDiscount, 32.5);
  assert.deepEqual(quote.sentDiscount, { type: 'fixed', value: 57.5 });
  assert.equal(quote.totalPix, 267.5);
});

test('sem grátis, o desconto do vendedor segue como foi digitado', () => {
  const quote = computeCartQuote({ ...base, discount: { type: 'percentage', value: 10 } });
  assert.deepEqual(quote.sentDiscount, { type: 'percentage', value: 10 });
});

test('seguro grátis liga o seguro e zera o valor dele', () => {
  const quote = computeCartQuote({ ...base, includeInsurance: false, freeInsurance: true });
  assert.equal(quote.insurance, 48.75);
  assert.equal(quote.totalPix, 325);
});

test('frete grátis sem frete conhecido bloqueia o envio', () => {
  const quote = computeCartQuote({ ...base, shipping: null, freeShipping: true });
  assert.equal(quote.missingShipping, true);
  assert.equal(computeCartQuote({ ...base, shipping: null }).missingShipping, false);
});

test('desconto nunca passa do total', () => {
  const quote = computeCartQuote({ ...base, freeShipping: true, discount: { type: 'fixed', value: 1000 } });
  assert.equal(quote.totalDiscount, quote.gross);
  assert.equal(quote.totalPix, 0);
});
