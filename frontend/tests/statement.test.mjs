import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/finance/statement.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'statement-test-'));
const modulePath = path.join(tempDir, 'statement.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { lineTitle, isManual, runningBalances, periodTotals } = await import(pathToFileURL(modulePath).href);

const line = (overrides) => ({ type: 'in', amount: 10, category: 'Aporte de sócio', referenceType: null, transferId: null, counterpartAccount: null, ...overrides });

test('títulos: transferência mostra a outra conta; categorias do sistema em português', () => {
  assert.equal(lineTitle(line({ type: 'out', transferId: 'x', category: 'transfer', counterpartAccount: 'Mercado Pago' })), 'Transferência para Mercado Pago');
  assert.equal(lineTitle(line({ transferId: 'x', category: 'transfer', counterpartAccount: 'PicPay' })), 'Transferência de PicPay');
  assert.equal(lineTitle(line({ category: 'partner_payment', referenceType: 'partner_payment' })), 'Pagamento a parceiro');
  assert.equal(lineTitle(line({})), 'Aporte de sócio');
});

test('só lançamento manual pode ser removido no extrato', () => {
  assert.equal(isManual(line({})), true);
  assert.equal(isManual(line({ referenceType: 'partner_payment' })), false);
});

test('saldo linha a linha a partir do saldo do início do período', () => {
  assert.deepEqual(runningBalances(100, [line({ amount: 50.1 }), line({ type: 'out', amount: 30.05 })]), [150.1, 120.05]);
  assert.deepEqual(runningBalances(null, [line({})]), [null]);
});

test('com todas as contas, transferência não conta como entrada nem saída', () => {
  const lines = [line({ amount: 100 }), line({ type: 'out', amount: 40, transferId: 't' }), line({ amount: 40, transferId: 't' }), line({ type: 'out', amount: 5 })];
  assert.deepEqual(periodTotals(lines, true), { in: 100, out: 5 });
  assert.deepEqual(periodTotals(lines, false), { in: 140, out: 45 });
});
