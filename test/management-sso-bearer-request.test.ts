import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSsoManagementRequest } from '../src/management/sso-bearer-request.ts';

test('forwards the approved token only to canonical management endpoints', async () => {
  let calls = 0;
  const transport = createSsoManagementRequest({
    accessToken: 'example.fixture',
    expiresAt: 100,
    now: () => 10,
    async request(path, init) {
      calls++;
      assert.equal(path, '/management/v1/usage?format=json');
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer example.fixture');
      assert.equal(init.mode, 'same-origin');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      return new Response(null, { status: 403 });
    },
  });

  assert.equal(
    (await transport.request('/management/v1/usage?format=json', { cache: 'no-store' })).status,
    403,
  );
  for (const path of [
    '//elsewhere.invalid/management/v1/usage',
    'https://elsewhere.invalid/management/v1/usage',
    '/management/v1/models/../usage',
    '/management/v1/routing-configurations/read',
  ]) {
    await assert.rejects(transport.request(path, { cache: 'no-store' }), {
      message: 'Management transport unavailable',
    });
  }
  await assert.rejects(
    transport.request('/management/v1/usage', {
      cache: 'no-store',
      headers: { authorization: 'override' },
    }),
    { message: 'Management transport unavailable' },
  );
  assert.equal(calls, 1);
});

test('expiry aborts ongoing requests and prevents further credential forwarding', async () => {
  let time = 0;
  let received: AbortSignal | null | undefined;
  let resolve!: (response: Response) => void;
  const transport = createSsoManagementRequest({
    accessToken: 'example.fixture',
    expiresAt: 100,
    now: () => time,
    request(_path, init) {
      received = init.signal;
      return new Promise((done) => {
        resolve = done;
      });
    },
  });

  const pending = transport.request('/management/v1/principal', { cache: 'no-store' });
  time = 100;
  await assert.rejects(transport.request('/management/v1/principal', { cache: 'no-store' }));
  assert.equal(received?.aborted, true);
  let cancelled = false;
  resolve(
    new Response(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
    ),
  );
  await assert.rejects(pending, { message: 'Management transport unavailable' });
  assert.equal(cancelled, true);
});
