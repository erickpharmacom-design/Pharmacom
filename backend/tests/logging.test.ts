import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import { HEADERS, makeApp, makeRepo, SESSION } from './helpers.js';

function memoryStream() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { stream, text: () => chunks.join('') };
}

test('logs não expõem senha nem tokens', async () => {
  const PASSWORD = 'Senha-Muito-Secreta-91';
  const OLD_REFRESH = 'refresh-antigo-55aa';
  const logs = memoryStream();
  const repo = makeRepo({ refresh: async () => { throw new Error('banco fora do ar'); } });
  const app = await makeApp(repo, { stream: logs.stream });

  await app.inject({ method: 'POST', url: '/website/users/login', headers: HEADERS, payload: { email: 'a@b.com', password: PASSWORD } });
  await app.inject({ method: 'POST', url: '/website/users/refresh-token', headers: HEADERS, payload: { refresh_token: OLD_REFRESH } });
  await app.inject({ method: 'POST', url: '/website/users/logout', headers: { ...HEADERS, authorization: `Bearer ${SESSION.access_token}` } });
  await app.close();

  const text = logs.text();
  assert.match(text, /erro inesperado/, 'o log precisa estar ativo para o teste valer');
  for (const secret of [PASSWORD, OLD_REFRESH, SESSION.access_token, SESSION.refresh_token]) {
    assert.ok(!text.includes(secret), `segredo apareceu no log: ${secret}`);
  }
});
