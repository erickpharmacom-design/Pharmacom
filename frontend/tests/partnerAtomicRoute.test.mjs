import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/services/athletes.service.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile
});
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'partner-atomic-route-test-'));
const moduleCode = transpiled.outputText
  .replace("'@/lib/api'", "'./api.mjs'")
  .replace("'@/utils/payloadGuards'", "'./payloadGuards.mjs'")
  .replace("'@/lib/freshRequests'", "'./freshRequests.mjs'");

await fs.writeFile(path.join(tempDir, 'athletes.mjs'), moduleCode, 'utf8');
await fs.writeFile(
  path.join(tempDir, 'api.mjs'),
  `export const backendClientId = 'test-client';
   export const websiteBackendHost = '';
   export const dashboardWebsiteHost = '';
   export const partnersWebsiteHost = '';
   export const usesOwnDashboardApi = false;
   export const getAccessToken = () => 'test-token';
   export const getErrorMessage = (data) => data?.message || '';
   export const notifyUnauthorized = () => {};
   export let request;
   export const fetchWithAuth = async (endpoint, init) => {
     request = { endpoint, init };
     return new Response(JSON.stringify({ success: true }), { status: 200 });
   };`,
  'utf8'
);
await fs.writeFile(path.join(tempDir, 'freshRequests.mjs'), 'export const freshHeaders = () => ({});', 'utf8');
await fs.writeFile(path.join(tempDir, 'payloadGuards.mjs'), 'export const normalizeOptionalDate = (value) => value;', 'utf8');

const service = await import(pathToFileURL(path.join(tempDir, 'athletes.mjs')).href);
const api = await import(pathToFileURL(path.join(tempDir, 'api.mjs')).href);

test('atomic partner route sends the partner, agreement and stock items together', async () => {
  await service.createPartnerWithProducts({
    name: 'Parceiro Atômico Teste',
    profileType: 'athlete',
    brands: ['Landerlan', 'Cooper Pharma'],
    totalBarterCost: 3000,
    productReceivedDate: '2026-09-01',
    sponsorshipDueDate: '2026-09-30',
    items: [{ productId: '216', quantity: 1 }, { productId: '126', quantity: 1 }],
    userId: ''
  });

  assert.match(api.request.endpoint, /contacts\/create_partner_with_products$/);
  assert.deepEqual(JSON.parse(api.request.init.body), {
    p_name: 'Parceiro Atômico Teste',
    p_profile_type: 'athlete',
    p_product_brands: ['Landerlan', 'Cooper Pharma'],
    p_barter_total_cost: 3000,
    p_product_received_date: '2026-09-01',
    p_sponsorship_expiration_date: '2026-09-30',
    p_items: [{ product_id: 216, quantity: 1 }, { product_id: 126, quantity: 1 }],
    p_user_id: ''
  });
});

test('partner edit route sends only the newly selected products for stock deduction', async () => {
  await service.updatePartnerWithProducts({
    partnerId: '6',
    name: 'Parceiro Teste Atualizado',
    profileType: 'athlete',
    brands: ['Landerlan', 'Cooper Pharma'],
    totalBarterCost: 1500,
    productReceivedDate: '2026-09-05',
    sponsorshipDueDate: '2026-09-30',
    newItems: [{ productId: '216', quantity: 1 }, { productId: '257', quantity: 2 }],
    userId: ''
  });

  assert.match(api.request.endpoint, /contacts\/update_partner_with_products$/);
  assert.deepEqual(JSON.parse(api.request.init.body), {
    p_partner_id: '6',
    p_name: 'Parceiro Teste Atualizado',
    p_product_brands: ['Landerlan', 'Cooper Pharma'],
    p_barter_total_cost: 1500,
    p_product_received_date: '2026-09-05',
    p_sponsorship_expiration_date: '2026-09-30',
    p_new_items: [{ product_id: 216, quantity: 1 }, { product_id: 257, quantity: 2 }],
    p_user_id: ''
  });
});

test('partner edit route sends an empty p_new_items array when no new product is added', async () => {
  await service.updatePartnerWithProducts({
    partnerId: '6',
    name: 'Parceiro Teste Atualizado',
    profileType: 'athlete',
    brands: ['Landerlan'],
    totalBarterCost: 1500,
    productReceivedDate: '2026-09-05',
    sponsorshipDueDate: '2026-10-05',
    newItems: [],
    userId: ''
  });

  const body = JSON.parse(api.request.init.body);
  assert.deepEqual(body.p_new_items, []);
});
