import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { CepClient } from '../src/cep/viacep.client.js';
import type { ContactsRepository } from '../src/contacts/contacts.repository.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN } from './helpers.js';

const pgError = (message: string, code: string) => Object.assign(new Error(message), { code });

function makeContactsRepo(overrides: Partial<ContactsRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track =
    (name: string, value: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, args]);
      return value;
    };
  const repo: ContactsRepository = {
    getClients: track('getClients', [{ id: 1, full_name: 'Ana', total_count: 1 }]),
    createClient: track('createClient', { id: 10 }),
    createOrUpdateClient: track('createOrUpdateClient', { id: 11 }),
    deactivateClient: track('deactivateClient', { success: true, message: 'Cliente inativado' }) as ContactsRepository['deactivateClient'],
    getSuppliers: track('getSuppliers', [{ id: 2, company_name: 'Lab' }]),
    createSupplier: track('createSupplier', { id: 20 }),
    createOrUpdateSupplier: track('createOrUpdateSupplier', { id: 21 }),
    deactivateSupplier: track('deactivateSupplier', { success: true, message: 'Fornecedor inativado' }) as ContactsRepository['deactivateSupplier'],
    getSellers: track('getSellers', [{ id: 3, name: 'Erick' }]),
    searchClientsWithAddress: track('searchClientsWithAddress', [{ client_id: 1, full_name: 'Ana', phone: '5511999990000' }]),
    birthdaysInMonth: track('birthdaysInMonth', [{ client_id: '1', full_name: 'Ana', phone: '5511999990000', day: 3, age: 30 }]) as ContactsRepository['birthdaysInMonth'],
    ...overrides,
  };
  return { repo, calls };
}

const ADDRESS = { cep: '01001-000', logradouro: 'Praça da Sé', complemento: '', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' };

async function appWith({
  contacts = makeContactsRepo(),
  cep = { lookup: async () => ADDRESS } as CepClient,
} = {}) {
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    contactsRepo: contacts.repo,
    cepClient: cep,
  });
  return { app, calls: contacts.calls };
}

const post = (url: string, payload?: unknown, headers: Record<string, string> = AUTH_HEADERS) =>
  ({ method: 'POST' as const, url: `/website${url}`, headers, ...(payload === undefined ? {} : { payload: payload as object }) });

const CLIENT_BODY = {
  contact_type_id: '1',
  seller_id: '2',
  full_name: 'Ana Souza',
  cpf: '12345678901',
  birth_date: null,
  email: 'ana@x.com',
  phone: '5511999990000',
  main_city: 'São Paulo',
};

test('get_clients repassa página, por página e id e devolve a lista', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/get_clients', { client_id: 7, page: 2, per_page: 30 }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ id: 1, full_name: 'Ana', total_count: 1 }]);
  assert.deepEqual(calls, [['getClients', [{ page: 2, limit: 30, clientId: '7' }]]]);
  await app.close();
});

test('get_clients sem filtros usa página 1 e 20 por página', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('/clients/get_clients', {}));
  assert.deepEqual(calls, [['getClients', [{ page: 1, limit: 20, clientId: null }]]]);
  await app.close();
});

test('create_client cria e responde no formato que o front aceita', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/create_client', { ...CLIENT_BODY, is_active: true }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Cliente cadastrado com sucesso.', payload: [{ id: 10 }] });
  assert.deepEqual(calls, [['createClient', [{ ...CLIENT_BODY, is_active: true }]]]);
  await app.close();
});

test('create_or_update_client salva', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/create_or_update_client', { ...CLIENT_BODY, is_active: true }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Cliente salvo com sucesso.', payload: [{ id: 11 }] });
  assert.equal(calls[0][0], 'createOrUpdateClient');
  await app.close();
});

test('erro de regra do banco (RAISE) volta como mensagem legível', async () => {
  const contacts = makeContactsRepo({
    createOrUpdateClient: async () => { throw pgError('CPF é obrigatório para criar/atualizar o cliente', 'P0001'); },
  });
  const { app } = await appWith({ contacts });
  const res = await app.inject(post('/clients/create_or_update_client', CLIENT_BODY));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'CPF é obrigatório para criar/atualizar o cliente' });
  await app.close();
});

test('cadastro duplicado (23505) responde 409', async () => {
  const contacts = makeContactsRepo({ createClient: async () => { throw pgError('duplicate key', '23505'); } });
  const { app } = await appWith({ contacts });
  const res = await app.inject(post('/clients/create_client', CLIENT_BODY));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json(), { success: false, message: 'Já existe um cadastro com esses dados.' });
  await app.close();
});

