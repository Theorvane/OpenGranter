import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createPostgresPrivateStagingBff } from '../src/gateway/postgres-private-staging-bff.ts';
import {
  createPrivateStagingBff,
  type PrivateStagingBffPorts,
} from '../src/gateway/private-staging-bff.ts';
import { applyPgliteTestMigrations } from './helpers/apply-test-migrations.ts';
import { createSsoAccessTokenFixture } from './sso-access-token-fixture.ts';

const readMetadata = {
  host: 'private-bff.example',
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'same-origin',
  'sec-fetch-dest': 'empty',
  'x-og-staging-read': '1',
  accept: 'application/json',
};

test('package A accepts absent or exact Origin only with the complete read guard', async () => {
  const f = await fixture();
  try {
    for (const headers of [
      readMetadata,
      { ...readMetadata, origin: 'https://private-bff.example' },
    ]) {
      const response = await f.bff.handle(
        new Request('https://private-bff.example/management/auth/bootstrap', { headers }),
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    }
    const noSession = await f.bff.handle(
      new Request('https://private-bff.example/management/auth/session', { headers: readMetadata }),
    );
    assert.equal(noSession.status, 401);
    assert.equal(f.calls(), 0);
  } finally {
    f.bff.dispose();
  }
});

test('package A rejects incomplete, combined and mismatched provenance before control or data dispatch', async () => {
  const f = await fixture();
  try {
    const valid = { ...readMetadata, origin: 'https://private-bff.example' };
    const variants: Headers[] = [];
    for (const [name, wrong] of Object.entries({
      'sec-fetch-site': ['same-site', 'cross-site', 'none', 'same-origin, same-origin'],
      'sec-fetch-mode': ['cors', 'no-cors', 'navigate', 'same-origin, same-origin'],
      'sec-fetch-dest': ['document', 'script', 'image', 'iframe', 'empty, empty'],
      'x-og-staging-read': ['0', '1, 1'],
      accept: ['*/*', 'application/json, application/json'],
      origin: [
        '',
        'null',
        'https://other.example',
        'https://private-bff.example, https://private-bff.example',
      ],
    })) {
      if (name !== 'origin') {
        const missing = new Headers(valid);
        missing.delete(name);
        variants.push(missing);
      }
      for (const value of wrong) {
        const headers = new Headers(valid);
        headers.set(name, value);
        variants.push(headers);
      }
    }
    const user = new Headers(valid);
    user.set('sec-fetch-user', '?1');
    variants.push(user);
    for (const path of [
      '/management/auth/bootstrap',
      '/management/auth/session',
      '/management/v1/me',
      '/management/v1/models',
      '/management/v1/models/chat',
    ])
      for (const headers of variants) {
        const response = await f.bff.handle(
          new Request(`https://private-bff.example${path}`, { headers }),
        );
        assert.equal(response.status, 403, `${path}: ${JSON.stringify([...headers])}`);
        assert.equal(response.headers.has('set-cookie'), false);
        assert.equal(response.headers.has('access-control-allow-origin'), false);
      }
    assert.equal(f.calls(), 0);
  } finally {
    f.bff.dispose();
  }
});

test('package A native login, callback and fetch mutations require their own exact metadata', async () => {
  for (const path of ['login', 'callback', 'cancel', 'logout']) {
    const f = await fixture();
    try {
      const login = await f.start();
      const headers: Record<string, string> = {
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
      };
      if (path !== 'login') headers['x-csrf-token'] = login.csrf;
      const response =
        path === 'callback'
          ? await f.callback(login.state, headers)
          : await f.request(
              `/management/auth/${path}`,
              'POST',
              path === 'login' ? new URLSearchParams({ csrf: login.csrf }).toString() : '',
              {
                ...headers,
                ...(path === 'login'
                  ? { 'content-type': 'application/x-www-form-urlencoded' }
                  : {}),
              },
            );
      assert.equal(response.status, 403, path);
    } finally {
      f.bff.dispose();
    }
  }
});

test('package A rejects each missing or duplicate POST metadata field before exchange', async () => {
  for (const action of ['login', 'callback', 'cancel', 'logout']) {
    const f = await fixture();
    try {
      const { csrf, state } = await f.start();
      const native = action === 'login' || action === 'callback';
      const valid = new Headers({
        host: 'private-bff.example',
        origin: action === 'callback' ? new URL(f.f.issuer).origin : 'https://private-bff.example',
        'sec-fetch-site': action === 'callback' ? 'cross-site' : 'same-origin',
        'sec-fetch-mode': native ? 'navigate' : 'same-origin',
        'sec-fetch-dest': native ? 'document' : 'empty',
        cookie: [...f.jar].map(([k, v]) => `${k}=${v}`).join('; '),
      });
      const body =
        action === 'callback'
          ? new URLSearchParams({ code: 'synthetic-code', state, iss: f.f.issuer }).toString()
          : action === 'login'
            ? new URLSearchParams({ csrf }).toString()
            : '';
      if (native) valid.set('content-type', 'application/x-www-form-urlencoded');
      else valid.set('x-csrf-token', csrf);
      for (const field of ['sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest'])
        for (const mode of ['missing', 'wrong', 'duplicate']) {
          const headers = new Headers(valid);
          if (mode === 'missing') headers.delete(field);
          else if (mode === 'wrong') headers.set(field, 'unexpected');
          else headers.append(field, headers.get(field) ?? '');
          const response = await f.bff.handle(
            new Request(`https://private-bff.example/management/auth/${action}`, {
              method: 'POST',
              headers,
              body,
            }),
          );
          assert.equal(response.status, 403, `${action}: ${field} ${mode}`);
        }
      assert.equal(f.exchanges(), 0);
      assert.equal(f.calls(), 0);
    } finally {
      f.bff.dispose();
    }
  }
});

test('package A never grants authority to exact metadata on noncanonical or mixed requests', async () => {
  const f = await fixture();
  try {
    for (const path of [
      '/management/auth/bootstrap?',
      '/management/auth/bootstrap?x=1',
      '/management/auth/bootstrap/',
      '/management/auth/%62ootstrap',
      '/management/v1/principal',
      '/management/v1/models/%63hat',
      '/management/v1/models/a%2Fb',
      '/management/v1/models/a%5Cb',
    ])
      assert.equal(
        (
          await f.bff.handle(
            new Request(`https://private-bff.example${path}`, { headers: readMetadata }),
          )
        ).status,
        404,
      );
    for (const field of [
      { host: 'wrong.example' },
      { host: '' },
      { authorization: 'Bearer synthetic' },
      { 'content-length': '1' },
      { 'content-length': '0, 0' },
      { 'transfer-encoding': 'chunked' },
      { forwarded: 'host=private-bff.example' },
    ])
      assert.equal(
        (
          await f.bff.handle(
            new Request('https://private-bff.example/management/auth/bootstrap', {
              headers: { ...readMetadata, ...field },
            }),
          )
        ).status,
        400,
      );
    for (const method of ['HEAD', 'OPTIONS', 'POST']) {
      const response = await f.bff.handle(
        new Request('https://private-bff.example/management/auth/bootstrap', {
          method,
          headers: readMetadata,
        }),
      );
      assert.equal(response.status, 404);
      assert.equal(response.headers.has('access-control-allow-origin'), false);
    }
    const forged = await f.bff.handle(
      new Request('https://private-bff.example/management/auth/session', {
        headers: { ...readMetadata, cookie: '__Host-og-session=forged' },
      }),
    );
    assert.equal(forged.status, 401);
    assert.equal(f.calls(), 0);
  } finally {
    f.bff.dispose();
  }
});

async function fixture(
  build: (
    ports: PrivateStagingBffPorts,
  ) => ReturnType<typeof createPrivateStagingBff> = createPrivateStagingBff,
) {
  const f = await createSsoAccessTokenFixture();
  let time = f.nowSeconds * 1000;
  let mono = 0;
  let nonce = '';
  let calls = 0;
  let exchanges = 0;
  let denied = false;
  let exchangeGate: Promise<void> = Promise.resolve();
  const origin = 'https://private-bff.example';
  const bff = build({
    ...f.config,
    now: () => time,
    monotonic: () => mono,
    origin,
    clientId: 'human-ui',
    authorizationEndpoint: `${f.issuer}/authorize`,
    tokenEndpoint: `${f.issuer}/token`,
    clientSecret: () => 'synthetic-secret',
    tokenRequest: async (_url, init) => {
      exchanges++;
      await exchangeGate;
      assert.equal(init.redirect, 'error');
      const params = new URLSearchParams(String(init.body));
      assert.ok(params.get('code_verifier'));
      assert.equal(params.get('code'), 'synthetic-code');
      const patch = { iat: f.nowSeconds, exp: f.nowSeconds + 300, auth_time: f.nowSeconds };
      return Response.json({
        token_type: 'Bearer',
        access_token: await f.token(patch),
        id_token: await f.token({ ...patch, aud: 'human-ui', nonce }, { typ: 'JWT' }),
      });
    },
    authenticate: async () => 'synthetic-human',
    management: async (request) => {
      calls++;
      assert.equal(request.headers.has('cookie'), false);
      assert.ok(request.headers.get('authorization')?.startsWith('Bearer '));
      return denied
        ? new Response(null, { status: 403 })
        : Response.json({ principalId: 'synthetic-human' });
    },
  });
  const jar = new Map<string, string>();
  async function request(
    path: string,
    method = 'GET',
    body?: string,
    headers: Record<string, string> = {},
  ) {
    const response = await bff.handle(
      new Request(origin + path, {
        method,
        headers: {
          ...(method === 'GET'
            ? readMetadata
            : {
                host: 'private-bff.example',
                'sec-fetch-site': path.endsWith('/callback') ? 'cross-site' : 'same-origin',
                'sec-fetch-mode':
                  path.endsWith('/callback') || path.endsWith('/login')
                    ? 'navigate'
                    : 'same-origin',
                'sec-fetch-dest':
                  path.endsWith('/callback') || path.endsWith('/login') ? 'document' : 'empty',
              }),
          ...(method === 'POST' ? { origin } : {}),
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
          ...headers,
        },
        ...(body === undefined ? {} : { body }),
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const first = cookie.split(';')[0];
      assert.ok(first);
      const pair = first.split('=');
      assert.ok(pair[0]);
      if (pair[1]) jar.set(pair[0]!, pair[1]);
      else jar.delete(pair[0]!);
    }
    return response;
  }
  async function start() {
    const boot = await request('/management/auth/bootstrap');
    const { csrf } = (await boot.json()) as { csrf: string };
    const login = await request(
      '/management/auth/login',
      'POST',
      new URLSearchParams({ csrf }).toString(),
      { 'content-type': 'application/x-www-form-urlencoded' },
    );
    assert.equal(login.status, 303);
    const url = new URL(login.headers.get('location')!);
    nonce = url.searchParams.get('nonce')!;
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('prompt'), 'login');
    assert.equal(url.searchParams.get('max_age'), '0');
    assert.equal(url.searchParams.get('response_mode'), 'form_post');
    return { csrf, state: url.searchParams.get('state')! };
  }
  async function callback(state: string, extra: Record<string, string> = {}) {
    return request(
      '/management/auth/callback',
      'POST',
      new URLSearchParams({ code: 'synthetic-code', state, iss: f.issuer }).toString(),
      {
        origin: new URL(f.issuer).origin,
        'content-type': 'application/x-www-form-urlencoded',
        ...extra,
      },
    );
  }
  return {
    f,
    bff,
    request,
    start,
    callback,
    jar,
    calls: () => calls,
    exchanges: () => exchanges,
    deny: () => {
      denied = true;
    },
    advance: (ms: number) => {
      time += ms;
      mono += ms;
    },
    rollback: () => {
      time--;
    },
    gate: (promise: Promise<void>) => {
      exchangeGate = promise;
    },
  };
}

test('native same-origin login form can carry bootstrap CSRF without tokens or URL secrets', async () => {
  const f = await fixture();
  try {
    const boot = await f.request('/management/auth/bootstrap');
    const { csrf } = (await boot.json()) as { csrf: string };
    const response = await f.request(
      '/management/auth/login',
      'POST',
      new URLSearchParams({ csrf }).toString(),
      { 'content-type': 'application/x-www-form-urlencoded' },
    );
    assert.equal(response.status, 303);
    assert.equal(new URL(response.headers.get('location')!).searchParams.has('csrf'), false);
  } finally {
    f.bff.dispose();
  }
});

test('strict callback issuer/state/cookie and read path boundaries reject before protected work', async () => {
  for (const mode of [
    'missing-iss',
    'wrong-iss',
    'duplicate-state',
    'wrong-state',
    'missing-cookie',
    'missing-origin',
    'null-origin',
  ]) {
    const f = await fixture();
    try {
      const { state } = await f.start();
      const form = new URLSearchParams({ code: 'synthetic-code', state, iss: f.f.issuer });
      if (mode === 'missing-iss') form.delete('iss');
      if (mode === 'wrong-iss') form.set('iss', 'https://other.example');
      if (mode === 'duplicate-state') form.append('state', state);
      if (mode === 'wrong-state') form.set('state', 'wrong');
      if (mode === 'missing-cookie') f.jar.delete('__Host-og-login');
      const response =
        mode === 'missing-origin'
          ? await f.bff.handle(
              new Request('https://private-bff.example/management/auth/callback', {
                method: 'POST',
                headers: {
                  host: 'private-bff.example',
                  'sec-fetch-site': 'cross-site',
                  'sec-fetch-mode': 'navigate',
                  'sec-fetch-dest': 'document',
                  cookie: `__Host-og-login=${f.jar.get('__Host-og-login')}`,
                  'content-type': 'application/x-www-form-urlencoded',
                },
                body: form.toString(),
              }),
            )
          : await f.request('/management/auth/callback', 'POST', form.toString(), {
              origin: mode === 'null-origin' ? 'null' : new URL(f.f.issuer).origin,
              'content-type': 'application/x-www-form-urlencoded',
            });
      assert.equal(response.status, mode.endsWith('origin') ? 403 : 401);
      assert.equal(f.calls(), 0);
      assert.equal((await f.request('/management/auth/session')).status, 401);
    } finally {
      f.bff.dispose();
    }
  }
});

test('cross-site callback needs only the temporary cookie and consumes the browser-bound transaction', async () => {
  const f = await fixture();
  try {
    const { state } = await f.start();
    const temporary = f.jar.get('__Host-og-login');
    assert.ok(temporary);
    const response = await f.callback(state, { cookie: `__Host-og-login=${temporary}` });
    assert.equal(response.status, 303);
    assert.equal(f.jar.has('__Host-og-login'), false);
    assert.equal((await f.request('/management/auth/session')).status, 200);
  } finally {
    f.bff.dispose();
  }
});

test('buffered private response is suppressed after logout and oversized responses fail closed', async () => {
  let _release!: () => void;
  let oversized = false;
  const f = await fixture((ports) =>
    createPrivateStagingBff({
      ...ports,
      management: async (request) => {
        if (new URL(request.url).pathname.endsWith('/me'))
          return Response.json({ principalId: 'synthetic-human' });
        if (oversized)
          return new Response('x'.repeat(1048577), {
            headers: { 'content-type': 'application/json' },
          });
        return new Response(
          new ReadableStream({
            start(controller) {
              _release = () => {
                controller.enqueue(new TextEncoder().encode('{"private":"synthetic"}'));
                controller.close();
              };
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      },
    }),
  );
  try {
    await f.callback((await f.start()).state);
    const { csrf } = (await (await f.request('/management/auth/session')).json()) as {
      csrf: string;
    };
    const pending = f.request('/management/v1/models');
    await new Promise((resolve) => setImmediate(resolve));
    await f.request('/management/auth/logout', 'POST', '', { 'x-csrf-token': csrf });
    assert.ok([401, 503].includes((await pending).status));
    await f.callback((await f.start()).state);
    oversized = true;
    assert.equal((await f.request('/management/v1/models')).status, 503);
  } finally {
    f.bff.dispose();
  }
});

test('cookies, Host, Origin, body, forwarding and mutation failures have no private calls', async () => {
  const f = await fixture();
  try {
    for (const headers of [
      { origin: '' },
      { origin: 'null' },
      { host: 'wrong.example' },
      { forwarded: 'host=wrong' },
      { cookie: '__Host-og-session=a; __Host-og-session=b' },
      { cookie: 'x'.repeat(8193) },
    ])
      assert.ok(
        (await f.request('/management/auth/bootstrap', 'GET', undefined, headers)).status >= 400,
      );
    for (const path of [
      '/management/v1/audit',
      '/management/v1/usage',
      '/management/v1/models/%2e',
      '/management/v1/models/a%5Cb',
      '/management/v1/principal',
    ])
      assert.equal((await f.request(path)).status, 404);
    assert.equal(f.calls(), 0);
  } finally {
    f.bff.dispose();
  }
});

test('private browser-bound flow reads without leaking bearer, then logout denies', async () => {
  const f = await fixture();
  try {
    const { state } = await f.start();
    const callback = await f.callback(state);
    assert.equal(callback.status, 303);
    assert.equal(f.bff.canCommit(callback), true);
    const cookies = callback.headers.getSetCookie().join(';');
    assert.match(cookies, /HttpOnly/);
    assert.match(cookies, /Secure/);
    assert.match(cookies, /SameSite=Lax/);
    assert.equal(await callback.text(), '');
    const session = await f.request('/management/auth/session');
    const projection = (await session.json()) as { principalId: string; csrf: string };
    assert.equal(projection.principalId, 'synthetic-human');
    assert.equal(JSON.stringify(projection).includes('access_token'), false);
    assert.equal((await f.request('/management/v1/models')).status, 200);
    assert.equal(
      (await f.request('/management/auth/logout', 'POST', '', { 'x-csrf-token': projection.csrf }))
        .status,
      204,
    );
    assert.equal(f.bff.canCommit(callback), false);
    assert.equal((await f.request('/management/v1/me')).status, 401);
    // Session status plus identity checks before/after the canonical model read.
    assert.equal(f.calls(), 4);
  } finally {
    f.bff.dispose();
  }
});

test('concrete migrated SQL composition retains fresh binding, model IAM and durable audit', async () => {
  const db = new PGlite();
  await applyPgliteTestMigrations(db);
  await db.exec(
    await readFile(
      new URL('../contracts/sql/current-principal-audit.sql', import.meta.url),
      'utf8',
    ),
  );
  let auditFailure = false;
  let id = 0;
  const client = {
    query: (sql: string, params: readonly unknown[]) => {
      if (auditFailure && sql.includes('INSERT INTO'))
        throw new Error('synthetic private audit failure');
      return db.query(sql, [...params]);
    },
  };
  const f = await fixture((ports) =>
    createPostgresPrivateStagingBff({ ...ports, client, newRequestId: () => `staging-${++id}` }),
  );
  try {
    await db.exec(`INSERT INTO iam_principals VALUES ('human','human',true);
      INSERT INTO iam_policies VALUES ('reader','v1','[{"effect":"Allow","actions":["llm:InvokeModel","llm:UseProvider"],"resources":["model:*","provider:openai"]}]');
      INSERT INTO iam_principal_policies VALUES ('human','reader');
      INSERT INTO catalog_models(alias,created_at_seconds,enabled) VALUES ('chat',42,true);
      INSERT INTO catalog_routes(route_id,alias,kind,version,credential_ref,candidates) VALUES ('direct','chat','managed','v1',NULL,'[{"id":"one","kind":"managed","providerId":"openai","upstreamModelId":"synthetic-only"}]');
      UPDATE catalog_models SET active_route_id='direct' WHERE alias='chat';`);
    await db.query('INSERT INTO iam_sso_identity_bindings VALUES ($1,$2,$3)', [
      f.f.issuer,
      f.f.subject,
      'human',
    ]);
    assert.equal((await f.callback((await f.start()).state)).status, 303);
    const list = await f.request('/management/v1/models');
    assert.equal(list.status, 200);
    assert.match(await list.text(), /chat/u);
    assert.equal((await f.request('/management/v1/models/chat')).status, 200);
    const audit = await db.query('SELECT * FROM sso_catalog_audit_events');
    assert.equal(audit.rows.length, 2);
    await db.exec("UPDATE iam_principals SET active=false WHERE principal_id='human'");
    assert.equal((await f.request('/management/v1/me')).status, 401);
    await db.exec("UPDATE iam_principals SET active=true WHERE principal_id='human'");
    assert.equal((await f.callback((await f.start()).state)).status, 303);
    await db.exec('DELETE FROM iam_sso_identity_bindings');
    assert.equal((await f.request('/management/v1/me')).status, 401);
    await db.query('INSERT INTO iam_sso_identity_bindings VALUES ($1,$2,$3)', [
      f.f.issuer,
      f.f.subject,
      'human',
    ]);
    assert.equal((await f.callback((await f.start()).state)).status, 303);
    await db.exec(
      `INSERT INTO iam_policies VALUES ('denied','v1','[{"effect":"Deny","actions":["llm:UseProvider"],"resources":["provider:openai"]}]'); INSERT INTO iam_principal_policies VALUES ('human','denied');`,
    );
    // Canonical catalog deliberately hides a model denied by IAM as missing.
    assert.equal((await f.request('/management/v1/models/chat')).status, 404);
    await db.exec("DELETE FROM iam_principal_policies WHERE policy_id='denied'");
    assert.equal((await f.callback((await f.start()).state)).status, 303);
    auditFailure = true;
    assert.equal((await f.request('/management/v1/models')).status, 503);
  } finally {
    f.bff.dispose();
    await db.close();
  }
});

test('live SQL binding remap invalidates the old session before status, principal or model disclosure', async () => {
  const db = new PGlite();
  await applyPgliteTestMigrations(db);
  await db.exec(
    await readFile(
      new URL('../contracts/sql/current-principal-audit.sql', import.meta.url),
      'utf8',
    ),
  );
  let requestId = 0;
  const client = { query: (sql: string, params: readonly unknown[]) => db.query(sql, [...params]) };
  const f = await fixture((ports) =>
    createPostgresPrivateStagingBff({
      ...ports,
      client,
      newRequestId: () => `remap-${++requestId}`,
    }),
  );
  try {
    await db.exec(`INSERT INTO iam_principals VALUES ('human-A','human',true),('human-B','human',true);
      INSERT INTO iam_policies VALUES ('reader','v1','[{"effect":"Allow","actions":["llm:InvokeModel","llm:UseProvider"],"resources":["model:*","provider:openai"]}]');
      INSERT INTO iam_principal_policies VALUES ('human-A','reader');
      INSERT INTO catalog_models(alias,created_at_seconds,enabled) VALUES ('chat',42,true);
      INSERT INTO catalog_routes(route_id,alias,kind,version,credential_ref,candidates) VALUES ('direct','chat','managed','v1',NULL,'[{"id":"one","kind":"managed","providerId":"openai","upstreamModelId":"synthetic-only"}]');
      UPDATE catalog_models SET active_route_id='direct' WHERE alias='chat';`);
    await db.query('INSERT INTO iam_sso_identity_bindings VALUES ($1,$2,$3)', [
      f.f.issuer,
      f.f.subject,
      'human-A',
    ]);
    for (const path of ['/management/auth/session', '/management/v1/me', '/management/v1/models']) {
      await db.exec("UPDATE iam_sso_identity_bindings SET principal_id='human-A'");
      assert.equal((await f.callback((await f.start()).state)).status, 303);
      const prior = await f.request('/management/auth/session');
      const previous = (await prior.json()) as { principalId: string; csrf: string };
      assert.equal(previous.principalId, 'human-A');
      const before = await db.query('SELECT * FROM sso_catalog_audit_events');
      await db.exec("UPDATE iam_sso_identity_bindings SET principal_id='human-B'");
      const changed = await f.request(path);
      assert.equal(changed.status, 401, `first read after remap: ${path}`);
      assert.ok(!/human-[AB]/u.test(await changed.text()));
      assert.equal(f.bff.canCommit(prior), false);
      for (const next of ['/management/auth/session', '/management/v1/me', '/management/v1/models'])
        assert.equal((await f.request(next)).status, 401);
      assert.equal(
        (await f.request('/management/auth/logout', 'POST', '', { 'x-csrf-token': previous.csrf }))
          .status,
        403,
      );
      assert.equal(
        (await db.query('SELECT * FROM sso_catalog_audit_events')).rows.length,
        before.rows.length,
      );
      const identityAudit = await db.query<{ principal_id: string }>(
        'SELECT principal_id FROM sso_current_principal_audit_events ORDER BY event_id DESC LIMIT 1',
      );
      assert.equal(identityAudit.rows[0]?.principal_id, 'human-B');
      assert.equal((await f.callback((await f.start()).state)).status, 303);
      assert.equal(
        ((await (await f.request('/management/auth/session')).json()) as { principalId: string })
          .principalId,
        'human-B',
      );
      assert.equal((await f.request('/management/v1/models/chat')).status, 404);
      const modelAudit = await db.query<{ principal_id: string }>(
        'SELECT principal_id FROM sso_catalog_audit_events ORDER BY event_id DESC LIMIT 1',
      );
      assert.equal(modelAudit.rows[0]?.principal_id, 'human-B');
    }
  } finally {
    f.bff.dispose();
    await db.close();
  }
});

test('malformed fresh principal and a remap during a model read suppress private results', async () => {
  for (const mode of ['malformed', 'remap-during-read']) {
    let current = 'synthetic-human';
    const f = await fixture((ports) =>
      createPrivateStagingBff({
        ...ports,
        management: async (request) => {
          if (new URL(request.url).pathname.endsWith('/me'))
            return mode === 'malformed'
              ? Response.json({ unexpected: 'private-value' })
              : Response.json({ principalId: current });
          current = 'different-human';
          return Response.json({ data: [{ id: 'private-new-identity-model' }] });
        },
      }),
    );
    try {
      await f.callback((await f.start()).state);
      const result = await f.request(
        mode === 'malformed' ? '/management/auth/session' : '/management/v1/models',
      );
      assert.ok([401, 503].includes(result.status));
      assert.ok(!(await result.text()).includes('private-'));
      assert.equal((await f.request('/management/v1/me')).status, 401);
    } finally {
      f.bff.dispose();
    }
  }
});

test('missing GET metadata and null POST Origin remain denied without fallback', async () => {
  const f = await fixture();
  try {
    for (const path of [
      '/management/auth/session',
      '/management/auth/bootstrap',
      '/management/v1/models',
    ]) {
      // Node Request does not supply a browser Origin automatically. This asserts
      // server denial only; it is not an observed native browser result.
      assert.equal(
        (
          await f.bff.handle(
            new Request(`https://private-bff.example${path}`, {
              headers: { host: 'private-bff.example' },
            }),
          )
        ).status,
        403,
      );
    }
    const { csrf } = await f.start();
    assert.equal(
      (
        await f.request('/management/auth/login', 'POST', '', {
          'x-csrf-token': csrf,
          origin: 'null',
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.request('/management/auth/cancel', 'POST', '', {
          'x-csrf-token': csrf,
          origin: 'null',
        })
      ).status,
      403,
    );
    const next = await f.start();
    await f.callback(next.state);
    const status = (await (await f.request('/management/auth/session')).json()) as { csrf: string };
    assert.equal(
      (
        await f.request('/management/auth/logout', 'POST', '', {
          'x-csrf-token': status.csrf,
          origin: 'null',
        })
      ).status,
      403,
    );
  } finally {
    f.bff.dispose();
  }
});

test('identity checks and model buffering share the original ten-second operation budget', async () => {
  let tick = () => {};
  const f = await fixture((ports) =>
    createPrivateStagingBff({
      ...ports,
      management: async (request) => {
        tick();
        return new URL(request.url).pathname.endsWith('/me')
          ? Response.json({ principalId: 'synthetic-human' })
          : Response.json({ data: [{ id: 'private-timeout-model' }] });
      },
    }),
  );
  try {
    await f.callback((await f.start()).state);
    tick = () => f.advance(4000);
    const result = await f.request('/management/v1/models');
    assert.ok([401, 503].includes(result.status));
    assert.ok(!(await result.text()).includes('private-timeout-model'));
  } finally {
    f.bff.dispose();
  }
});

test('issuer and authentication failures expose fixed errors and create no session', async () => {
  for (const mode of [
    'exchange-throws',
    'bad-json',
    'oversized',
    'wrong-token-type',
    'id-token-missing',
    'binding-rejected',
  ]) {
    const f = await fixture((ports) =>
      createPrivateStagingBff({
        ...ports,
        tokenRequest: async (url, init) => {
          if (mode === 'exchange-throws') throw new Error('synthetic-private-diagnostic');
          if (mode === 'bad-json')
            return new Response('synthetic-private-diagnostic', {
              headers: { 'content-type': 'application/json' },
            });
          if (mode === 'oversized')
            return new Response('s'.repeat(65537), {
              headers: { 'content-type': 'application/json' },
            });
          const response = await ports.tokenRequest(url, init);
          const data = (await response.json()) as Record<string, unknown>;
          if (mode === 'wrong-token-type') data.token_type = 'ID';
          if (mode === 'id-token-missing') delete data.id_token;
          return Response.json(data);
        },
        authenticate: async (token) => {
          if (mode === 'binding-rejected') throw new Error('synthetic-private-diagnostic');
          return ports.authenticate(token);
        },
      }),
    );
    try {
      const response = await f.callback((await f.start()).state);
      assert.equal(response.status, 401);
      assert.ok(!(await response.text()).includes('synthetic-private-diagnostic'));
      assert.equal(f.jar.has('__Host-og-session'), false);
      assert.equal(f.calls(), 0);
    } finally {
      f.bff.dispose();
    }
  }
});

test('callback replay, wrong origin/issuer, missing CSRF and mixed bearer fail closed', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/management/auth/login', 'POST', '')).status, 403);
    const { state } = await f.start();
    assert.equal((await f.callback(state, { origin: 'null' })).status, 403);
    // A malformed terminal callback consumes/clears this browser transaction.
    assert.equal((await f.callback(state)).status, 401);
    const next = await f.start();
    assert.equal((await f.callback(next.state)).status, 303);
    assert.equal((await f.callback(next.state)).status, 401);
    assert.equal(
      (
        await f.request('/management/v1/me', 'GET', undefined, {
          authorization: 'Bearer synthetic',
        })
      ).status,
      400,
    );
    for (const path of [
      '/management/v1/proxy-tokens',
      '/v1/chat/completions',
      '/management/v1/models?x=1',
      '/management/v1/models/a%2Fb',
    ])
      assert.equal((await f.request(path)).status, 404);
    assert.equal(f.calls(), 0);
  } finally {
    f.bff.dispose();
  }
});

test('expiry, wall rollback and fresh server Deny terminate sessions', async () => {
  for (const action of ['expiry', 'rollback', 'deny']) {
    const f = await fixture();
    try {
      await f.callback((await f.start()).state);
      if (action === 'expiry') f.advance(300000);
      if (action === 'rollback') f.rollback();
      if (action === 'deny') f.deny();
      assert.ok([401, 403, 503].includes((await f.request('/management/v1/me')).status));
      assert.ok([401, 503].includes((await f.request('/management/auth/session')).status));
    } finally {
      f.bff.dispose();
    }
  }
});

test('cancel while code exchange is pending cannot create a late session', async () => {
  const f = await fixture();
  let release!: () => void;
  try {
    const login = await f.start();
    f.gate(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const pending = f.callback(login.state);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      (await f.request('/management/auth/cancel', 'POST', '', { 'x-csrf-token': login.csrf }))
        .status,
      204,
    );
    release();
    assert.equal((await pending).status, 401);
    assert.equal((await f.request('/management/auth/session')).status, 401);
  } finally {
    release?.();
    f.bff.dispose();
  }
});
