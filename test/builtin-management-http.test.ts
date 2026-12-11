import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { request as nodeRequest } from 'node:http';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createBuiltinManagementHandler } from '../src/gateway/builtin-management-http.ts';
import { createBuiltinManagementServer } from '../src/gateway/builtin-management-server.ts';
import { hashManagementPassword } from '../src/identity/builtin-management-password.ts';
import { createBuiltinManagementStore } from '../src/identity/postgres-builtin-management.ts';

const origin = 'https://management.synthetic.test';
const password = 'isolated synthetic account password';

test('asynchronous PostgreSQL commit mode cannot release login authority', async () => {
  const f = await fixture();
  try {
    const control = await f.bootstrap();
    await f.db.exec('SET synchronous_commit=off');
    const result = await f.request('/management/auth/login', 'POST', control.cookie, {
      account: 'synthetic.user',
      password,
      csrf: control.csrf,
    });
    assert.equal(result.status, 503);
    assert.equal(result.headers.has('set-cookie'), false);
  } finally {
    await f.db.close();
  }
});

test('concurrent logout prevents a private read held at its durable audit boundary from releasing data', async () => {
  let resume = () => {};
  let entered = () => {};
  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const f = await fixture(async (operation) => {
    if (operation === 'principal') {
      entered();
      await held;
    }
  });
  try {
    const logged = await f.login();
    const reading = f.request('/management/v1/me', 'GET', logged.cookie);
    await reached;
    assert.equal(
      (await f.request('/management/auth/logout', 'POST', logged.cookie, { csrf: logged.csrf }))
        .status,
      200,
    );
    resume();
    assert.equal((await reading).status, 401);
  } finally {
    resume();
    await f.db.close();
  }
});

