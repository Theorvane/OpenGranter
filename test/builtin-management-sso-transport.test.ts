import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { test } from 'node:test';
import { createBuiltinManagementSsoTokenTransport } from '../src/gateway/builtin-management-sso-transport.ts';

function fakeRequest(
  handler: (
    options: RequestOptions,
    callback: (response: IncomingMessage) => void,
  ) => { statusCode: number; headers: Record<string, string>; chunks: Buffer[]; hang?: boolean },
) {
  let capturedOptions: RequestOptions | undefined;
  let capturedBody = '';
  const port = (options: RequestOptions, callback: (response: IncomingMessage) => void) => {
    capturedOptions = options;
    const req = Object.assign(new EventEmitter(), {
      destroyed: false,
      destroy() {
        req.destroyed = true;
        return req;
      },
      end(data?: unknown) {
        capturedBody = String(data ?? '');
        const spec = handler(options, callback);
        const res = Object.assign(new EventEmitter(), {
          statusCode: spec.statusCode,
          headers: spec.headers,
          destroyed: false,
          destroy() {
            res.destroyed = true;
            return res;
          },
        }) as unknown as IncomingMessage;
        queueMicrotask(() => {
          callback(res);
          if (spec.hang) return;
          for (const chunk of spec.chunks) {
            if (res.destroyed) return;
            res.emit('data', chunk);
          }
          if (!res.destroyed) res.emit('end');
        });
        return req;
      },
    }) as unknown as ClientRequest;
    return req;
  };
  return {
    port,
    get options() {
      return capturedOptions;
    },
    get body() {
      return capturedBody;
    },
  };
}

const tokenEndpoint =
  'https://issuer.synthetic.test:8443/realms/management/protocol/openid-connect/token';

test('bounded HTTPS token transport sends exact client_secret_basic POST with TLS verification and optional CA/pin', async () => {
  const fake = fakeRequest(() => ({
    statusCode: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    chunks: [
      Buffer.from(JSON.stringify({ access_token: 'a', id_token: 'i', token_type: 'Bearer' })),
    ],
  }));
  const transport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      ca: '-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----',
      pinnedAddress: { address: '127.0.0.1', family: 4 },
      request: fake.port,
    },
  });
  const response = await transport(tokenEndpoint, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from('client:secret').toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: 'grant_type=authorization_code&code=abc&redirect_uri=https%3A%2F%2Fapp.test%2Fmanagement%2Fauth%2Fsso%2Fcallback&code_verifier=xyz',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: new AbortController().signal,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    access_token: 'a',
    id_token: 'i',
    token_type: 'Bearer',
  });
  assert.equal(fake.options?.hostname, 'issuer.synthetic.test');
  assert.equal(fake.options?.servername, 'issuer.synthetic.test');
  assert.equal(fake.options?.port, 8443);
  assert.equal(fake.options?.rejectUnauthorized, true);
  assert.equal(fake.options?.agent, false);
  assert.equal(fake.options?.path, '/realms/management/protocol/openid-connect/token');
  assert.ok(typeof fake.options?.lookup === 'function');
  assert.match(fake.body, /code_verifier=xyz/u);
});

