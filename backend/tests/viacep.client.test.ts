import assert from 'node:assert/strict';
import test from 'node:test';
import { createViaCepClient } from '../src/cep/viacep.client.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeFetch(respond: () => Response) {
  const urls: string[] = [];
  const fn = (async (url: string | URL | Request) => {
    urls.push(String(url));
    return respond();
  }) as typeof fetch;
  return { urls, fn };
}

const ADDRESS = {
  cep: '01001-000',
  logradouro: 'Praça da Sé',
  complemento: 'lado ímpar',
  bairro: 'Sé',
  localidade: 'São Paulo',
  uf: 'SP',
  ibge: '3550308',
};

test('busca o endereço no ViaCEP pelos 8 dígitos', async () => {
  const { urls, fn } = fakeFetch(() => json(ADDRESS));
  const address = await createViaCepClient({ fetch: fn }).lookup('01001000');
  assert.equal(urls[0], 'https://viacep.com.br/ws/01001000/json/');
  assert.deepEqual(address, {
    cep: '01001-000',
    logradouro: 'Praça da Sé',
    complemento: 'lado ímpar',
    bairro: 'Sé',
    localidade: 'São Paulo',
    uf: 'SP',
  });
});

test('CEP inexistente ({erro: true}) vira null', async () => {
  const { fn } = fakeFetch(() => json({ erro: 'true' }));
  assert.equal(await createViaCepClient({ fetch: fn }).lookup('99999999'), null);
});

test('falha do ViaCEP vira erro', async () => {
  const { fn } = fakeFetch(() => json({}, 500));
  await assert.rejects(createViaCepClient({ fetch: fn }).lookup('01001000'), /ViaCEP respondeu 500/);
});