test('actual loopback HTTP exercises bootstrap/login/read/logout with isolated store and no issuer', async () => {
  const f = await fixture();
  const server = createBuiltinManagementServer(origin, f.handle, f.handle.canCommit);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;
  async function wire(path: string, cookie = '', body?: unknown) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    return new Promise<{ status: number; cookie: string; body: Record<string, unknown> }>(
      (resolve, reject) => {
        const req = nodeRequest(
          {
            host: '127.0.0.1',
            port,
            path,
            method: body === undefined ? 'GET' : 'POST',
            headers: {
              host: new URL(origin).host,
              'sec-fetch-site': 'same-origin',
              'sec-fetch-mode': 'same-origin',
              'sec-fetch-dest': 'empty',
              'x-opengranter-management': '1',
              accept: 'application/json',
              cookie,
              ...(text === undefined
                ? {}
                : {
                    origin,
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(text),
                  }),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
            res.on('end', () =>
              resolve({
                status: res.statusCode ?? 0,
                cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
                body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
              }),
            );
          },
        );
        req.on('error', reject);
        req.end(text);
      },
    );
  }
  try {
    const control = await wire('/management/auth/bootstrap');
    assert.equal(control.status, 200);
    const logged = await wire('/management/auth/login', control.cookie, {
      account: 'synthetic.user',
      password,
      csrf: control.body.csrf,
    });
    assert.equal(logged.status, 200);
    assert.deepEqual((await wire('/management/v1/me', logged.cookie)).body, {
      principalId: 'synthetic-human',
    });
    assert.equal(
      (await wire('/management/auth/logout', logged.cookie, { csrf: logged.body.csrf })).status,
      200,
    );
    assert.equal((await wire('/management/v1/me', logged.cookie)).status, 401);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await f.db.close();
  }
});
async function fixture(auditHook?: (operation: unknown) => Promise<void>) {
  const db = new PGlite();
  for (const file of [
    '004_iam_snapshots.sql',
    '005_model_catalog.sql',
    '006_optional_managed_jev.sql',
    '010_model_discovery_metadata.sql',
    '018_builtin_management.sql',
  ])
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  await db.exec("INSERT INTO iam_principals VALUES ('synthetic-human','human',true)");
  const client = {
    query: async (sql: string, params: readonly unknown[]) => {
      const result = await db.query(sql, [...params]);
      if (sql.startsWith('INSERT INTO management_auth_audit')) await auditHook?.(params[1]);
      return result;
    },
  };
  await createBuiltinManagementStore(client).enroll(
    'synthetic.user',
    'synthetic-human',
    await hashManagementPassword(password),
    'setup',
  );
  let now = 100000;
  let mono = 100000;
  const handle = createBuiltinManagementHandler({
    client,
    origin,
    now: () => now,
    monotonic: () => mono,
  });
  const request = (
    path: string,
    method = 'GET',
    cookie = '',
    body?: unknown,
    extra: Record<string, string> = {},
  ) =>
    handle(
      new Request(`${origin}${path}`, {
        method,
        headers: {
          host: new URL(origin).host,
          'sec-fetch-site': 'same-origin',
          'sec-fetch-mode': 'same-origin',
          'sec-fetch-dest': 'empty',
          'x-opengranter-management': '1',
          accept: 'application/json',
          ...(method === 'POST' ? { 'content-type': 'application/json', origin } : {}),
          ...(cookie ? { cookie } : {}),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  async function bootstrap() {
    const response = await request('/management/auth/bootstrap');
    assert.equal(response.status, 200);
    return {
      cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
      csrf: ((await response.json()) as { csrf: string }).csrf,
    };
  }
  async function login() {
    const control = await bootstrap();
    const response = await request('/management/auth/login', 'POST', control.cookie, {
      account: 'synthetic.user',
      password,
      csrf: control.csrf,
    });
    assert.equal(response.status, 200);
    return {
      cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
      csrf: ((await response.json()) as { csrf: string }).csrf,
    };
  }
  return {
    db,
    request,
    bootstrap,
    login,
    handle,
    advance: (ms: number) => {
      now += ms;
      mono += ms;
    },
    wall: (value: number) => {
      now = value;
    },
  };
}

test('issuer-free browser auth rotates session and preserves fresh identity, logout and expiry', async () => {
  const f = await fixture();
  try {
    const control = await f.bootstrap();
    const response = await f.request('/management/auth/login', 'POST', control.cookie, {
      account: 'synthetic.user',
      password,
      csrf: control.csrf,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie') ?? '', /Secure; HttpOnly; SameSite=Strict/u);
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
    assert.notEqual(cookie, control.cookie);
    const csrf = ((await response.json()) as { csrf: string }).csrf;
    assert.equal((await f.request('/management/auth/session', 'GET', control.cookie)).status, 401);
    assert.deepEqual(await (await f.request('/management/v1/me', 'GET', cookie)).json(), {
      principalId: 'synthetic-human',
    });
    assert.equal(
      (await f.request('/management/auth/logout', 'POST', cookie, { csrf: 'wrong' })).status,
      403,
    );
    assert.equal(
      (await f.request('/management/auth/logout', 'POST', cookie, { csrf })).status,
      200,
    );
    assert.equal((await f.request('/management/v1/me', 'GET', cookie)).status, 401);
    const logged = await f.login();
    f.advance(15 * 60 * 1000);
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 401);
    const changed = await f.login();
    await f.db.exec("UPDATE management_credentials SET revision='changed'");
    assert.equal((await f.request('/management/v1/me', 'GET', changed.cookie)).status, 401);
    const disabled = await f.login();
    await f.db.exec('UPDATE iam_principals SET active=false');
    assert.equal((await f.request('/management/v1/me', 'GET', disabled.cookie)).status, 401);
  } finally {
    await f.db.close();
  }
});

test('model catalog re-evaluates model/provider IAM including explicit Deny without re-login', async () => {
  const f = await fixture();
  try {
    await f.db.exec(`INSERT INTO catalog_models(alias,created_at_seconds,enabled) VALUES ('synthetic-chat',1,true);
      INSERT INTO catalog_routes(route_id,alias,kind,version,candidates) VALUES ('synthetic-route','synthetic-chat','managed','v1','[{"id":"synthetic-candidate","kind":"managed","upstreamModelId":"private-upstream","providerId":"openai"}]');
      UPDATE catalog_models SET active_route_id='synthetic-route';`);
    const logged = await f.login();
    const models = () => f.request('/management/v1/models', 'GET', logged.cookie);
    assert.deepEqual(await (await models()).json(), { object: 'list', data: [] });
    await f.db.exec(`INSERT INTO iam_policies VALUES ('synthetic-allow','v1','[{"effect":"Allow","actions":["llm:InvokeModel","llm:UseProvider"],"resources":["model:*","provider:*"]}]');
      INSERT INTO iam_principal_policies VALUES ('synthetic-human','synthetic-allow');`);
    const allowed = await models();
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), {
      object: 'list',
      data: [{ id: 'synthetic-chat', object: 'model', created: 1, owned_by: 'opengranter' }],
    });
    await f.db.exec(
      `UPDATE iam_policies SET version='v2',statements=statements || '[{"effect":"Deny","actions":["llm:UseProvider"],"resources":["provider:openai"]}]'::jsonb;`,
    );
    assert.deepEqual(await (await models()).json(), { object: 'list', data: [] });
    const audit = await f.db.query('SELECT * FROM management_auth_audit');
    assert.ok(audit.rows.length >= 5);
    const decisions = await f.db.query<{ policy_versions: unknown }>(
      "SELECT policy_versions FROM management_auth_audit WHERE operation='models' ORDER BY event_id DESC LIMIT 1",
    );
    assert.deepEqual(decisions.rows[0]?.policy_versions, [
      { id: 'synthetic-allow', version: 'v2' },
    ]);
    assert.doesNotMatch(
      JSON.stringify(audit.rows),
      /private-upstream|scrypt|password|csrf|__Host-/u,
    );
  } finally {
    await f.db.close();
  }
});

test('absolute expiry remains bounded despite activity, and restart rejects all prior sessions', async () => {
  const f = await fixture();
  try {
    const logged = await f.login();
    for (let i = 0; i < 34; i++) {
      f.advance(14 * 60000);
      assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 200);
    }
    f.advance(4 * 60000);
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 401);
    const current = await f.login();
    const restarted = createBuiltinManagementHandler({
      client: { query: (sql, params) => f.db.query(sql, [...params]) },
      origin,
    });
    const result = await restarted(
      new Request(`${origin}/management/v1/me`, {
        headers: {
          host: new URL(origin).host,
          'sec-fetch-site': 'same-origin',
          'sec-fetch-mode': 'same-origin',
          'sec-fetch-dest': 'empty',
          'x-opengranter-management': '1',
          accept: 'application/json',
          cookie: current.cookie,
        },
      }),
    );
    assert.equal(result.status, 401);
  } finally {
    await f.db.close();
  }
});

test('changing password material invalidates an existing session even if revision is not rotated', async () => {
  const f = await fixture();
  try {
    const logged = await f.login();
    await f.db.query('UPDATE management_credentials SET password_record=$1', [
      await hashManagementPassword('replacement synthetic password'),
    ]);
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 401);
  } finally {
    await f.db.close();
  }
});

