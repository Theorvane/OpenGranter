import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  type PreparedPrivateStagingLauncher,
  parsePrivateStagingOperatorConfig,
  preparePrivateStagingLauncher,
  privateStagingDigest,
  privateStagingSchemaQueries,
  readPrivateStagingFile,
  startPrivateStagingLauncher,
} from '../src/gateway/private-staging-launcher.ts';
import type { PostgresConnection } from '../src/storage/postgres-connection.ts';
import { applyPgliteTestMigrations } from './helpers/apply-test-migrations.ts';

test('launcher rejects missing operator pins and all implicit activation', () => {
  for (const value of [
    undefined,
    {},
    { mode: 'production' },
    { bootstrapModule: '/tmp/arbitrary.mjs' },
  ])
    assert.throws(
      () => parsePrivateStagingOperatorConfig(value),
      /Private staging launcher unavailable/u,
    );
});

test('small pinned files do not retain the per-file maximum allocation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'og-launcher-memory-'));
  try {
    const path = join(directory, 'small.json');
    await writeFile(path, '{}');
    const bytes = await readPrivateStagingFile(path, 8 * 1024 * 1024);
    assert.equal(bytes.toString(), '{}');
    assert.ok(
      bytes.buffer.byteLength <= 65536,
      'small manifest entries must not retain 8 MiB each',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const pin = 'a'.repeat(64);
const config = {
  purpose: 'private-synthetic-staging-932',
  reviewReference: 'synthetic-only',
  origin: 'https://og-login.sanhouse.kr',
  issuer: 'https://og-issuer.handgarden.kr/realms/opengranter-staging-932',
  clientId: 'opengranter-staging-bff',
  audience: 'opengranter-staging-management',
  host: '172.29.49.5',
  port: 8080,
  tokenPeer: '172.29.49.4',
  runtime: {
    node: 'v22.23.5',
    platform: 'linux',
    arch: 'x64',
    nodeSha256: pin,
    lockSha256: pin,
    dependencyTreeSha256: pin,
    caSha256: pin,
    imageDigest: pin,
  },
  manifest: { path: 'manifest.json', sha256: pin },
  browser: 'artifacts/app.js',
  jwks: 'artifacts/jwks.json',
  schema: 'artifacts/schema.json',
  database: {
    host: '172.29.50.2',
    tlsServername: 'synthetic-db.example',
    port: 5432,
    name: 'synthetic_bff',
    role: 'synthetic_reader',
    oid: 42,
    serverVersion: 170000,
    passwordFile: '/run/secrets/synthetic-db',
    dedicatedReview: 'synthetic-only',
  },
  clientSecretFile: '/run/secrets/synthetic-client',
};
test('operator contract pins fixed isolated network and identity without inferred defaults', () => {
  assert.deepEqual(parsePrivateStagingOperatorConfig(config), config);
  for (const patch of [
    { host: '0.0.0.0' },
    { host: '127.0.0.1' },
    { origin: 'https://other.example' },
    { tokenPeer: '172.29.49.3' },
    { port: 80 },
    { runtime: { ...config.runtime, nodeSha256: '' } },
    { database: { ...config.database, host: '8.8.8.8' } },
    { database: { ...config.database, name: 'keycloak' } },
    { database: { ...config.database, role: 'postgres' } },
    { database: { ...config.database, oid: 0 } },
    { clientSecretFile: '/etc/passwd' },
    { database: { ...config.database, passwordFile: '/run/secrets/../other' } },
  ])
    assert.throws(
      () => parsePrivateStagingOperatorConfig({ ...config, ...patch }),
      /Private staging launcher unavailable/u,
    );
});
test('preparation rejects wrong config hash or runtime before any private access', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'og-staging-launcher-'));
  try {
    const path = join(directory, 'config.json');
    const bytes = JSON.stringify(config);
    await writeFile(path, bytes);
    await assert.rejects(
      preparePrivateStagingLauncher(directory, path, pin),
      /Private staging launcher unavailable/u,
    );
    await assert.rejects(
      preparePrivateStagingLauncher(directory, path, privateStagingDigest(bytes)),
      /Private staging launcher unavailable/u,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

async function fixture() {
  const db = new PGlite();
  await applyPgliteTestMigrations(db);
  await db.exec(
    await readFile(
      new URL('../contracts/sql/current-principal-audit.sql', import.meta.url),
      'utf8',
    ),
  );
  const database = (await db.query<{ name: string }>('SELECT current_database() AS name')).rows[0]!
    .name;
  await db.exec(`CREATE ROLE synthetic_reader NOLOGIN;
    REVOKE CREATE,TEMP ON DATABASE "${database.replaceAll('"', '""')}" FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO synthetic_reader;
    GRANT SELECT ON iam_principals,iam_roles,iam_policies,iam_principal_policies,iam_principal_roles,iam_role_policies,catalog_models,catalog_routes,iam_sso_identity_bindings TO synthetic_reader;
    GRANT SELECT,INSERT ON sso_catalog_audit_events,sso_current_principal_audit_events TO synthetic_reader;
    GRANT USAGE ON SEQUENCE sso_catalog_audit_events_event_id_seq,sso_current_principal_audit_events_event_id_seq TO synthetic_reader;`);
  const checks = [];
  for (const [id, sql] of Object.entries(privateStagingSchemaQueries))
    checks.push({ id, sha256: privateStagingDigest(JSON.stringify((await db.query(sql)).rows)) });
  const publicKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
    format: 'jwk',
  });
  const prepared = {
    config: parsePrivateStagingOperatorConfig(config),
    javascript: 'export {};',
    jwks: { keys: [{ ...publicKey, kid: 'synthetic-only', alg: 'RS256', use: 'sig' }] },
    schema: { version: 1, reviewReference: 'synthetic-only', checks },
  } as PreparedPrivateStagingLauncher;
  let closed = 0,
    listened = 0,
    secret = 0;
  let badIdentity = false,
    wrongTarget = false,
    fail = false;
  const query = async (
    sql: string,
    params: readonly unknown[] = [],
    run: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }> = db.query.bind(db),
  ) => {
    if (fail) throw Error('synthetic-driver-sentinel');
    if (sql.startsWith('SELECT current_database()'))
      return {
        rows: [
          {
            database: config.database.name,
            role: config.database.role,
            session_role: config.database.role,
            address: wrongTarget ? '172.29.50.99' : config.database.host,
            port: config.database.port,
            database_oid: config.database.oid,
            server_version: config.database.serverVersion,
            tls: true,
            rolsuper: badIdentity,
            rolcreatedb: false,
            rolcreaterole: false,
            rolreplication: false,
            rolbypassrls: false,
          },
        ],
      };
    return run(sql, [...params]);
  };
  const connection = {
    query,
    transaction: async <T>(fn: Parameters<PostgresConnection['transaction']>[0]) =>
      db.transaction(async (tx) => {
        await tx.exec('SET LOCAL ROLE synthetic_reader');
        return fn({
          query: async (sql, params) => query(sql, params, tx.query.bind(tx)),
          exec: (sql) => tx.exec(sql),
        });
      }) as Promise<T>,
    close: async () => {
      closed++;
    },
  } as PostgresConnection;
  const ports = {
    openConnection: async () => connection,
    readClientSecret: async () => {
      secret++;
      return 'synthetic-client-secret';
    },
    tokenRequest: async () => {
      throw Error('No issuer');
    },
    listen: async (server: import('node:http').Server) => {
      listened++;
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
    },
  };
  return {
    db,
    prepared,
    ports,
    stats: () => ({ closed, listened, secret }),
    badIdentity: () => {
      badIdentity = true;
    },
    wrongTarget: () => {
      wrongTarget = true;
    },
    badPrivilege: () =>
      db.exec('REVOKE INSERT ON sso_current_principal_audit_events FROM synthetic_reader'),
    fail: () => {
      fail = true;
    },
  };
}
test('real schema descriptors gate listener; synthetic process starts, denies wrong Host and stops once', async () => {
  const f = await fixture();
  let runtime: Awaited<ReturnType<typeof startPrivateStagingLauncher>> | undefined;
  try {
    runtime = await startPrivateStagingLauncher(f.prepared, f.ports);
    assert.ok(runtime.address && typeof runtime.address !== 'string');
    const port = runtime.address.port;
    const get = (host: string) =>
      new Promise<number | undefined>((yes, no) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            path: '/management/auth/session',
            headers: {
              host,
              'sec-fetch-site': 'same-origin',
              'sec-fetch-mode': 'same-origin',
              'sec-fetch-dest': 'empty',
              'x-og-staging-read': '1',
              accept: 'application/json',
            },
          },
          (res) => {
            res.resume();
            res.on('end', () => yes(res.statusCode));
          },
        );
        req.on('error', no);
        req.end();
      });
    assert.equal(await get('og-login.sanhouse.kr'), 401);
    assert.equal(await get('wrong.example'), 503);
    await Promise.all([runtime.close(), runtime.close()]);
    assert.deepEqual(f.stats(), { closed: 1, listened: 1, secret: 1 });
  } finally {
    await runtime?.close();
    await f.db.close();
  }
});
test('missing audit/schema drift, privileged identity, denied audit and failed database refuse before secret/listen', async () => {
  for (const mode of [
    'missing-audit',
    'drift',
    'identity',
    'wrong-target',
    'audit-denied',
    'database',
    'cancel',
  ]) {
    const f = await fixture();
    try {
      if (mode === 'missing-audit')
        await f.db.exec('DROP TABLE sso_current_principal_audit_events');
      if (mode === 'drift')
        await f.db.exec(
          'ALTER TABLE iam_sso_identity_bindings DROP CONSTRAINT iam_sso_identity_bindings_pkey',
        );
      if (mode === 'identity') f.badIdentity();
      if (mode === 'wrong-target') f.wrongTarget();
      if (mode === 'audit-denied') await f.badPrivilege();
      if (mode === 'database') f.fail();
      const signal = new AbortController();
      if (mode === 'cancel') signal.abort();
      await assert.rejects(
        startPrivateStagingLauncher(f.prepared, { ...f.ports, signal: signal.signal }),
        /Private staging launcher unavailable/u,
      );
      assert.deepEqual(f.stats(), { closed: mode === 'cancel' ? 0 : 1, listened: 0, secret: 0 });
    } finally {
      await f.db.close();
    }
  }
});

