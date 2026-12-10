import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { request } from 'node:http';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { startBuiltinManagementRuntime } from '../src/gateway/builtin-management-runtime.ts';
import { createBuiltinManagementServer } from '../src/gateway/builtin-management-server.ts';
import { runPrivateManagementService as runManagementService } from '../src/gateway/private-management-service.ts';
import { readManagementPassword } from '../src/identity/management-operator-input.ts';
import { managementBrowserResponse } from '../src/management/builtin-management-browser.ts';
import type { PostgresConnection } from '../src/storage/postgres-connection.ts';

test('private socket construction requires an explicit commit guard', () => {
  assert.throws(() =>
    createBuiltinManagementServer(
      'https://management.synthetic.test',
      async () => new Response(),
      undefined as never,
    ),
  );
});

test('socket rechecks response authority immediately before committing private bytes and cookies', async () => {
  const server = createBuiltinManagementServer(
    'https://management.synthetic.test',
    async () =>
      new Response('private synthetic bytes', {
        headers: { 'set-cookie': 'synthetic=never-release' },
      }),
    () => false,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    const result = await new Promise<{ status: number; cookie: unknown; body: string }>(
      (resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port: address.port,
            path: '/management/auth/session',
            headers: { host: 'management.synthetic.test' },
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => {
              body += String(chunk);
            });
            res.on('end', () =>
              resolve({ status: res.statusCode ?? 0, cookie: res.headers['set-cookie'], body }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      },
    );
    assert.equal(result.status, 503);
    assert.equal(result.cookie, undefined);
    assert.doesNotMatch(result.body, /private synthetic bytes/u);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});

test('new launcher builtin never invokes OIDC and explicit OIDC is Bearer API without fallback', async () => {
  for (const mode of [undefined, 'builtin', 'oidc', 'invalid']) {
    const calls: string[] = [];
    await runManagementService({
      env: { ...(mode === undefined ? {} : { OPENGRANTER_MANAGEMENT_AUTH_MODE: mode }) },
      signals: new EventEmitter(),
      report: (x) => {
        calls.push(x);
      },
      exit: (code) => {
        calls.push(`exit:${code}`);
      },
      builtin: async () => {
        calls.push('builtin');
      },
      oidc: async () => {
        calls.push('oidc');
        throw new Error('synthetic unavailable');
      },
    });
    if (mode === undefined || mode === 'builtin') assert.deepEqual(calls, ['builtin']);
    else if (mode === 'oidc')
      assert.deepEqual(calls, [
        'Management authentication: Bearer API',
        'oidc',
        'Management startup unavailable',
        'exit:1',
      ]);
    else assert.deepEqual(calls, ['Management configuration invalid', 'exit:1']);
  }
});

test('actual builtin process starts without issuer/Keycloak and owns clean shutdown', async () => {
  const signals = new EventEmitter();
  const events = new EventEmitter();
  let closed = 0;
  const queries: string[] = [];
  const env: NodeJS.ProcessEnv = {
    OPENGRANTER_MANAGEMENT_BOOTSTRAP_MODULE: '/trusted/synthetic-bootstrap.ts',
    OPENGRANTER_MANAGEMENT_PORT: '49179',
  };
  Object.defineProperty(env, 'OPENGRANTER_SSO_ISSUER', {
    get() {
      throw new Error('Issuer must not be read');
    },
  });
  const client: PostgresConnection = {
    query: async (sql) => {
      queries.push(sql);
      return { rows: [] };
    },
    transaction: async () => {
      throw new Error('No provisioning');
    },
    close: async () => {
      closed++;
    },
  };
  const listening = once(events, 'listening');
  const exits: number[] = [];
  const done = runManagementService({
    env,
    signals,
    report: (message) => {
      if (message === 'Gateway listening') events.emit('listening');
      else events.emit('error', new Error(message));
    },
    exit: (code) => {
      exits.push(code);
    },
    loadModule: async () => ({
      createBuiltinManagementPorts: () => ({
        origin: 'https://management.synthetic.test',
        openConnection: () => client,
      }),
    }),
  });
  await listening;
  signals.emit('SIGTERM');
  await done;
  assert.equal(closed, 1);
  assert.deepEqual(exits, [0]);
  assert.equal(queries.length, 2);
  assert.ok(queries.every((sql) => sql.startsWith('SELECT')));
});

test('missing durable startup schema closes owned connection and external binding opens nothing', async () => {
  let opened = 0,
    closed = 0;
  const ports = {
    origin: 'https://management.synthetic.test',
    host: '127.0.0.1',
    port: 0,
    now: Date.now,
    openConnection: () => {
      opened++;
      return {
        query: async () => {
          throw new Error('synthetic missing schema');
        },
        transaction: async () => {
          throw new Error();
        },
        close: async () => {
          closed++;
        },
      };
    },
  };
  await assert.rejects(
    startBuiltinManagementRuntime(ports),
    /Private management startup unavailable/u,
  );
  assert.equal(opened, 1);
  assert.equal(closed, 1);
  await assert.rejects(startBuiltinManagementRuntime({ ...ports, host: '0.0.0.0' }));
  assert.equal(opened, 1);
});

test('browser document uses a same-origin script with a browser-compatible referrer/provenance contract', async () => {
  const origin = 'https://management.synthetic.test';
  const html = managementBrowserResponse(
    new Request(`${origin}/management`, {
      headers: {
        host: new URL(origin).host,
        'sec-fetch-site': 'none',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    }),
    origin,
  );
  assert.equal(html?.status, 200);
  assert.equal(html?.headers.get('referrer-policy'), 'strict-origin');
  assert.match(html?.headers.get('content-security-policy') ?? '', /connect-src 'self'/u);
  assert.match((await html?.text()) ?? '', /<script src="\/management.js" defer><\/script>/u);
  const js = managementBrowserResponse(
    new Request(`${origin}/management.js`, {
      headers: {
        host: new URL(origin).host,
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'no-cors',
        'sec-fetch-dest': 'script',
      },
    }),
    origin,
  );
  assert.equal(js?.status, 200);
  const source = (await js?.text()) ?? '';
  assert.match(source, /mode:'same-origin'/u);
  assert.match(source, /'x-opengranter-management':'1'/u);
  assert.doesNotMatch(source, /innerHTML|localStorage|sessionStorage|issuer|keycloak/iu);
});

test('operator password input is bounded, exact UTF-8 and rejects interactive input', async () => {
  assert.equal(
    await readManagementPassword(Readable.from([Buffer.from('synthetic private password')]), false),
    'synthetic private password',
  );
  await assert.rejects(readManagementPassword(Readable.from(['synthetic private password']), true));
  await assert.rejects(readManagementPassword(Readable.from(['x'.repeat(1025)]), false));
  await assert.rejects(readManagementPassword(Readable.from([Buffer.from([0xff, 0xff])]), false));
});

test('separate socket boundary uses trusted origin and rejects noncanonical targets and duplicate authority', async () => {
  let calls = 0;
  const server = createBuiltinManagementServer(
    'https://management.synthetic.test',
    async (req) => {
      calls++;
      assert.equal(new URL(req.url).origin, 'https://management.synthetic.test');
      return Response.json({ ok: true });
    },
    () => true,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;
  async function get(
    path: string,
    headers: Record<string, string | string[]> = { host: 'management.synthetic.test' },
  ) {
    return new Promise<number>((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, headers }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      });
      req.on('error', reject);
      req.end();
    });
  }
  try {
    assert.equal(await get('/management/v1/me'), 200);
    for (const path of [
      '/management/v1/me?',
      '/management/v1/me#x',
      '/management/%76%31/me',
      '//management/v1/me',
      'http://evil.test/management/v1/me',
    ])
      assert.equal(await get(path), 403);
    assert.equal(await get('/management/v1/me', { host: 'evil.test' }), 403);
    assert.equal(
      await get('/management/v1/me', {
        host: 'management.synthetic.test',
        'sec-fetch-dest': ['empty', 'empty'],
      }),
      403,
    );
    assert.equal(calls, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});
