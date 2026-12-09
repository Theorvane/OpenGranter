/** Explicit network-none synthetic Linux harness; never an activation entry. */
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { rootCertificates } from 'node:tls';
import { privateStagingAuditDurabilitySql } from '../src/gateway/private-staging-audit-durability.ts';
import {
  preparePrivateStagingLauncher,
  privateStagingDependencyDigest,
  privateStagingDigest,
  privateStagingSchemaQueries,
  startPrivateStagingLauncher,
} from '../src/gateway/private-staging-launcher.ts';
import type { PostgresConnection } from '../src/storage/postgres-connection.ts';

assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.notEqual(process.getuid?.(), 0);
const root = '/app';
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' });
const rows = new Map(Object.keys(privateStagingSchemaQueries).map((id) => [id, [{ fixture: id }]]));
await writeFile(root + '/fixtures/app.js', 'export {};');
await writeFile(
  root + '/fixtures/jwks.json',
  JSON.stringify({ keys: [{ ...key, kid: 'synthetic-only', alg: 'RS256', use: 'sig' }] }),
);
await writeFile(
  root + '/fixtures/schema.json',
  JSON.stringify({
    version: 1,
    reviewReference: 'synthetic-only',
    checks: [...rows].map(([id, value]) => ({
      id,
      sha256: privateStagingDigest(JSON.stringify(value)),
    })),
  }),
);
const names = [
  'package.json',
  'package-lock.json',
  'scripts/start-private-staging.ts',
  'fixtures/app.js',
  'fixtures/jwks.json',
  'fixtures/schema.json',
  'fixtures/deployment.json',
];
const deployment = {
  version: 1,
  purpose: 'private-synthetic-staging-932',
  reviewReference: 'synthetic-only',
  origin: 'https://login.sanhouse.kr',
  callback: 'https://login.sanhouse.kr/management/auth/callback',
  dedicatedHost: true,
  ownershipReceiptSha256: 'a'.repeat(64),
};
const deploymentBytes = JSON.stringify(deployment),
  deploymentSha256 = privateStagingDigest(deploymentBytes);
await writeFile(root + '/fixtures/deployment.json', deploymentBytes);
async function walk(dir: string) {
  for (const entry of await readdir(root + '/' + dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) await walk(path);
    else names.push(path);
  }
}
await walk('src');
const manifest = [];
for (const path of names.sort())
  manifest.push({ path, sha256: privateStagingDigest(await readFile(root + '/' + path)) });
const manifestBytes = JSON.stringify(manifest);
await writeFile(root + '/fixtures/manifest.json', manifestBytes);
const config = {
  purpose: 'private-synthetic-staging-932',
  reviewReference: 'synthetic-only',
  origin: deployment.origin,
  callback: deployment.callback,
  deployment: { path: 'fixtures/deployment.json', sha256: deploymentSha256 },
  issuer: 'https://og-issuer.handgarden.kr/realms/opengranter-staging-932',
  clientId: 'opengranter-staging-bff',
  audience: 'opengranter-staging-management',
  host: '172.29.49.5',
  port: 8080,
  tokenPeer: '172.29.49.4',
  runtime: {
    node: process.version,
    platform: 'linux',
    arch: 'x64',
    nodeSha256: privateStagingDigest(await readFile(process.execPath)),
    lockSha256: privateStagingDigest(await readFile(root + '/package-lock.json')),
    dependencyTreeSha256: await privateStagingDependencyDigest(root + '/node_modules'),
    caSha256: privateStagingDigest(JSON.stringify(rootCertificates)),
    imageDigest: '0'.repeat(64),
  },
  manifest: { path: 'fixtures/manifest.json', sha256: privateStagingDigest(manifestBytes) },
  browser: 'fixtures/app.js',
  jwks: 'fixtures/jwks.json',
  schema: 'fixtures/schema.json',
  database: {
    host: '172.29.50.2',
    tlsServername: 'synthetic-db.example',
    port: 5432,
    name: 'synthetic_bff',
    role: 'synthetic_reader',
    oid: 42,
    serverVersion: 170000,
    passwordFile: '/run/secrets/not-read',
    dedicatedReview: 'synthetic-only',
  },
  clientSecretFile: '/run/secrets/not-read',
};
const bytes = JSON.stringify(config),
  path = root + '/fixtures/operator.json';
await writeFile(path, bytes);
const prepared = await preparePrivateStagingLauncher(
  root,
  path,
  privateStagingDigest(bytes),
  deploymentSha256,
);
await assert.rejects(
  preparePrivateStagingLauncher(root, path, privateStagingDigest(bytes), 'b'.repeat(64)),
  /Private staging launcher unavailable/u,
);
const conflicting = JSON.stringify({
  ...config,
  origin: 'https://og-login.sanhouse.kr',
  callback: 'https://og-login.sanhouse.kr/management/auth/callback',
});
await writeFile(path, conflicting);
await assert.rejects(
  preparePrivateStagingLauncher(root, path, privateStagingDigest(conflicting), deploymentSha256),
  /Private staging launcher unavailable/u,
);
await writeFile(path, bytes);
let closed = 0,
  exchanges = 0;
const db = config.database;
const query = async (sql: string) => {
  if (sql === privateStagingAuditDurabilitySql) return { rows: [{ allowed: true }] };
  if (sql === 'SET TRANSACTION READ ONLY') return { rows: [] };
  if (sql.startsWith('SELECT current_database()'))
    return {
      rows: [
        {
          database: db.name,
          role: db.role,
          session_role: db.role,
          address: db.host,
          port: db.port,
          database_oid: db.oid,
          server_version: db.serverVersion,
          tls: true,
          rolsuper: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolreplication: false,
          rolbypassrls: false,
        },
      ],
    };
  for (const [id, value] of Object.entries(privateStagingSchemaQueries))
    if (sql === value) return { rows: rows.get(id)! };
  if (sql.includes('has_table_privilege') || sql.includes('has_schema_privilege'))
    return { rows: [{ allowed: true }] };
  throw Error('Synthetic SQL boundary');
};
const connection = {
  query,
  transaction: async <T>(fn: Parameters<PostgresConnection['transaction']>[0]) =>
    fn({
      query,
      exec: async () => {
        throw Error('No DDL');
      },
    }) as Promise<T>,
  close: async () => {
    closed++;
  },
} as PostgresConnection;
const runtime = await startPrivateStagingLauncher(prepared, {
  openConnection: async () => connection,
  readClientSecret: async () => 'synthetic-only',
  tokenRequest: async () => {
    exchanges++;
    throw Error('No issuer');
  },
  listen: async (server) => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  },
});
try {
  assert.ok(runtime.address && typeof runtime.address !== 'string');
  const port = runtime.address.port;
  const status = await new Promise<number | undefined>((yes, no) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: '/management/auth/session',
        headers: {
          host: 'login.sanhouse.kr',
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
  assert.equal(status, 401);
} finally {
  await runtime.close();
}
assert.equal(closed, 1);
assert.equal(exchanges, 0);
await writeFile(root + '/fixtures/app.js', 'tampered');
await assert.rejects(
  preparePrivateStagingLauncher(root, path, privateStagingDigest(bytes), deploymentSha256),
  /Private staging launcher unavailable/u,
);
console.log(
  JSON.stringify({
    result: 'PASS synthetic Linux launcher',
    node: process.version,
    arch: process.arch,
    nonroot: true,
    artifactsAndRuntimePinsVerified: true,
    tamperDenied: true,
    closed,
    exchanges,
    limits:
      'synthetic DB identity/schema/privileges and secret port; no actual DB/TLS/issuer/provider/configuration approval',
  }),
);
