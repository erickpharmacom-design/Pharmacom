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
const { inTab, payablesSummary, remaining, addMonths, monthShort, lastDayOf, dueDateIn, lastInstallmentDate, installmentTag, categoryLabel, choiceValue, parseChoice, categoryOptions, expenseCategoryName, matchesCategoryFilter } = await import(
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

test('categorias cadastradas: escolha, rótulo e filtro seguem o grupo', () => {
  const customs = [
    { id: 7, name: 'Combustível', group: 'operational', isActive: true, usageCount: 2 },
    { id: 8, name: 'Antiga', group: 'operational', isActive: false, usageCount: 0 },
    { id: 9, name: 'Brindes', group: 'marketing', isActive: true, usageCount: 0 }
  ];
  assert.equal(choiceValue('operational', null), 'g:operational');
  assert.equal(choiceValue('operational', 7), 'c:7');
  assert.deepEqual(parseChoice('c:7', customs), { category: 'operational', subcategoryId: 7 });
  assert.deepEqual(parseChoice('g:taxes', customs), { category: 'taxes', subcategoryId: null });
  // Categoria que sumiu da lista cai no padrão, sem quebrar o formulário.
  assert.deepEqual(parseChoice('c:99', customs), { category: 'administrative', subcategoryId: null });
  // Desativada só aparece quando é a escolhida (despesa antiga).
  const operational = (selected) => categoryOptions(customs, selected).find((entry) => entry.group.value === 'operational').customs.map((entry) => entry.id);
  assert.deepEqual(operational(null), [7]);
  assert.deepEqual(operational(8), [7, 8]);
  assert.equal(expenseCategoryName({ category: 'operational', subcategoryId: 7 }, customs), 'Combustível');
  assert.equal(expenseCategoryName({ category: 'operational', subcategoryId: null }, customs), 'Operacional');
  assert.equal(expenseCategoryName({ category: 'operational', subcategoryId: 99 }, customs), 'Operacional');
  const gas = { category: 'operational', subcategoryId: 7 };
  const generic = { category: 'operational', subcategoryId: null };
  assert.deepEqual([matchesCategoryFilter(gas, ''), matchesCategoryFilter(gas, 'g:operational'), matchesCategoryFilter(gas, 'c:7'), matchesCategoryFilter(generic, 'c:7'), matchesCategoryFilter(gas, 'g:marketing')], [true, true, true, false, false]);
});
