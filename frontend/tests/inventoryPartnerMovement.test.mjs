import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/services/inventory.service.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const testableSource = sourceCode.replace(
  /const getEnv = \(key: string\) => import\.meta\.env\[key as keyof ImportMetaEnv\] as string \| undefined;/,
  'const getEnv = (_key: string) => undefined;'
);
const transpiled = ts.transpileModule(testableSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'inventory-partner-movement-test-'));
const moduleCode = transpiled.outputText
  .replace("'@/services/products.service'", "'./products.mjs'")
  .replace("'@/utils/payloadGuards'", "'./payloadGuards.mjs'")
  .replace("'@/lib/api'", "'./api.mjs'");

await fs.writeFile(path.join(tempDir, 'inventory.mjs'), moduleCode, 'utf8');
await fs.writeFile(path.join(tempDir, 'products.mjs'), 'export const clearProductsCatalogCache = () => {}; export const getProductsCatalog = async () => [];', 'utf8');
await fs.writeFile(path.join(tempDir, 'payloadGuards.mjs'), 'export const normalizeOptionalDate = (value) => value; export const sanitizeDateLikeFields = (value) => value;', 'utf8');
await fs.writeFile(path.join(tempDir, 'api.mjs'), `export const backendClientId = ''; export const websiteBackendHost = ''; export const operationsWebsiteHost = ''; export const usesOwnOperationsApi = false; export const getAccessToken = () => ''; export const getCurrentUserId = () => ''; export const getErrorMessage = () => ''; export const notifyUnauthorized = () => {}; export const parseNumberSafe = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback; export const fetchWithAuth = async () => new Response('{}');`, 'utf8');

const { extractStockMovements } = await import(pathToFileURL(path.join(tempDir, 'inventory.mjs')).href);

test('maps a partner product payment as an inventory outflow', () => {
  const [movement] = extractStockMovements([{
    id: 774,
    product: { id: 52, name: 'Primobolam - 10ml / 100mg (Enantato de Metenolona)' },
    movement: { id: 6, name: 'Pagamento de Parceiro', operation: 'out' },
    quantity: '-1.000',
    unit_cost: '250.00',
    reference_type: 'partner_product_payment',
    reference_id: 7,
    observation: 'Entrega em permuta para parceiro: teste sraetas',
    moved_at: '2026-08-27 20:44:55.381504+00'
  }]);

  assert.equal(movement.productId, '52');
  assert.equal(movement.type, 'partner_payment');
  assert.equal(movement.operation, 'out');
  assert.equal(movement.quantity, -1);
  assert.equal(movement.unitCost, 250);
  assert.equal(movement.referenceType, 'partner_product_payment');
  assert.equal(movement.note, 'Entrega em permuta para parceiro: teste sraetas');
});
