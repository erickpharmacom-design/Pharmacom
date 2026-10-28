import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/services/catalog.service.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: sourceFile,
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'manual-catalog-route-test-'));
const moduleCode = transpiled.outputText
  .replace("'@/lib/api'", "'./api.mjs'")
  .replace("'@/utils/manualSale'", "'./manualSale.mjs'");

await fs.writeFile(path.join(tempDir, 'catalog.mjs'), moduleCode, 'utf8');
await fs.writeFile(
  path.join(tempDir, 'api.mjs'),
  `export const backendClientId = 'test-client';
   export const websiteBackendHost = 'https://hyperflow.example/website';
   export const operationsWebsiteHost = 'https://api.example/website';
   export const getAccessToken = () => 'test-token';
   export const getCurrentUserId = () => 'user-1';
   export const getCurrentUserName = () => 'Usuário Teste';
   export const getErrorMessage = (data) => data?.message || '';`,
  'utf8',
);
await fs.writeFile(
  path.join(tempDir, 'manualSale.mjs'),
  `export const buildManualSaleInsuranceFields = () => ({});
   export const calculateManualSaleDiscount = () => 0;
   export const calculateManualSaleGrandTotal = () => 0;
   export const calculateManualSaleTotals = () => ({ subtotal: 0 });
   export const isCompleteManualSaleAddress = () => true;
   export const normalizeManualSaleSellerId = (value) => value;`,
  'utf8',
);

const { sendManualCatalog } = await import(pathToFileURL(path.join(tempDir, 'catalog.mjs')).href);

test('envio manual usa a ponte de operações que dispara enviar_carrinho', async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (endpoint, init) => {
    requests.push({ endpoint, init });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  try {
    await sendManualCatalog(
      [{ id: 7, quantity: 2 }],
      '(11) 99999-0000',
      { includeInsurance: false, sendProductsToClient: true },
    );

    assert.equal(requests[0].endpoint, 'https://api.example/website/catalog/send_manual_catalog');
    assert.equal(requests[0].init.headers.client_id, 'test-client');
    assert.deepEqual(JSON.parse(requests[0].init.body), {
      user_phone: '11999990000',
      catalog_id: '955507900848313',
      include_insurance: false,
      include_discount: false,
      products: [{ id: '7', quantity: 2 }],
      user_id: 'user-1',
      phone: '11999990000',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
