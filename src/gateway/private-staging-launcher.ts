import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import type { Server } from 'node:http';
import { isIP } from 'node:net';
import { isAbsolute, relative, resolve } from 'node:path';
import { rootCertificates } from 'node:tls';
import { z } from 'zod';
import { createPrivateStagingTokenValidator } from '../identity/private-staging-tokens.ts';
import type { PostgresConnection } from '../storage/postgres-connection.ts';
import { createPostgresPrivateStagingBrowserServer } from './postgres-private-staging-bff.ts';
import {
  createPrivateStagingDurableClient,
  verifyPrivateStagingAuditDurability,
} from './private-staging-audit-durability.ts';
import type { PrivateStagingBffPorts } from './private-staging-bff.ts';

const unavailable = () => new Error('Private staging launcher unavailable');
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const name = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/u);
const file = z
  .string()
  .regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_.-]+)*$/u)
  .refine((value) => value.split('/').every((part) => part !== '.' && part !== '..'));
const secret = z.string().regex(/^\/run\/secrets\/[a-zA-Z0-9_-]+$/u);
const privateIp = z
  .string()
  .refine(
    (value) => isIP(value) === 4 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u.test(value),
  );
const bffOrigin = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.origin === value &&
      !url.port &&
      url.hostname.length <= 253 &&
      isIP(url.hostname) === 0 &&
      url.hostname.includes('.') &&
      url.hostname
        .split('.')
        .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    );
  } catch {
    return false;
  }
});
const operator = z
  .strictObject({
    purpose: z.literal('private-synthetic-staging-932'),
    reviewReference: z.string().min(1).max(256),
    origin: bffOrigin,
    callback: z.string(),
    deployment: z.strictObject({ path: file, sha256: sha }),
    issuer: z.literal('https://og-issuer.handgarden.kr/realms/opengranter-staging-932'),
    clientId: z.literal('opengranter-staging-bff'),
    audience: z.literal('opengranter-staging-management'),
    host: z.literal('172.29.49.5'),
    port: z.number().int().min(1024).max(65535),
    tokenPeer: z.literal('172.29.49.4'),
    runtime: z.strictObject({
      node: z.string().regex(/^v22\.\d+\.\d+$/u),
      platform: z.literal('linux'),
      arch: z.literal('x64'),
      nodeSha256: sha,
      lockSha256: sha,
      dependencyTreeSha256: sha,
      caSha256: sha,
      imageDigest: sha,
    }),
    manifest: z.strictObject({ path: file, sha256: sha }),
    browser: file,
    jwks: file,
    schema: file,
    database: z
      .strictObject({
        host: privateIp,
        tlsServername: z
          .string()
          .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/u),
        port: z.number().int().min(1).max(65535),
        name,
        role: name,
        oid: z.number().int().positive(),
        serverVersion: z.number().int().min(140000),
        passwordFile: secret,
        dedicatedReview: z.string().min(1).max(256),
      })
      .refine(
        (value) =>
          !['postgres', 'keycloak', 'template0', 'template1'].includes(value.name) &&
          !['postgres', 'keycloak'].includes(value.role),
      ),
    clientSecretFile: secret,
  })
  .refine((value) => {
    try {
      return (
        value.callback === value.origin + '/management/auth/callback' &&
        new URL(value.origin).hostname !== new URL(value.issuer).hostname
      );
    } catch {
      return false;
    }
  });