test('bootstrap capacity is bounded and controls expire rather than evict authenticated sessions', async () => {
  const f = await fixture();
  try {
    const logged = await f.login();
    for (let i = 0; i < 1023; i++) await f.bootstrap();
    assert.equal((await f.request('/management/auth/bootstrap')).status, 429);
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 200);
    f.advance(5 * 60000);
    assert.equal((await f.request('/management/auth/bootstrap')).status, 200);
  } finally {
    await f.db.close();
  }
});

test('origin/provenance denial and one-use login prevent cross-origin authentication', async () => {
  const f = await fixture();
  try {
    for (const headers of [
      { origin: 'null' },
      { origin: 'https://evil.synthetic.test' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-dest': '' },
      { 'sec-fetch-dest': 'document' },
      { 'sec-fetch-dest': 'Empty' },
      { 'sec-fetch-dest': 'empty, empty' },
      { 'x-opengranter-management': '' },
      { host: 'evil.synthetic.test' },
    ])
      assert.equal(
        (await f.request('/management/auth/bootstrap', 'GET', '', undefined, headers)).status,
        403,
      );
    const missingHeaders = new Headers({
      host: new URL(origin).host,
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'same-origin',
      'x-opengranter-management': '1',
      accept: 'application/json',
    });
    assert.equal(
      (
        await f.handle(
          new Request(`${origin}/management/auth/bootstrap`, { headers: missingHeaders }),
        )
      ).status,
      403,
    );
    const control = await f.bootstrap();
    assert.equal(
      (
        await f.request('/management/auth/login', 'POST', control.cookie, {
          account: 'synthetic.user',
          password: 'incorrect synthetic password',
          csrf: control.csrf,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await f.request('/management/auth/login', 'POST', control.cookie, {
          account: 'synthetic.user',
          password,
          csrf: control.csrf,
        })
      ).status,
      401,
    );
    assert.equal((await f.request('/management/signup', 'POST', '', {})).status, 404);
  } finally {
    await f.db.close();
  }
});

test('durable audit absence blocks login/private reads and logout still destroys authority', async () => {
  const f = await fixture();
  try {
    const logged = await f.login();
    await f.db.exec('ALTER TABLE management_auth_audit RENAME TO hidden_audit');
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 503);
    assert.equal(
      (await f.request('/management/auth/logout', 'POST', logged.cookie, { csrf: logged.csrf }))
        .status,
      503,
    );
    await f.db.exec('ALTER TABLE hidden_audit RENAME TO management_auth_audit');
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 401);
    const control = await f.bootstrap();
    await f.db.exec('DROP TABLE management_auth_audit');
    const denied = await f.request('/management/auth/login', 'POST', control.cookie, {
      account: 'synthetic.user',
      password,
      csrf: control.csrf,
    });
    assert.equal(denied.status, 503);
    assert.equal(denied.headers.has('set-cookie'), false);
  } finally {
    await f.db.close();
  }
});

test('bounded per-account throttle and backward clock deny access', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 5; i++) {
      const control = await f.bootstrap();
      assert.equal(
        (
          await f.request('/management/auth/login', 'POST', control.cookie, {
            account: 'synthetic.user',
            password: 'incorrect synthetic password',
            csrf: control.csrf,
          })
        ).status,
        401,
      );
    }
    const control = await f.bootstrap();
    assert.equal(
      (
        await f.request('/management/auth/login', 'POST', control.cookie, {
          account: 'synthetic.user',
          password,
          csrf: control.csrf,
        })
      ).status,
      429,
    );
    f.advance(60000);
    const logged = await f.login();
    f.wall(0);
    assert.equal((await f.request('/management/v1/me', 'GET', logged.cookie)).status, 401);
  } finally {
    await f.db.close();
  }
});

