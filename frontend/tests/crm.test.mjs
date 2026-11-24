import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/pages/crm/crm.ts');
const transpiled = ts.transpileModule(await fs.readFile(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crm-test-'));
const modulePath = path.join(tempDir, 'crm.mjs');
await fs.writeFile(modulePath, transpiled.outputText, 'utf8');
const { cleanFilters, activeFilterCount, toCsv, phoneDigits, clientExportRow, describeFilters, previewVariables, CLIENT_EXPORT_COLUMNS } = await import(
  pathToFileURL(modulePath).href
);

test('filtros vazios não vão para o backend nem mudam o cache', () => {
  assert.deepEqual(
    cleanFilters({ segments: [], search: '  ', min_revenue: null, only_contactable: false, consents: ['opt_in'], max_orders: 0, purchased_from: '' }),
    { consents: ['opt_in'], max_orders: 0 }
  );
  assert.deepEqual(cleanFilters({ search: ' Claudia ' }), { search: 'Claudia' });
  // A data do snapshot não conta como filtro "ativo" no botão.
  assert.equal(activeFilterCount({ reference_date: '2026-11-24', segments: ['gold'] }), 1);
});

test('CSV: ponto e vírgula, BOM, aspas, decimal com vírgula e sem fórmula injetada', () => {
  const csv = toCsv(['Cliente', 'Faturamento'], [['Ana; "A"', 1234.5], ['=HYPERLINK("x")', null]]);
  assert.ok(csv.startsWith('﻿'));
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(lines[0], 'Cliente;Faturamento');
  assert.equal(lines[1], '"Ana; ""A""";1234,5');
  assert.equal(lines[2], `"'=HYPERLINK(""x"")";`);
});

test('telefone na exportação ganha DDI 55 quando falta', () => {
  assert.equal(phoneDigits('(11) 99910-5888'), '5511999105888');
  assert.equal(phoneDigits('5511999105888'), '5511999105888');
  assert.equal(phoneDigits(null), '');
});

test('linha da exportação segue as colunas', () => {
  const row = clientExportRow({
    clientId: 381, name: 'Claudia Teixeira', phone: '5511999105888', email: null, isActive: true, segment: 'gold', previousSegment: 'silver',
    movement: 'up', score: 0.9, position: 1, baseSize: 342, revenue: 8647, orders: 3, profit: 2000, firstPurchase: '2026-10-22',
    lastPurchase: '2026-11-10', daysSinceLast: 14, consent: 'opt_in', consentUpdatedAt: null, channel: 'eligible'
  });
  assert.equal(row.length, CLIENT_EXPORT_COLUMNS.length);
  assert.deepEqual(row.slice(0, 6), ['Claudia Teixeira', '5511999105888', '', 'Ouro', 'Prata', 'Subiu']);
  assert.deepEqual(row.slice(-2), ['Aceitou', 'Pode receber']);
});

test('filtros da campanha em texto', () => {
  assert.deepEqual(describeFilters({ segments: ['gold', 'none'], min_revenue: 500, max_days_since: 90, only_contactable: true }), [
    'Segmento: Ouro, Sem compra',
    'Faturamento: a partir de R$ 500',
    'Dias sem comprar: até 90',
    'Só quem pode receber WhatsApp'
  ]);
  assert.equal(previewVariables(['Claudia', 'Ouro']), '{{1}} = Claudia · {{2}} = Ouro');
});
