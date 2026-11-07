import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/finance/salePayment.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'salepay-test-'));
const modulePath = path.join(tempDir, 'salePayment.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { feePctFor, chargeFor, defaultAccountFor, draftProblem, toTermsBody, receivablesSummary, dueText } = await import(pathToFileURL(modulePath).href);

const fees = [{ accountId: 2, method: 'credit_card', installments: 3, feePct: 7.54 }];
const accounts = [
  { id: 1, name: 'Mercado Pago', isCentral: true, openingDate: '2026-11-07' },
  { id: 2, name: 'InfinitePay', isCentral: false, openingDate: '2026-11-07' }
];

test('cartão 3x com 7,54%: cliente paga pedido + taxa, faturamento = pedido', () => {
  const pct = feePctFor(fees, { method: 'credit_card', accountId: 2, installments: 3 });
  assert.equal(pct, 7.54);
  assert.deepEqual(chargeFor(1000, pct), { fee: 75.4, total: 1075.4 });
  assert.equal(feePctFor(fees, { method: 'pix', accountId: 2, installments: 1 }), 0);
});

test('conta sugerida: cartão na InfinitePay, Pix no caixa central', () => {
  assert.equal(defaultAccountFor('credit_card', accounts), 2);
  assert.equal(defaultAccountFor('pix', accounts), 1);
  assert.equal(defaultAccountFor('fiado', accounts), null);
});

test('validação e corpo enviado', () => {
  const ctx = { today: '2026-11-08', includeDelivery: false };
  assert.match(draftProblem({ method: 'fiado', accountId: null, installments: 1, dueDate: '' }, ctx), /vencimento/);
  assert.match(draftProblem({ method: 'fiado', accountId: null, installments: 1, dueDate: '2026-11-20' }, { ...ctx, includeDelivery: true }), /sem entrega/);
  assert.equal(draftProblem({ method: 'pix', accountId: 1, installments: 1, dueDate: '' }, ctx), null);
  assert.deepEqual(toTermsBody({ method: 'credit_card', accountId: 2, installments: 6, dueDate: 'x' }), { method: 'credit_card', account_id: 2, installments: 6, due_date: null });
  assert.deepEqual(toTermsBody({ method: 'fiado', accountId: 2, installments: 6, dueDate: '2026-11-20' }), { method: 'fiado', account_id: null, installments: 1, due_date: '2026-11-20' });
});

test('contas a receber: cards e texto do vencimento', () => {
  const summary = receivablesSummary([
    { status: 'open', openAmount: 100 },
    { status: 'due_today', openAmount: 50 },
    { status: 'overdue', openAmount: 30.5 },
    { status: 'settled', openAmount: 0 }
  ]);
  assert.deepEqual(summary, { open: { count: 3, total: 180.5 }, dueToday: { count: 1, total: 50 }, overdue: { count: 1, total: 30.5 } });
  assert.equal(dueText('overdue', '2026-11-01', 7), 'Vencido há 7 dias');
  assert.equal(dueText('open', '2026-11-12', 0), 'Vence em 12/11');
});
