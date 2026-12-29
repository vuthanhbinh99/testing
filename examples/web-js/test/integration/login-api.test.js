import { afterAll, beforeAll, expect, it } from 'vitest';
import { server } from '../../src/server.js';

let url;
beforeAll(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://localhost:${server.address().port}/api/login`;
});
afterAll(() => server.close());

const login = (body) => fetch(url, { method: 'POST', body: JSON.stringify(body) });

it('login API accepts the correct account', async () => {
  expect((await login({ email: 'an@example.com', password: 'demo123' })).status).toBe(200);
});
it('login API rejects a wrong password', async () => {
  expect((await login({ email: 'an@example.com', password: 'wrong' })).status).toBe(401);
});