test('referência inexistente (23503) e dado com formato errado (22P02) respondem 400', async () => {
  for (const code of ['23503', '22P02']) {
    const contacts = makeContactsRepo({ createClient: async () => { throw pgError('x', code); } });
    const { app } = await appWith({ contacts });
    const res = await app.inject(post('/clients/create_client', CLIENT_BODY));
    assert.equal(res.statusCode, 400, code);
    assert.equal(res.json().success, false);
    await app.close();
  }
});

test('deactivate_client inativa e repassa a mensagem', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/deactivate_client', { client_id: 5 }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Cliente inativado', payload: [{ success: true, message: 'Cliente inativado' }] });
  assert.deepEqual(calls, [['deactivateClient', ['5']]]);
  await app.close();
});

test('deactivate recusado pelo banco responde 404 em português', async () => {
  const contacts = makeContactsRepo({ deactivateSupplier: async () => ({ success: false, message: 'Fornecedor não encontrado' }) });
  const { app } = await appWith({ contacts });
  const res = await app.inject(post('/suppliers/deactivate_supplier', { supplier_id: '8' }));
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { success: false, message: 'Fornecedor não encontrado.' });
  await app.close();
});

test('get_suppliers aceita corpo vazio com Content-Type JSON (como o front envia)', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject({
    method: 'POST',
    url: '/website/suppliers/get_suppliers',
    headers: AUTH_HEADERS,
    payload: '',
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ id: 2, company_name: 'Lab' }]);
  assert.deepEqual(calls, [['getSuppliers', []]]);
  await app.close();
});

test('create_supplier e create_or_update_supplier', async () => {
  const { app, calls } = await appWith();
  const body = { contact_type_id: 3, company_name: 'Lab LTDA', document: '12345678000199', is_active: true };
  assert.deepEqual((await app.inject(post('/suppliers/create_supplier', body))).json(), {
    success: true,
    message: 'Fornecedor cadastrado com sucesso.',
    payload: [{ id: 20 }],
  });
  assert.deepEqual((await app.inject(post('/suppliers/create_or_update_supplier', body))).json(), {
    success: true,
    message: 'Fornecedor salvo com sucesso.',
    payload: [{ id: 21 }],
  });
  assert.deepEqual(calls.map(([name]) => name), ['createSupplier', 'createOrUpdateSupplier']);
  await app.close();
});

test('get_sellers repassa os filtros p_*', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/sellers/get_sellers', {
    p_id: null, p_name: null, p_email: null, p_phone: null, p_is_active: null, p_limit: 100, p_offset: 200,
  }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ id: 3, name: 'Erick' }]);
  assert.deepEqual(calls, [['getSellers', [{ id: null, name: null, email: null, phone: null, isActive: null, limit: 100, offset: 200 }]]]);
  await app.close();
});

test('CEP: devolve o endereço em "return" (aceita cep ou zip_code)', async () => {
  const lookups: string[] = [];
  const { app } = await appWith({ cep: { lookup: async (cep) => { lookups.push(cep); return ADDRESS; } } });
  for (const body of [{ cep: '01001-000' }, { zip_code: '01001000' }]) {
    const res = await app.inject(post('/clients/get-address-by-cep', body));
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { success: true, return: ADDRESS });
  }
  assert.deepEqual(lookups, ['01001000']);
  await app.close();
});

test('CEP inválido responde 400 e inexistente 404', async () => {
  const { app } = await appWith({ cep: { lookup: async () => null } });
  const invalid = await app.inject(post('/clients/get-address-by-cep', { cep: '123' }));
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(invalid.json(), { success: false, message: 'CEP inválido. Informe 8 dígitos.' });
  const missing = await app.inject(post('/clients/get-address-by-cep', { cep: '99999999' }));
  assert.equal(missing.statusCode, 404);
  assert.deepEqual(missing.json(), { success: false, message: 'CEP não encontrado.' });
  await app.close();
});

test('falha do ViaCEP responde 502', async () => {
  const { app } = await appWith({ cep: { lookup: async () => { throw new Error('ViaCEP respondeu 500'); } } });
  const res = await app.inject(post('/clients/get-address-by-cep', { cep: '01001000' }));
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.json(), { success: false, message: 'Não foi possível consultar o CEP agora. Tente novamente.' });
  await app.close();
});