test('bootstrap reports non-secret auth method capabilities while preserving csrf', async () => {
  const f = await fixture();
  try {
    const response = await f.request('/management/auth/bootstrap');
    assert.equal(response.status, 200);
    const payload = (await response.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(payload).sort(), ['csrf', 'methods']);
    assert.equal(typeof payload.csrf, 'string');
    assert.ok((payload.csrf as string).length >= 32);
    assert.deepEqual(payload.methods, {
      standard: { enabled: true },
      sso: { enabled: false },
    });
    assert.doesNotMatch(JSON.stringify(payload), /issuer|client_id|secret|keycloak|http/iu);
  } finally {
    await f.db.close();
  }
});

test('unconfigured /management/auth/sso/* seam fails closed without cookie, session, or fallback side effects', async () => {
  const f = await fixture();
  try {
    const control = await f.bootstrap();
    for (const path of [
      '/management/auth/sso/login',
      '/management/auth/sso/callback',
      '/management/auth/sso/cancel',
    ]) {
      for (const method of ['GET', 'POST'] as const) {
        const res = await f.request(
          path,
          method,
          control.cookie,
          method === 'POST'
            ? { csrf: control.csrf, code: 'synthetic', state: 'synthetic' }
            : undefined,
        );
        assert.equal(res.status, 404);
        assert.equal(res.headers.get('content-type'), 'application/json');
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(res.headers.has('set-cookie'), false);
        assert.deepEqual(await res.json(), { error: 'not_found' });
      }
      const queryRes = await f.handle(
        new Request(`${origin}${path}?code=synthetic&state=synthetic`, {
          method: 'GET',
          headers: {
            host: new URL(origin).host,
            cookie: control.cookie,
          },
        }),
      );
      assert.equal(queryRes.status, 404);
      assert.equal(queryRes.headers.has('set-cookie'), false);
      assert.equal(queryRes.headers.get('cache-control'), 'no-store');
      assert.equal(queryRes.headers.get('x-content-type-options'), 'nosniff');
    }
    // Control cookie was not promoted to an authenticated session and no fallback happened.
    assert.equal((await f.request('/management/auth/session', 'GET', control.cookie)).status, 401);
    assert.equal((await f.request('/management/v1/me', 'GET', control.cookie)).status, 401);
  } finally {
    await f.db.close();
  }
});
