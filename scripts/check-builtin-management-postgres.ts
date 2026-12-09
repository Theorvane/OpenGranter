/** Explicit disposable native PostgreSQL role contract test; no existing socket/service is used. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { startBuiltinManagementRuntime } from '../src/gateway/builtin-management-runtime.ts';
import { hashManagementPassword } from '../src/identity/builtin-management-password.ts';
import { createBuiltinManagementStore } from '../src/identity/postgres-builtin-management.ts';
import { createPostgresConnection } from '../src/storage/postgres-connection.ts';

const directory = await mkdtemp('/tmp/og-builtin-native-pg-');
const data = join(directory, 'data'),
  socket = join(directory, 'socket');
assert.match(directory, /^\/tmp\/og-builtin-native-pg-[A-Za-z0-9]+$/u);
const config = {
  host: socket,
  port: 55439,
  database: 'postgres',
  password: 'synthetic-unused',
  ssl: false,
  options: '-c search_path=public -c synchronous_commit=on',
  connectionTimeoutMillis: 5000,
};
const admin = new pg.Client({ ...config, user: 'synthetic_admin' });
const restricted = new pg.Client({ ...config, user: 'synthetic_runtime' });
let started = false,
  adminConnected = false,
  roleConnected = false;
let phase = 'cluster initialization';
try {
  await mkdir(socket, { mode: 0o700 });
  const initialized = spawnSync(
    'initdb',
    ['-D', data, '--auth=trust', '--username=synthetic_admin', '--no-locale', '--encoding=UTF8'],
    { encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(initialized.status, 0, 'Disposable initdb must succeed');
  const launched = spawnSync(
    'pg_ctl',
    [
      '-D',
      data,
      '-l',
      join(directory, 'postgres.log'),
      '-o',
      `-k ${socket} -p 55439 -h '' -c unix_socket_permissions=0700 -c fsync=on -c synchronous_commit=on`,
      '-w',
      '-t',
      '15',
      'start',
    ],
    { encoding: 'utf8', timeout: 20000 },
  );
  assert.equal(launched.status, 0, 'Disposable native PostgreSQL must start');
  started = true;
  await admin.connect();
  adminConnected = true;
  for (const file of ['004_iam_snapshots.sql', '018_builtin_management.sql'])
    await admin.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  await admin.query("INSERT INTO iam_principals VALUES ('synthetic-role-human','human',true)");
  const administrator = {
    query: (sql: string, params: readonly unknown[]) => admin.query(sql, [...params]),
  };
  await createBuiltinManagementStore(administrator).enroll(
    'synthetic.role',
    'synthetic-role-human',
    await hashManagementPassword('synthetic native PostgreSQL password'),
    'native-setup',
  );
  await admin.query(`CREATE ROLE synthetic_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO synthetic_runtime;
    GRANT SELECT ON management_credentials,iam_principals,iam_roles,iam_policies,iam_principal_policies,iam_principal_roles,iam_role_policies TO synthetic_runtime;
    GRANT INSERT(request_id,operation,outcome,principal_id,policy_versions), SELECT(event_id) ON management_auth_audit TO synthetic_runtime;
    GRANT USAGE ON SEQUENCE management_auth_audit_event_id_seq TO synthetic_runtime;`);
  await restricted.connect();
  roleConnected = true;
  const identity = await restricted.query<{
    current_user: string;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
  }>(
    'SELECT current_user,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user',
  );
  assert.equal(identity.rows[0]?.current_user, 'synthetic_runtime');
  for (const key of [
    'rolsuper',
    'rolcreatedb',
    'rolcreaterole',
    'rolreplication',
    'rolbypassrls',
  ] as const)
    assert.equal(identity.rows[0]?.[key], false);
  const reader = {
    query: (sql: string, params: readonly unknown[]) => restricted.query(sql, [...params]),
  };
  const store = createBuiltinManagementStore(reader);
  assert.equal((await store.credential('synthetic.role'))?.principalId, 'synthetic-role-human');
  phase = 'committed audit append';
  await store.audit('session', 'allowed', 'synthetic-role-human', 'native-restricted-append');
  assert.equal(
    (
      await admin.query(
        "SELECT count(*)::int AS count FROM management_auth_audit WHERE request_id='native-restricted-append'",
      )
    ).rows[0]?.count,
    1,
  );
  phase = 'restricted startup';
  const runtime = await startBuiltinManagementRuntime({
    origin: 'https://management.synthetic.test',
    host: '127.0.0.1',
    port: 0,
    now: Date.now,
    openConnection: () => createPostgresConnection({ ...config, user: 'synthetic_runtime' }),
  });
  await runtime.close();
  phase = 'mutation and audit read denials';
  const denied = [
    'INSERT INTO management_credentials(account_name,principal_id,password_record,revision) SELECT account_name,principal_id,password_record,revision FROM management_credentials WHERE false',
    'UPDATE management_credentials SET enabled=false',
    'DELETE FROM management_credentials',
    'TRUNCATE management_credentials',
    "UPDATE management_auth_audit SET outcome='denied'",
    'DELETE FROM management_auth_audit',
    'TRUNCATE management_auth_audit',
    'SELECT request_id FROM management_auth_audit',
    'SELECT * FROM management_auth_audit',
  ];
  for (const sql of denied)
    await assert.rejects(
      restricted.query(sql),
      (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === '42501',
    );
  assert.ok(
    (await restricted.query('SELECT event_id FROM management_auth_audit')).rows.length >= 2,
  );
  await admin.query('REVOKE SELECT(event_id) ON management_auth_audit FROM synthetic_runtime');
  await assert.rejects(
    store.audit('session', 'allowed', 'synthetic-role-human', 'native-missing-event-read'),
  );
  assert.equal(
    (
      await admin.query(
        "SELECT count(*)::int AS count FROM management_auth_audit WHERE request_id='native-missing-event-read'",
      )
    ).rows[0]?.count,
    0,
  );
  console.log(
    JSON.stringify({
      result: 'PASS',
      server: (await admin.query('SHOW server_version')).rows[0],
      role: 'synthetic_runtime',
      startup: true,
      committedAudit: true,
      deniedMutations: 7,
      deniedAuditReads: 2,
      missingEventReadFailsClosed: true,
      scope:
        'fresh disposable native PostgreSQL Unix socket only; no TCP or real accounts/services',
    }),
  );
} catch (error) {
  console.log(JSON.stringify({ result: 'FAIL', phase }));
  throw error;
} finally {
  if (roleConnected) await restricted.end();
  if (adminConnected) await admin.end();
  if (started) {
    const stopped = spawnSync('pg_ctl', ['-D', data, '-w', '-t', '15', '-m', 'fast', 'stop'], {
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(stopped.status, 0, `Disposable cluster cleanup failed; preserve ${directory}`);
  }
  await rm(directory, { recursive: true, force: true });
}