test('todas as rotas de contatos exigem login', async () => {
  const { app, calls } = await appWith();
  const urls = [
    '/clients/get_clients', '/clients/create_client', '/clients/create_or_update_client', '/clients/deactivate_client',
    '/clients/get-address-by-cep', '/suppliers/get_suppliers', '/suppliers/create_supplier',
    '/suppliers/create_or_update_supplier', '/suppliers/deactivate_supplier', '/sellers/get_sellers',
  ];
  for (const url of urls) {
    assert.equal((await app.inject(post(url, {}, HEADERS))).statusCode, 401, url);
  }
  assert.deepEqual(calls, []);
  await app.close();
});

test('campos com tipo errado respondem 400 sem tocar no banco', async () => {
  const { app, calls } = await appWith();
  const invalid: Array<[string, unknown]> = [
    ['/clients/get_clients', { page: 'abc' }],
    ['/clients/get_clients', { per_page: 0 }],
    ['/clients/deactivate_client', {}],
    ['/clients/create_client', { ...CLIENT_BODY, full_name: 'x'.repeat(501) }],
    ['/clients/create_client', { ...CLIENT_BODY, is_active: 'talvez' }],
  ];
  for (const [url, body] of invalid) {
    const res = await app.inject(post(url, body));
    assert.equal(res.statusCode, 400, `${url} ${JSON.stringify(body)}`);
  }
  assert.deepEqual(calls, []);
  await app.close();
});

test('ids grandes chegam ao banco sem perder precisão', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('/clients/deactivate_client', { client_id: '123456789012345678' }));
  assert.deepEqual(calls, [['deactivateClient', ['123456789012345678']]]);
  await app.close();
});

test('client_id null em get_clients é aceito como "sem filtro"', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/get_clients', { client_id: null }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls, [['getClients', [{ page: 1, limit: 20, clientId: null }]]]);
  await app.close();
});

test('mensagens internas do banco não chegam ao usuário', async () => {
  for (const message of ['Apenas service_role pode executar esta função', 'contact_type_id 9 não encontrado em contacts.contact_types']) {
    const contacts = makeContactsRepo({ createSupplier: async () => { throw pgError(message, 'P0001'); } });
    const { app } = await appWith({ contacts });
    const res = await app.inject(post('/suppliers/create_supplier', { company_name: 'X' }));
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { success: false, message: 'Não foi possível salvar. Revise os dados e tente novamente.' });
    await app.close();
  }
});

test('inativar cadastro inexistente responde 404 em português', async () => {
  const contacts = makeContactsRepo({ deactivateClient: async () => ({ success: false, message: 'client not found' }) });
  const { app } = await appWith({ contacts });
  const res = await app.inject(post('/clients/deactivate_client', { client_id: 99 }));
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { success: false, message: 'Cliente não encontrado.' });
  await app.close();
});

test('is_active null fica null (o banco aplica o padrão "ativo")', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('/clients/create_client', { ...CLIENT_BODY, is_active: null }));
  assert.equal((calls[0][1][0] as Record<string, unknown>).is_active, null);
  await app.close();
});

test('JSON com __proto__ é recusado (proteção contra prototype poisoning)', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject({
    method: 'POST',
    url: '/website/clients/create_client',
    headers: AUTH_HEADERS,
    payload: '{"full_name":"x","__proto__":{"admin":true}}',
  });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('get_suppliers com corpo vazio em text/plain (como o navegador envia)', async () => {
  const { app } = await appWith();
  const res = await app.inject({
    method: 'POST',
    url: '/website/suppliers/get_suppliers',
    headers: { ...HEADERS, authorization: AUTH_HEADERS.authorization, 'content-type': 'text/plain;charset=UTF-8' },
    payload: '',
  });
  assert.equal(res.statusCode, 200);
  await app.close();
});

test('get-all-clients busca clientes com endereço (search opcional)', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/get-all-clients', { search: ' ana ' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ client_id: 1, full_name: 'Ana', phone: '5511999990000' }]);
  await app.inject(post('/clients/get-all-clients', {}));
  assert.deepEqual(calls, [['searchClientsWithAddress', ['ana']], ['searchClientsWithAddress', [null]]]);
  assert.equal((await app.inject(post('/clients/get-all-clients', {}, HEADERS))).statusCode, 401);
  await app.close();
});

test('get_birthdays lista os aniversariantes do mês pedido', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('/clients/get_birthdays', { month: 11 }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { month: 11, clients: [{ client_id: '1', full_name: 'Ana', phone: '5511999990000', day: 3, age: 30 }] });
  assert.deepEqual(calls, [['birthdaysInMonth', [11]]]);
  assert.equal((await app.inject(post('/clients/get_birthdays', { month: 13 }))).statusCode, 400);
  const current = await app.inject(post('/clients/get_birthdays', {}));
  assert.ok(current.json().month >= 1 && current.json().month <= 12);
  await app.close();
});
