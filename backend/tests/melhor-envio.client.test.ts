import assert from 'node:assert/strict';
import test from 'node:test';
import { createMelhorEnvioClient, MelhorEnvioError, parseBalance } from '../src/melhor-envio/melhor-envio.client.js';

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (url: string) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchFn = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return respond(String(url));
  };
  return { calls, fetchFn: fetchFn as typeof fetch };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const config = { token: 'me-token', email: 'ops@pharmacom.test', baseUrl: 'https://www.melhorenvio.com.br' };

test('busca o PDF da etiqueta com os headers que o Melhor Envio exige', async () => {
  const { calls, fetchFn } = fakeFetch(() => json('https://me-0047-prod.s3.amazonaws.com/pdf/abc.pdf'));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });

  assert.equal(await client.labelUrl('order-1'), 'https://me-0047-prod.s3.amazonaws.com/pdf/abc.pdf');
  assert.equal(calls[0].url, 'https://www.melhorenvio.com.br/api/v2/me/imprimir/pdf/order-1');
  const headers = new Headers(calls[0].init.headers);
  assert.equal(headers.get('authorization'), 'Bearer me-token');
  assert.equal(headers.get('accept'), 'application/json');
  assert.equal(headers.get('user-agent'), 'Pharmacom (ops@pharmacom.test)');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
});

test('aceita a lista de links (um por volume), formato atual do Melhor Envio', async () => {
  const { fetchFn } = fakeFetch(() =>
    json(['https://me-0047-prod.s3.amazonaws.com/pdf/abc-1.pdf?X-Amz-Expires=1800', 'https://me-0047-prod.s3.amazonaws.com/pdf/abc-2.pdf']),
  );
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  assert.equal(await client.labelUrl('order-1'), 'https://me-0047-prod.s3.amazonaws.com/pdf/abc-1.pdf?X-Amz-Expires=1800');
});

test('aceita { url } e recusa lista vazia ou link que não é https', async () => {
  const ok = createMelhorEnvioClient({ ...config, fetch: fakeFetch(() => json({ url: 'https://me-0047-prod.s3.amazonaws.com/pdf/x.pdf' })).fetchFn });
  assert.equal(await ok.labelUrl('order-1'), 'https://me-0047-prod.s3.amazonaws.com/pdf/x.pdf');
  const empty = createMelhorEnvioClient({ ...config, fetch: fakeFetch(() => json([])).fetchFn });
  await assert.rejects(empty.labelUrl('order-1'), /sem URL/);
  const http = createMelhorEnvioClient({ ...config, fetch: fakeFetch(() => json(['http://exemplo.com/a.pdf'])).fetchFn });
  await assert.rejects(http.labelUrl('order-1'), /sem URL/);
});

test('busca a DACE no endpoint próprio', async () => {
  const { calls, fetchFn } = fakeFetch(() => json('https://me-0047-prod.s3.amazonaws.com/dace/abc.pdf'));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });

  assert.equal(await client.daceUrl('order-1'), 'https://me-0047-prod.s3.amazonaws.com/dace/abc.pdf');
  assert.equal(calls[0].url, 'https://www.melhorenvio.com.br/api/v2/me/imprimir/dace/pdf/order-1');
});

test('aceita resposta em objeto com url', async () => {
  const { fetchFn } = fakeFetch(() => json({ url: 'https://me-0047-prod.s3.amazonaws.com/pdf/x.pdf' }));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  assert.equal(await client.labelUrl('order-1'), 'https://me-0047-prod.s3.amazonaws.com/pdf/x.pdf');
});

test('codifica o id na URL', async () => {
  const { calls, fetchFn } = fakeFetch(() => json('https://x/y.pdf'));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  await client.labelUrl('a/b');
  assert.equal(calls[0].url, 'https://www.melhorenvio.com.br/api/v2/me/imprimir/pdf/a%2Fb');
});

for (const status of [404, 422]) {
  test(`arquivo indisponível (${status}) vira null`, async () => {
    const { fetchFn } = fakeFetch(() => json({ message: 'not found' }, status));
    const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
    assert.equal(await client.labelUrl('order-1'), null);
  });
}

test('token inválido (401) vira erro', async () => {
  const { fetchFn } = fakeFetch(() => json({ message: 'Unauthenticated' }, 401));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  await assert.rejects(client.labelUrl('order-1'), /Melhor Envio respondeu 401/);
});

test('resposta sem URL vira erro', async () => {
  const { fetchFn } = fakeFetch(() => json({ foo: 'bar' }));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  await assert.rejects(client.labelUrl('order-1'), /sem URL/);
});

test('demora além do limite vira erro', async () => {
  const fetchFn = ((_url: string, init: RequestInit = {}) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as unknown as typeof fetch;
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn, timeoutMs: 20 });
  await assert.rejects(client.labelUrl('order-1'));
});

test('recusa link que não seja https', async () => {
  const { fetchFn } = fakeFetch(() => json('http://inseguro.example/etiqueta.pdf'));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  await assert.rejects(client.labelUrl('order-1'), /sem URL/);
});

test('recusa texto que não é URL', async () => {
  const { fetchFn } = fakeFetch(() => json("https-'onclick=alert(1)"));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });
  await assert.rejects(client.labelUrl('order-1'), /sem URL/);
});

test('saldo: GET /me/balance com reservado e débitos', async () => {
  const { calls, fetchFn } = fakeFetch(() => json({ balance: 152.4, reserved: 30, debts: 0 }));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });

  assert.deepEqual(await client.balance(), { balance: 152.4, reserved: 30, debts: 0 });
  assert.equal(calls[0].url, 'https://www.melhorenvio.com.br/api/v2/me/balance');
  assert.equal(calls[0].init.method, 'GET');
});

test('saldo: aceita número puro ou texto, e campos opcionais ausentes', () => {
  assert.deepEqual(parseBalance(80), { balance: 80, reserved: null, debts: null });
  assert.deepEqual(parseBalance({ balance: '12.50' }), { balance: 12.5, reserved: null, debts: null });
  assert.equal(parseBalance({ saldo: 1 }), null);
  assert.equal(parseBalance(null), null);
});

test('saldo: erro do Melhor Envio guarda o status (ex.: token sem permissão)', async () => {
  const { fetchFn } = fakeFetch(() => json({ message: 'Unauthorized' }, 403));
  const client = createMelhorEnvioClient({ ...config, fetch: fetchFn });

  await assert.rejects(client.balance(), (error: unknown) => error instanceof MelhorEnvioError && error.status === 403);
});
