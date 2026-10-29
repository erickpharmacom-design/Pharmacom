import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/orders/salesExport.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-export-test-'));
const modulePath = path.join(tempDir, 'salesExport.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { buildSalesSheet, columnsForMode, EXPORT_COLUMNS, exportFileName } = await import(pathToFileURL(modulePath).href);

const labels = { tracking: (status) => (status === 'delivered' ? 'Entregue' : status) };

const order = (id, overrides = {}) => ({
  sale_order_id: id,
  created_at: '2026-10-20T14:30:00.000Z',
  client_name: 'Maria Souza',
  client_phone: '5538999990000',
  seller_name: 'Ana',
  order_status: 'em_transito',
  subtotal: 300,
  discount: 30,
  shipping_value: 20,
  insurance_value: 5,
  payment_fee_value: 0,
  total_amount: 295,
  payment_type: 'pix',
  payment_status: 'paid',
  paid_at: '2026-10-20T14:35:00.000Z',
  order_tracking_code: 'ME123',
  order_tracking_status: 'delivered',
  label_printed_at: null,
  products: [
    { name: 'Produto A', brand: 'Marca X', price: 100, quantity: 2, subtotal: 200 },
    { name: 'Produto B', brand: 'Marca Y', price: 100, quantity: 1, subtotal: 100 }
  ],
  ...overrides
});

test('nenhuma coluna expõe dado pessoal além do nome do cliente', () => {
  const keys = EXPORT_COLUMNS.map((column) => column.key).join(' ');
  assert.doesNotMatch(keys, /phone|cpf|email|address|endereco|birth/i);
  const sheet = buildSalesSheet([order(1)], 'order', EXPORT_COLUMNS.map((column) => column.key), labels);
  assert.equal(JSON.stringify(sheet).includes('5538999990000'), false);
});

test('um pedido por linha: valores do pedido, resumo dos produtos e totais', () => {
  const sheet = buildSalesSheet(
    [order(1), order(2, { total_amount: 105, discount: 0, products: [{ name: 'Produto C', brand: '', price: 105, quantity: 1, subtotal: 105 }] })],
    'order',
    ['order_id', 'client_name', 'discount', 'total', 'products_summary', 'units', 'tracking_status', 'payment_type'],
    labels
  );
  assert.deepEqual(sheet.columns.map((column) => column.label), [
    'Pedido', 'Cliente', 'Desconto (R$)', 'Total pago (R$)', 'Forma de pagamento', 'Situação do envio', 'Produtos', 'Unidades'
  ]);
  assert.deepEqual(sheet.rows[0], [1, 'Maria Souza', 30, 295, 'PIX', 'Entregue', '2× Produto A; 1× Produto B', 3]);
  assert.deepEqual(sheet.totals, ['Total', null, 30, 400, null, null, null, 4]);
});

test('um produto por linha repete o pedido e não traz valores do pedido (não somam em dobro)', () => {
  const sheet = buildSalesSheet([order(7)], 'item', ['order_id', 'total', 'product_name', 'product_quantity', 'product_subtotal'], labels);
  assert.deepEqual(sheet.columns.map((column) => column.key), ['order_id', 'product_name', 'product_quantity', 'product_subtotal']);
  assert.deepEqual(sheet.rows, [
    [7, 'Produto A', 2, 200],
    [7, 'Produto B', 1, 100]
  ]);
  assert.deepEqual(sheet.totals, ['Total', null, 3, 300]);
});

test('preço unitário fica fora dos totais', () => {
  const sheet = buildSalesSheet([order(7)], 'item', ['order_id', 'product_price', 'product_subtotal'], labels);
  assert.deepEqual(sheet.totals, ['Total', null, 300]);
});

test('datas guardam o horário local (o Excel não tem fuso)', () => {
  const sheet = buildSalesSheet([order(1)], 'order', ['created_at'], labels);
  const local = new Date('2026-10-20T14:30:00.000Z');
  const [written] = sheet.rows[0];
  assert.equal(written.getUTCHours(), local.getHours());
  assert.equal(written.getUTCMinutes(), local.getMinutes());
});

test('pedido sem produtos ainda aparece no formato por produto', () => {
  const sheet = buildSalesSheet([order(9, { products: [] })], 'item', ['order_id', 'product_name'], labels);
  assert.deepEqual(sheet.rows, [[9, '']]);
});

test('datas viram Date e situações viram texto em português', () => {
  const sheet = buildSalesSheet([order(1, { order_status: 'fulfilled', payment_type: 'credit_card' })], 'order', ['created_at', 'order_status', 'payment_type', 'label_printed'], labels);
  const [created, status, payment, printed] = sheet.rows[0];
  assert.ok(created instanceof Date);
  assert.deepEqual([status, payment, printed], ['Finalizado', 'Cartão', 'Não']);
});

test('colunas por formato e nome do arquivo', () => {
  assert.ok(columnsForMode('order').some((column) => column.key === 'total'));
  assert.ok(!columnsForMode('item').some((column) => column.key === 'total'));
  assert.equal(exportFileName('2026-10-01', '2026-10-28', 'item'), 'vendas_por-produto_2026-10-01_a_2026-10-28.xlsx');
  assert.equal(exportFileName('2026-10-28', '2026-10-28', 'order'), 'vendas_por-pedido_2026-10-28.xlsx');
});