test('listener or secret failure and late cancellation close owned DB without exposing details', async () => {
  for (const mode of ['listen', 'secret', 'late-cancel']) {
    const f = await fixture();
    const cancellation = new AbortController();
    try {
      const ports = { ...f.ports, signal: cancellation.signal };
      if (mode === 'listen')
        ports.listen = async (server) => {
          await f.ports.listen(server);
          throw Error('sensitive-listen-sentinel');
        };
      if (mode === 'secret')
        ports.readClientSecret = async () => {
          throw Error('sensitive-secret-sentinel');
        };
      if (mode === 'late-cancel')
        ports.readClientSecret = async () => {
          cancellation.abort();
          return 'synthetic';
        };
      await assert.rejects(
        startPrivateStagingLauncher(f.prepared, ports),
        /^Error: Private staging launcher unavailable$/u,
      );
      assert.equal(f.stats().closed, 1);
    } finally {
      await f.db.close();
    }
  }
});
test('separate executable refuses incomplete invocation with constant diagnostics and no fallback', () => {
  const result = spawnSync(
    process.execPath,
    ['--experimental-strip-types', 'scripts/start-private-staging.ts', 'synthetic-sensitive-path'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'Private staging launcher unavailable\n');
});

test('cancellation while opening prevents all later schema/secret work', async () => {
  const f = await fixture();
  const cancellation = new AbortController();
  let queries = 0;
  try {
    await assert.rejects(
      startPrivateStagingLauncher(f.prepared, {
        ...f.ports,
        signal: cancellation.signal,
        openConnection: async () => {
          const connection = await f.ports.openConnection();
          cancellation.abort();
          return {
            ...connection,
            transaction: async () => {
              queries++;
              throw Error('must not query');
            },
          };
        },
      }),
      /Private staging launcher unavailable/u,
    );
    assert.equal(queries, 0);
    assert.deepEqual(f.stats(), { closed: 1, listened: 0, secret: 0 });
  } finally {
    await f.db.close();
  }
});