export type PrivateStagingOperatorConfig = z.infer<typeof operator>;
export function parsePrivateStagingOperatorConfig(value: unknown): PrivateStagingOperatorConfig {
  const parsed = operator.safeParse(value);
  if (!parsed.success) throw unavailable();
  return parsed.data;
}
export const privateStagingDigest = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const deploymentContract = z.strictObject({
  version: z.literal(1),
  purpose: z.literal('private-synthetic-staging-932'),
  reviewReference: z.string().min(1).max(256),
  origin: bffOrigin,
  callback: z.string(),
  dedicatedHost: z.literal(true),
  ownershipReceiptSha256: sha,
});
/** Two externally reviewed pins select one exact origin/callback, never aliases. */
export function validatePrivateStagingDeployment(
  config: PrivateStagingOperatorConfig,
  bytes: Uint8Array,
  independentSha256: string,
): void {
  try {
    if (
      !sha.safeParse(independentSha256).success ||
      independentSha256 !== config.deployment.sha256 ||
      privateStagingDigest(bytes) !== independentSha256
    )
      throw unavailable();
    const contract = deploymentContract.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
    if (
      contract.origin !== config.origin ||
      contract.callback !== config.callback ||
      contract.callback !== contract.origin + '/management/auth/callback'
    )
      throw unavailable();
  } catch {
    throw unavailable();
  }
}
export async function privateStagingDependencyDigest(root: string): Promise<string> {
  if (!(await lstat(root)).isDirectory()) throw unavailable();
  const entries: { path: string; sha256: string }[] = [];
  let total = 0;
  async function walk(directory: string) {
    for (const entry of (await readdir(resolve(root, directory), { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    )) {
      const path = directory ? directory + '/' + entry.name : entry.name;
      if (entry.isDirectory()) await walk(path);
      else {
        if (!entry.isFile() || entries.length >= 20000) throw unavailable();
        const bytes = await readPrivateStagingFile(resolve(root, path), 8 * 1024 * 1024);
        total += bytes.length;
        if (total > 64 * 1024 * 1024) throw unavailable();
        entries.push({ path, sha256: privateStagingDigest(bytes) });
      }
    }
  }
  await walk('');
  return privateStagingDigest(JSON.stringify(entries));
}
export async function readPrivateStagingFile(
  path: string,
  maximum: number,
  privateFile = false,
): Promise<Buffer> {
  try {
    if (!isAbsolute(path)) throw unavailable();
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        (privateFile && stat.size < 1) ||
        stat.size > maximum ||
        (privateFile && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))
      )
        throw unavailable();
      const bytes = Buffer.alloc(maximum + 1);
      let size = 0;
      while (size <= maximum) {
        const chunk = await handle.read(bytes, size, maximum + 1 - size);
        if (!chunk.bytesRead) break;
        size += chunk.bytesRead;
      }
      if ((privateFile && size < 1) || size > maximum) throw unavailable();
      const result = Buffer.from(bytes.subarray(0, size));
      if (privateFile) bytes.fill(0);
      return result;
    } finally {
      await handle.close();
    }
  } catch {
    throw unavailable();
  }
}

const tables = [
  'iam_principals',
  'iam_roles',
  'iam_policies',
  'iam_principal_policies',
  'iam_principal_roles',
  'iam_role_policies',
  'catalog_models',
  'catalog_routes',
  'iam_sso_identity_bindings',
  'sso_catalog_audit_events',
  'sso_current_principal_audit_events',
];
const literals = tables.map((value) => `'${value}'`).join(',');
/** Fixed metadata queries, never operator-provided SQL. No DDL or installation. */
export const privateStagingSchemaQueries = Object.freeze({
  columns: `SELECT table_name,column_name,data_type,is_nullable,column_default,is_identity,identity_generation,collation_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN (${literals}) ORDER BY table_name,ordinal_position`,
  constraints: `SELECT c.relname AS table_name,k.conname,k.contype,k.convalidated,k.condeferrable,pg_get_constraintdef(k.oid) AS definition FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid=k.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (${literals}) ORDER BY c.relname,k.conname`,
  indexes: `SELECT tablename,indexname,indexdef FROM pg_catalog.pg_indexes WHERE schemaname='public' AND tablename IN (${literals}) ORDER BY tablename,indexname`,
});
const schemaIds = ['columns', 'constraints', 'indexes'] as const;
const schemaManifest = z.strictObject({
  version: z.literal(1),
  reviewReference: z.string().min(1).max(256),
  checks: z.array(z.strictObject({ id: z.enum(schemaIds), sha256: sha })).length(3),
});
type SchemaManifest = z.infer<typeof schemaManifest>;
export interface PreparedPrivateStagingLauncher {
  readonly config: PrivateStagingOperatorConfig;
  readonly javascript: string;
  readonly jwks: unknown;
  readonly schema: SchemaManifest;
  readonly deployment: Uint8Array;
  readonly deploymentSha256: string;
}

