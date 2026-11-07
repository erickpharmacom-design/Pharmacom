import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/finance/reconciliation.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reconciliation-test-'));
const modulePath = path.join(tempDir, 'reconciliation.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { actionsFor, decisionProblem, fromSuggestion, lineWhen, toApplyItem, withAction } = await import(pathToFileURL(modulePath).href);

const suggestion = (overrides) => ({
  action: 'sale',
  selected: true,
  transactionId: null,
  paymentId: 7,
  counterpartLineId: null,
  expenseId: null,
  category: null,
  ...overrides
});

test('sugestão vira a escolha inicial; sem sugestão, entra como Outros desmarcada', () => {
  assert.deepEqual(fromSuggestion(suggestion({}), 100), {
    selected: true,
    action: 'sale',
    transactionId: null,
    paymentId: 7,
    counterpartLineId: null,
    expenseId: null,
    category: null
  });
  const empty = fromSuggestion(null, -50);
  assert.deepEqual([empty.action, empty.selected, empty.category], ['other', false, 'Outros']);
  assert.equal(fromSuggestion(suggestion({ action: 'external_transfer' }), -600).category, 'Transferência para outro banco');
});

test('trocar de ação põe a categoria certa e só envia o campo da ação', () => {
  const start = fromSuggestion(suggestion({}), -600);
  const withdrawal = withAction(start, 'withdrawal', -600);
  assert.equal(withdrawal.category, 'Retirada de sócio');
  assert.deepEqual(toApplyItem(3, withdrawal), { lineId: 3, action: 'withdrawal', category: 'Retirada de sócio' });
  assert.deepEqual(toApplyItem(3, start), { lineId: 3, action: 'sale', paymentId: 7 });
  assert.deepEqual(toApplyItem(3, withAction(start, 'ignore', -600)), { lineId: 3, action: 'ignore' });
});

test('falta escolher: venda, movimentação, outra ponta, despesa ou categoria', () => {
  const base = fromSuggestion(suggestion({ paymentId: null }), 10);
  assert.equal(decisionProblem(base), 'Escolha a venda');
  assert.equal(decisionProblem(withAction(base, 'transfer', 10)), 'Escolha a linha da outra conta');
  assert.equal(decisionProblem({ ...withAction(base, 'other', 10), category: ' ' }), 'Escolha a categoria');
  assert.equal(decisionProblem(withAction(base, 'ignore', 10)), null);
});

test('entrada não paga despesa nem é retirada; saída não liga a venda', () => {
  assert.equal(actionsFor(10).includes('sale'), true);
  assert.equal(actionsFor(10).includes('withdrawal'), false);
  assert.equal(actionsFor(-10).includes('sale'), false);
  assert.equal(actionsFor(-10).includes('expense'), true);
});

test('data em Brasília, com hora só quando o banco manda', () => {
  assert.equal(lineWhen('2026-11-07T15:27:01.000Z', true), '07/11/26 12:27');
  assert.equal(lineWhen('2026-11-06T04:28:01.000Z', false), '06/11/26');
});
