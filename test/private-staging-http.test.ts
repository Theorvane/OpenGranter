import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { buildManagementBrowser } from '../scripts/build-management-browser.ts';
import {
  createPrivateStagingBrowserHandler,
  createPrivateStagingBrowserServer,
} from '../src/gateway/private-staging-browser-http.ts';

test('only successful staging HTML allows the exact configured issuer form origin', async () => {
  const selfOnly =
    "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
  const options = {
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript: 'export {};',
    application: async () =>
      new Response(null, {
        status: 303,
        headers: {
          location: 'https://private-issuer.example/fixed',
          'content-security-policy': selfOnly,
        },
      }),
  };
  const handler = createPrivateStagingBrowserHandler(options);
  const get = (path: string, headers = {}) =>
    handler(
      new Request(`https://private-bff.example${path}`, {
        headers: {
          host: 'private-bff.example',
          'sec-fetch-site': 'none',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-dest': 'document',
          ...headers,
        },
      }),
    );
  const document = await get('/management/staging');
  assert.equal(document.status, 200);
  assert.equal(
    document.headers.get('content-security-policy'),
    selfOnly.replace("form-action 'self'", "form-action 'self' https://private-issuer.example"),
  );
  for (const response of [
    await get('/management/staging?'),
    await get('/management/staging', { origin: 'null' }),
    await get('/management/staging-app.js', {
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'cors',
      'sec-fetch-dest': 'script',
    }),
    await get('/management/auth/login'),
  ]) {
    assert.equal(response.headers.get('content-security-policy'), selfOnly);
  }
  for (const issuerOrigin of [
    '',
    'http://private-issuer.example',
    'https://private-bff.example',
    'https://private-bff.example:444',
    'https://private-issuer.example:444',
    'https://private-issuer.example/',
    'https://private-issuer.example/path',
    'https://private-issuer.example?x=1',
    'https://private-issuer.example#x',
    'https://user@private-issuer.example',
    'https://*.example',
    'https://private-issuer.example; form-action *',
  ]) {
    assert.throws(
      () => createPrivateStagingBrowserHandler({ ...options, issuerOrigin }),
      /Invalid private staging configuration/u,
      issuerOrigin,
    );
  }
});

test('separate staging shell/build has no default-public entry or bearer grant', async () => {
  const javascript = await buildManagementBrowser({
    root: process.cwd(),
    entry: 'src/management/private-staging-entry.ts',
  });
  assert.ok(!javascript.includes('localStorage'));
  assert.ok(!javascript.includes('access_token'));
  let api = 0;
  const handler = createPrivateStagingBrowserHandler({
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript,
    application: async () => {
      api++;
      return new Response(null, { status: 401 });
    },
  });
  const shell = await handler(
    new Request('https://private-bff.example/management/staging', {
      headers: {
        host: 'private-bff.example',
        'sec-fetch-site': 'none',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    }),
  );
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.get('referrer-policy'), 'strict-origin');
  assert.match(await shell.text(), /staging-app.js/u);
  assert.match(shell.headers.get('content-security-policy')!, /form-action 'self'/u);
  assert.equal(
    (
      await handler(
        new Request('https://private-bff.example/management/staging-app.js', {
          headers: {
            host: 'private-bff.example',
            'sec-fetch-site': 'same-origin',
            'sec-fetch-mode': 'cors',
            'sec-fetch-dest': 'script',
          },
        }),
      )
    ).status,
    200,
  );
  assert.equal(
    (await handler(new Request('https://wrong.example/management/staging'))).status,
    400,
  );
  assert.equal(
    (
      await handler(
        new Request('https://private-bff.example/management', {
          headers: { host: 'private-bff.example' },
        }),
      )
    ).status,
    401,
  );
  assert.equal(api, 1);
});

test('isolated Node adapter pins external origin and preserves individual Set-Cookie headers', async () => {
  const server = createPrivateStagingBrowserServer({
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript: 'export {};',
    application: async (request) => {
      assert.equal(new URL(request.url).origin, 'https://private-bff.example');
      const response = new Response(null, { status: 204 });
      response.headers.append('set-cookie', '__Host-a=a; Secure; HttpOnly; Path=/; SameSite=Lax');
      response.headers.append('set-cookie', '__Host-b=b; Secure; HttpOnly; Path=/; SameSite=None');
      return response;
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const result = await new Promise<{ status: number | undefined; cookies: string[] | undefined }>(
      (resolve, reject) => {
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port: address.port,
            path: '/management/auth/session',
            headers: { Host: 'private-bff.example', Origin: 'https://private-bff.example' },
          },
          (response) => {
            response.resume();
            response.on('end', () =>
              resolve({ status: response.statusCode, cookies: response.headers['set-cookie'] }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      },
    );
    assert.equal(result.status, 204);
    assert.equal(result.cookies?.length, 2);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('private socket commit denial removes pending private bytes and session cookies', async () => {
  const server = createPrivateStagingBrowserServer({
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript: 'export {};',
    beforeCommit: () => false,
    application: async () =>
      new Response('synthetic-private-body', {
        headers: { 'set-cookie': '__Host-og-session=synthetic-handle; Secure; HttpOnly; Path=/' },
      }),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const result = await new Promise<{
      status: number | undefined;
      cookie: string[] | undefined;
      body: string;
    }>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: address.port,
          path: '/management/v1/me',
          headers: { Host: 'private-bff.example' },
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () =>
            resolve({ status: res.statusCode, cookie: res.headers['set-cookie'], body }),
          );
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(result.status, 503);
    assert.equal(result.cookie, undefined);
    assert.ok(!result.body.includes('synthetic-private'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('package A document and module guards are separate, with one HTML-only referrer exception', async () => {
  const handler = createPrivateStagingBrowserHandler({
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript: 'export {};',
    application: async () => new Response(null, { status: 401 }),
  });
  const request = (path: string, headers: Record<string, string>) =>
    handler(
      new Request(`https://private-bff.example${path}`, {
        headers: { host: 'private-bff.example', ...headers },
      }),
    );
  const navigation = {
    'sec-fetch-site': 'none',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
  };
  const module = {
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'script',
  };
  const shell = await request('/management/staging', navigation);
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.get('referrer-policy'), 'strict-origin');
  const script = await request('/management/staging-app.js', module);
  assert.equal(script.status, 200);
  assert.equal(script.headers.get('referrer-policy'), 'no-referrer');
  const unsupported = await request('/management/staging', {});
  assert.equal(unsupported.status, 403);
  assert.ok(!(await unsupported.text()).includes('staging-app.js'));
  for (const headers of [
    { ...module, 'sec-fetch-site': 'cross-site' },
    { ...module, 'sec-fetch-mode': 'no-cors' },
    { ...module, origin: 'null' },
    { ...module, origin: 'https://other.example' },
  ])
    assert.equal((await request('/management/staging-app.js', headers)).status, 403);
  const denied = await request('/management/staging', { ...navigation, origin: 'null' });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('referrer-policy'), 'no-referrer');
});