/** Out-of-band reviewed config SHA is the trust root, not a self-approval field. */
export async function preparePrivateStagingLauncher(
  root: string,
  configPath: string,
  expected: string,
  independentDeploymentSha256: string,
): Promise<PreparedPrivateStagingLauncher> {
  try {
    root = await realpath(root);
    if (!sha.safeParse(expected).success) throw unavailable();
    const bytes = await readPrivateStagingFile(configPath, 65536);
    if (privateStagingDigest(bytes) !== expected) throw unavailable();
    const config = parsePrivateStagingOperatorConfig(JSON.parse(bytes.toString('utf8')));
    if (
      !sha.safeParse(independentDeploymentSha256).success ||
      config.deployment.sha256 !== independentDeploymentSha256
    )
      throw unavailable();
    if (
      privateStagingDigest(JSON.stringify(rootCertificates)) !== config.runtime.caSha256 ||
      (await privateStagingDependencyDigest(resolve(root, 'node_modules'))) !==
        config.runtime.dependencyTreeSha256
    )
      throw unavailable();
    if (
      process.version !== config.runtime.node ||
      process.platform !== config.runtime.platform ||
      process.arch !== config.runtime.arch ||
      privateStagingDigest(await readPrivateStagingFile(process.execPath, 200 * 1024 * 1024)) !==
        config.runtime.nodeSha256
    )
      throw unavailable();
    const path = (value: string) => {
      if (!file.safeParse(value).success) throw unavailable();
      const result = resolve(root, value);
      if (relative(root, result).startsWith('..')) throw unavailable();
      return result;
    };
    const readPublic = async (value: string, maximum: number) => {
      const target = path(value);
      if ((await realpath(target)) !== target) throw unavailable();
      return readPrivateStagingFile(target, maximum);
    };
    const manifestBytes = await readPublic(config.manifest.path, 1024 * 1024);
    if (privateStagingDigest(manifestBytes) !== config.manifest.sha256) throw unavailable();
    const manifest = z
      .array(z.strictObject({ path: file, sha256: sha }))
      .min(1)
      .max(4096)
      .parse(JSON.parse(manifestBytes.toString('utf8')));
    const contents = new Map<string, Buffer>();
    for (const entry of manifest) {
      if (contents.has(entry.path)) throw unavailable();
      const value = await readPublic(entry.path, 8 * 1024 * 1024);
      if (privateStagingDigest(value) !== entry.sha256) throw unavailable();
      contents.set(entry.path, value);
    }
    for (const required of [
      'package.json',
      'package-lock.json',
      'scripts/start-private-staging.ts',
      config.browser,
      config.jwks,
      config.schema,
      config.deployment.path,
    ])
      if (!contents.has(required)) throw unavailable();
    async function closure(directory: string) {
      for (const entry of await readdir(path(directory), { withFileTypes: true })) {
        const target = directory + '/' + entry.name;
        if (entry.isDirectory()) await closure(target);
        else if (!entry.isFile() || !contents.has(target)) throw unavailable();
      }
    }
    await closure('src');
    if (privateStagingDigest(contents.get('package-lock.json')!) !== config.runtime.lockSha256)
      throw unavailable();
    const schema = schemaManifest.parse(JSON.parse(contents.get(config.schema)!.toString('utf8')));
    if (schema.checks.some((check, index) => check.id !== schemaIds[index])) throw unavailable();
    const deployment = contents.get(config.deployment.path)!;
    validatePrivateStagingDeployment(config, deployment, independentDeploymentSha256);
    return {
      config,
      javascript: new TextDecoder('utf-8', { fatal: true }).decode(contents.get(config.browser)!),
      jwks: JSON.parse(contents.get(config.jwks)!.toString('utf8')),
      schema,
      deployment: Buffer.from(deployment),
      deploymentSha256: independentDeploymentSha256,
    };
  } catch {
    throw unavailable();
  }
}

export async function verifyPrivateStagingDatabase(
  connection: PostgresConnection,
  config: PrivateStagingOperatorConfig,
  schema: SchemaManifest,
) {
  await connection.transaction(async (tx) => {
    await tx.query('SET TRANSACTION READ ONLY', []);
    await verifyPrivateStagingAuditDurability(tx);
    const identity = await tx.query(
      `SELECT current_database() AS database,current_user AS role,session_user AS session_role,inet_server_addr()::text AS address,inet_server_port() AS port,(SELECT oid::int FROM pg_catalog.pg_database WHERE datname=current_database()) AS database_oid,current_setting('server_version_num')::int AS server_version,(SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_catalog.pg_roles WHERE rolname=current_user`,
      [],
    );
    const expected = {
      database: config.database.name,
      role: config.database.role,
      session_role: config.database.role,
      address: config.database.host,
      port: config.database.port,
      database_oid: config.database.oid,
      server_version: config.database.serverVersion,
      tls: true,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
    };
    if (identity.rows.length !== 1 || JSON.stringify(identity.rows[0]) !== JSON.stringify(expected))
      throw unavailable();
    for (const check of schema.checks) {
      const rows = (await tx.query(privateStagingSchemaQueries[check.id], [])).rows;
      if (!rows.length || privateStagingDigest(JSON.stringify(rows)) !== check.sha256)
        throw unavailable();
    }
    for (const table of tables) {
      const audit = table.startsWith('sso_');
      const result = await tx.query(
        `SELECT has_table_privilege(current_user,$1,'SELECT') AND ${audit ? "has_table_privilege(current_user,$1,'INSERT') AND NOT has_table_privilege(current_user,$1,'UPDATE,DELETE,TRUNCATE,TRIGGER') AND has_sequence_privilege(current_user,pg_get_serial_sequence($1,'event_id'),'USAGE') AND NOT has_sequence_privilege(current_user,pg_get_serial_sequence($1,'event_id'),'UPDATE')" : "NOT has_table_privilege(current_user,$1,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')"} AS allowed`,
        [`public.${table}`],
      );
      if (result.rows.length !== 1 || (result.rows[0] as { allowed?: unknown })?.allowed !== true)
        throw unavailable();
    }
    const scope = await tx.query(
      `SELECT NOT has_schema_privilege(current_user,'public','CREATE') AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP')
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user))
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='public' AND c.relname IN (${literals})) AND has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES'))
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (${literals}) AND NOT t.tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_class c ON c.oid=r.ev_class JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (${literals})) AS allowed`,
      [],
    );
    if (scope.rows.length !== 1 || (scope.rows[0] as { allowed?: unknown })?.allowed !== true)
      throw unavailable();
  });
}

