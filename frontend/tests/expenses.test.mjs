import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/finance/expenses.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'expenses-test-'));
const modulePath = path.join(tempDir, 'expenses.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { inTab, payablesSummary, remaining, addMonths, monthShort, lastDayOf, dueDateIn, lastInstallmentDate, installmentTag, categoryLabel } = await import(
  pathToFileURL(modulePath).href
);

const item = (overrides) => ({
  source: 'expense',
  amount: 100,
  paidAmount: 0,
  dueDate: '2026-11-10',
  lastPaidOn: null,
  status: 'open',
  category: 'administrative',
  ...overrides
});

const START = '2026-11-01';
const END = '2026-11-30';

test('abas: vencidas de qualquer data; pagas pelo dia do pagamento', () => {
  const oldOverdue = item({ dueDate: '2026-09-05', status: 'overdue' });
  const paidNow = item({ dueDate: '2026-10-20', status: 'paid', paidAmount: 100, lastPaidOn: '2026-11-02' });
  const future = item({ dueDate: '2026-12-05' });
  assert.equal(inTab(oldOverdue, 'overdue', START, END), true);
  assert.equal(inTab(oldOverdue, 'all', START, END), true);
  assert.equal(inTab(paidNow, 'paid', START, END), true);
  assert.equal(inTab(paidNow, 'all', START, END), false);
  assert.equal(inTab(future, 'open', START, END), false);
  assert.equal(inTab(item({}), 'open', START, END), true);
});

test('resumo: em aberto soma só o que falta pagar', () => {
  const summary = payablesSummary(
    [
      item({ paidAmount: 40 }),
      item({ dueDate: '2026-10-01', status: 'overdue', amount: 250.5 }),
      item({ status: 'paid', paidAmount: 100, lastPaidOn: '2026-11-03' })
    ],
    START,
    END
  );
  assert.deepEqual(summary, { open: { count: 1, total: 60 }, overdue: { count: 1, total: 250.5 }, paid: { count: 1, total: 100 } });
  assert.equal(remaining(item({ paidAmount: 120 })), 0);
});

test('meses: virada de ano, último dia e parcelas', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(monthShort('2026-11'), 'nov/2026');
  assert.equal(lastDayOf('2027-02'), '2027-02-28');
  assert.equal(dueDateIn('2027-02', 31), '2027-02-28');
  assert.equal(lastInstallmentDate('2026-12', 12, 15), '2027-11-15');
  assert.equal(installmentTag(3, 12), '3/12');
  assert.equal(installmentTag(3, null), '');
  assert.equal(categoryLabel('owner_withdrawal'), 'Retirada de sócios');
});