test('bounded HTTPS token transport rejects wrong URL, redirects, >64 KiB body, non-JSON, compressed responses, and aborts cleanly', async () => {
  const validInit = () => ({
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from('client:secret').toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: 'grant_type=authorization_code&code=abc',
    redirect: 'error' as const,
    credentials: 'omit' as const,
    cache: 'no-store' as const,
    signal: new AbortController().signal,
  });

  // Wrong URL fails before network
  let called = 0;
  const wrongUrlTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: fakeRequest(() => {
        called++;
        return { statusCode: 200, headers: { 'content-type': 'application/json' }, chunks: [] };
      }).port,
    },
  });
  await assert.rejects(
    wrongUrlTransport('https://evil.synthetic.test/token', validInit()),
    /Management SSO token exchange unavailable/u,
  );
  assert.equal(called, 0);

  // Redirect status 302 fails closed
  const redirectTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: fakeRequest(() => ({
        statusCode: 302,
        headers: {
          location: 'https://evil.synthetic.test/steal',
          'content-type': 'application/json',
        },
        chunks: [],
      })).port,
    },
  });
  await assert.rejects(redirectTransport(tokenEndpoint, validInit()));

  // Oversized (>64 KiB) body fails closed
  const largeTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: fakeRequest(() => ({
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        chunks: [Buffer.alloc(65537, 0x61)],
      })).port,
    },
  });
  await assert.rejects(largeTransport(tokenEndpoint, validInit()));

  // Content-Encoding fails closed
  const encodedTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: fakeRequest(() => ({
        statusCode: 200,
        headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
        chunks: [Buffer.from('{}')],
      })).port,
    },
  });
  await assert.rejects(encodedTransport(tokenEndpoint, validInit()));

  // Abort signal cancels hanging request immediately
  const abortController = new AbortController();
  const hangTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: fakeRequest(() => ({
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        chunks: [],
        hang: true,
      })).port,
    },
  });
  const pending = hangTransport(tokenEndpoint, {
    ...validInit(),
    signal: abortController.signal,
  });
  abortController.abort();
  await assert.rejects(pending, /Management SSO token exchange unavailable/u);
});

test('bounded HTTPS token transport rejects invalid endpoint or TLS pin configuration at construction', () => {
  assert.throws(() =>
    createBuiltinManagementSsoTokenTransport({
      tokenEndpoint: 'http://issuer.synthetic.test/token',
    }),
  );
  assert.throws(() =>
    createBuiltinManagementSsoTokenTransport({
      tokenEndpoint: 'https://issuer.synthetic.test/token?x=1',
    }),
  );
  assert.throws(() =>
    createBuiltinManagementSsoTokenTransport({
      tokenEndpoint,
      tls: { pinnedAddress: { address: 'not-an-ip', family: 4 } },
    }),
  );
});

test('bounded HTTPS token transport omits SNI for bracketed IPv6 literals and aborts immediately on incomplete response close', async () => {
  const ipv6Endpoint = 'https://[::1]:8443/realms/management/protocol/openid-connect/token';
  const fake = fakeRequest(() => ({
    statusCode: 200,
    headers: { 'content-type': 'application/json' },
    chunks: [Buffer.from('{"ok":true}')],
  }));
  const transport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint: ipv6Endpoint,
    tls: { request: fake.port },
  });
  const res = await transport(ipv6Endpoint, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from('client:secret').toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: 'grant_type=authorization_code&code=abc',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: new AbortController().signal,
  });
  assert.equal(res.status, 200);
  assert.equal(fake.options?.hostname, '::1');
  assert.equal(
    fake.options?.servername,
    undefined,
    'IPv6 literal must not set invalid SNI servername',
  );

  // Abrupt incomplete response close must reject immediately without waiting for 10s timeout.
  const closeTransport = createBuiltinManagementSsoTokenTransport({
    tokenEndpoint,
    tls: {
      request: ((_options, callback) => {
        const req = Object.assign(new EventEmitter(), {
          destroyed: false,
          destroy() {
            req.destroyed = true;
            return req;
          },
          end() {
            const incoming = Object.assign(new EventEmitter(), {
              statusCode: 200,
              headers: { 'content-type': 'application/json' },
              complete: false,
              destroyed: false,
              destroy() {
                incoming.destroyed = true;
                return incoming;
              },
            }) as unknown as IncomingMessage;
            queueMicrotask(() => {
              callback(incoming);
              incoming.emit('close');
            });
            return req;
          },
        }) as unknown as ClientRequest;
        return req;
      }) as typeof fake.port,
    },
  });
  const start = Date.now();
  await assert.rejects(
    closeTransport(tokenEndpoint, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from('client:secret').toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: 'grant_type=authorization_code&code=abc',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: new AbortController().signal,
    }),
    /Management SSO token exchange unavailable/u,
  );
  assert.ok(Date.now() - start < 2000, 'incomplete response close must fail immediately');
});