export interface PrivateStagingLauncherPorts {
  readonly openConnection: () => Promise<PostgresConnection>;
  readonly readClientSecret: () => Promise<string>;
  readonly tokenRequest: PrivateStagingBffPorts['tokenRequest'];
  /** Synthetic listener injection only; CLI always binds the fixed configured private address. */
  readonly listen?: (server: Server, host: string, port: number) => Promise<void>;
  readonly signal?: AbortSignal;
}
export async function startPrivateStagingLauncher(
  prepared: PreparedPrivateStagingLauncher,
  ports: PrivateStagingLauncherPorts,
) {
  let connection: PostgresConnection | undefined;
  let owned: ReturnType<typeof createPostgresPrivateStagingBrowserServer> | undefined;
  let secretValue = '';
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      secretValue = '';
      owned?.dispose();
      if (owned?.server.listening) {
        const server = owned.server;
        await new Promise<void>((resolveClose) => {
          server.close(() => resolveClose());
          server.closeAllConnections();
        });
      }
      await connection?.close();
    })());
  try {
    prepared = {
      ...prepared,
      config: parsePrivateStagingOperatorConfig(prepared.config),
      jwks: structuredClone(prepared.jwks),
      schema: schemaManifest.parse(prepared.schema),
      deployment: Uint8Array.from(prepared.deployment),
    };
    if (prepared.schema.checks.some((check, index) => check.id !== schemaIds[index]))
      throw unavailable();
    validatePrivateStagingDeployment(
      prepared.config,
      prepared.deployment,
      prepared.deploymentSha256,
    );
    createPrivateStagingTokenValidator({ ...prepared.config, jwks: prepared.jwks, now: Date.now });
    if (ports.signal?.aborted) throw unavailable();
    connection = await ports.openConnection();
    if (ports.signal?.aborted) throw unavailable();
    await verifyPrivateStagingDatabase(connection, prepared.config, prepared.schema);
    if (ports.signal?.aborted) throw unavailable();
    secretValue = await ports.readClientSecret();
    if (ports.signal?.aborted) throw unavailable();
    if (!secretValue || secretValue.length > 4096 || /[\s\p{Cc}]/u.test(secretValue))
      throw unavailable();
    const { config } = prepared;
    owned = createPostgresPrivateStagingBrowserServer({
      ...config,
      client: createPrivateStagingDurableClient(connection),
      jwks: prepared.jwks,
      javascript: prepared.javascript,
      now: Date.now,
      monotonic: () => performance.now(),
      newRequestId: randomUUID,
      authorizationEndpoint: config.issuer + '/protocol/openid-connect/auth',
      tokenEndpoint: config.issuer + '/protocol/openid-connect/token',
      clientSecret: () => secretValue,
      tokenRequest: ports.tokenRequest,
    });
    const listen =
      ports.listen ??
      ((server, host, port) =>
        new Promise<void>((yes, no) => {
          const onError = () => {
            server.removeListener('listening', onListening);
            no(unavailable());
          };
          const onListening = () => {
            server.removeListener('error', onError);
            yes();
          };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, host);
        }));
    await listen(owned.server, config.host, config.port);
    if (ports.signal?.aborted) throw unavailable();
    return Object.freeze({ address: owned.server.address(), close });
  } catch {
    await close().catch(() => undefined);
    throw unavailable();
  }
}
