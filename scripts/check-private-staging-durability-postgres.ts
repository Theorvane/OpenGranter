/** Opt-in disposable PG17 regression. No staging DB, published port or credential. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createPostgresCurrentPrincipalAuditStore } from '../src/audit/postgres-current-principal.ts';
import { createPostgresSsoCatalogAuditStore } from '../src/audit/postgres-sso-catalog.ts';
import {
  createPrivateStagingDurableClient,
  verifyPrivateStagingAuditDurability,
} from '../src/gateway/private-staging-audit-durability.ts';
import { privateStagingSchemaQueries } from '../src/gateway/private-staging-launcher.ts';
import { createPostgresConnection } from '../src/storage/postgres-connection.ts';

const execute = promisify(execFile);
async function docker(...args: string[]) {
  return (await execute('docker', args, { timeout: 40000, maxBuffer: 1024 * 1024 })).stdout.trim();
}
async function inside() {
  const open = (user = 'fixture_admin', options = '') =>
    createPostgresConnection({
      host: '/socket',
      database: 'fixture_db',
      user,
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
      query_timeout: 5000,
      options,
    });
  const db = open();
  let bad: ReturnType<typeof open> | undefined;
  let audited: ReturnType<typeof open> | undefined;
  const stages: string[] = [];
  try {
    await db.query(await readFile('contracts/sql/current-principal-audit.sql', 'utf8'), []);
    await db.query(await readFile('migrations/012_sso_catalog_audit.sql', 'utf8'), []);
    await db.query(
      `CREATE ROLE fixture_auditor LOGIN;
      GRANT USAGE ON SCHEMA public TO fixture_auditor;
      GRANT SELECT,INSERT ON sso_current_principal_audit_events,sso_catalog_audit_events TO fixture_auditor;
      GRANT USAGE ON SEQUENCE sso_current_principal_audit_events_event_id_seq,sso_catalog_audit_events_event_id_seq TO fixture_auditor;`,
      [],
    );
    audited = open('fixture_auditor');
    const version = (
      await db.query("SELECT current_setting('server_version_num')::int AS version", [])
    ).rows[0] as { version: number };
    assert.ok(version.version >= 170000 && version.version < 180000);
    await verifyPrivateStagingAuditDurability(audited);
    stages.push('logged-minimal-role-baseline');
    const descriptors = async () => {
      const rows = [];
      for (const sql of Object.values(privateStagingSchemaQueries))
        rows.push((await db.query(sql, [])).rows);
      return rows;
    };
    const approved = await descriptors();
    const client = createPrivateStagingDurableClient(audited);
    const principal = createPostgresCurrentPrincipalAuditStore(client, () => 100);
    const catalog = createPostgresSsoCatalogAuditStore(client, () => 100);
    for (const table of ['sso_current_principal_audit_events', 'sso_catalog_audit_events']) {
      await db.query(`ALTER TABLE ${table} SET UNLOGGED`, []);
      assert.deepEqual(await descriptors(), approved);
      await assert.rejects(verifyPrivateStagingAuditDurability(db));
      await assert.rejects(
        principal.append({
          requestId: 'synthetic-unlogged',
          outcome: 'ready',
          principalId: 'synthetic-human',
        }),
      );
      await db.query(`ALTER TABLE ${table} SET LOGGED`, []);
      await verifyPrivateStagingAuditDurability(db);
      stages.push('unlogged-denied:' + table);
    }
    await db.query(
      'ALTER SEQUENCE sso_current_principal_audit_events_event_id_seq SET UNLOGGED',
      [],
    );
    await assert.rejects(verifyPrivateStagingAuditDurability(db));
    await db.query('ALTER SEQUENCE sso_current_principal_audit_events_event_id_seq SET LOGGED', []);
    stages.push('unlogged-sequence-denied');
    await db.query(
      'CREATE TABLE synthetic_inherited_audit () INHERITS (sso_current_principal_audit_events)',
      [],
    );
    await assert.rejects(verifyPrivateStagingAuditDurability(db));
    await db.query('DROP TABLE synthetic_inherited_audit', []);
    stages.push('inheritance-denied');
    await db.query('ALTER ROLE fixture_auditor SET synchronous_commit=off', []);
    bad = open('fixture_auditor');
    await assert.rejects(verifyPrivateStagingAuditDurability(bad));
    await assert.rejects(
      createPostgresCurrentPrincipalAuditStore(
        createPrivateStagingDurableClient(bad),
        () => 100,
      ).append({
        requestId: 'synthetic-new-pool',
        outcome: 'ready',
        principalId: 'synthetic-human',
      }),
    );
    await bad.close();
    bad = undefined;
    await db.query('ALTER ROLE fixture_auditor RESET synchronous_commit', []);
    stages.push('later-pool-off-denied');
    for (const setting of ['fsync', 'full_page_writes']) {
      await db.query(`ALTER SYSTEM SET ${setting}=off`, []);
      await db.query('SELECT pg_reload_conf()', []);
      let changed = false;
      for (let attempt = 0; attempt < 50; attempt++) {
        if (
          (
            (await db.query(`SELECT current_setting('${setting}') AS value`, [])).rows[0] as {
              value: string;
            }
          ).value === 'off'
        ) {
          changed = true;
          break;
        }
        await delay(50);
      }
      assert.ok(changed);
      await assert.rejects(verifyPrivateStagingAuditDurability(db));
      await assert.rejects(
        principal.append({
          requestId: 'synthetic-setting',
          outcome: 'ready',
          principalId: 'synthetic-human',
        }),
      );
      await db.query(`ALTER SYSTEM RESET ${setting}`, []);
      await db.query('SELECT pg_reload_conf()', []);
      for (let attempt = 0; attempt < 50; attempt++) {
        if (
          (
            (await db.query(`SELECT current_setting('${setting}') AS value`, [])).rows[0] as {
              value: string;
            }
          ).value === 'on'
        )
          break;
        await delay(50);
      }
      await verifyPrivateStagingAuditDurability(db);
      stages.push(setting + '-off-denied');
    }
    assert.equal(
      (
        (
          await db.query(
            'SELECT count(*)::int AS count FROM sso_current_principal_audit_events',
            [],
          )
        ).rows[0] as { count: number }
      ).count,
      0,
    );
    await principal.append({
      requestId: 'synthetic-good',
      outcome: 'ready',
      principalId: 'synthetic-human',
    });
    await catalog.append({
      requestId: 'synthetic-catalog',
      operation: 'list',
      outcome: 'ready',
      count: 0,
      principalId: 'synthetic-human',
      policyVersions: [],
    });
    assert.equal(
      (
        (
          await db.query(
            'SELECT count(*)::int AS count FROM sso_current_principal_audit_events',
            [],
          )
        ).rows[0] as { count: number }
      ).count,
      1,
    );
    assert.equal(
      (
        (await db.query('SELECT count(*)::int AS count FROM sso_catalog_audit_events', []))
          .rows[0] as { count: number }
      ).count,
      1,
    );
    stages.push('both-writers-committed');
    console.log(
      JSON.stringify({
        result: 'PASS disposable native PostgreSQL audit durability',
        serverVersion: version.version,
        stages,
        limits:
          'own network-none Unix-socket fixture; no physical crash, replica/hardware durability or real staging acceptance',
      }),
    );
  } finally {
    await bad?.close();
    await audited?.close();
    await db.close();
  }
}
async function controller() {
  const prefix = 'og-durability-' + randomUUID();
  const pg = prefix + '-pg',
    node = prefix + '-node',
    volume = prefix + '-socket';
  const pgImage = 'sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9';
  const nodeImage = 'sha256:7aa0992294113f8199a5267332475544ce34e374b093169bef2ae8284d04b6d1';
  await docker('image', 'inspect', pgImage);
  await docker('image', 'inspect', nodeImage);
  try {
    await docker('volume', 'create', volume);
    await docker(
      'run',
      '--rm',
      '--pull=never',
      '--platform',
      'linux/amd64',
      '--network',
      'none',
      '--cap-drop',
      'ALL',
      '--mount',
      `type=volume,src=${volume},dst=/socket`,
      '--entrypoint',
      'chmod',
      pgImage,
      '1777',
      '/socket',
    );
    await docker(
      'run',
      '-d',
      '--pull=never',
      '--name',
      pg,
      '--platform',
      'linux/amd64',
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--user',
      '999:999',
      '--memory',
      '512m',
      '--memory-swap',
      '512m',
      '--pids-limit',
      '128',
      '--tmpfs',
      '/var/lib/postgresql/data:rw,nosuid,size=256m,uid=999,gid=999,mode=0700',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=16m',
      '--mount',
      `type=volume,src=${volume},dst=/var/run/postgresql`,
      '-e',
      'POSTGRES_HOST_AUTH_METHOD=trust',
      '-e',
      'POSTGRES_USER=fixture_admin',
      '-e',
      'POSTGRES_DB=fixture_db',
      pgImage,
      'postgres',
      '-c',
      'listen_addresses=',
      '-c',
      'unix_socket_directories=/var/run/postgresql',
      '-c',
      'unix_socket_permissions=0777',
      '-c',
      'log_statement=none',
    );
    let ready = false;
    for (let attempt = 0; attempt < 300; attempt++) {
      try {
        if ((await docker('exec', pg, 'cat', '/proc/1/comm')) !== 'postgres')
          throw Error('initializing');
        await docker(
          'exec',
          pg,
          'pg_isready',
          '-h',
          '/var/run/postgresql',
          '-U',
          'fixture_admin',
          '-d',
          'fixture_db',
        );
        ready = true;
        break;
      } catch {
        await delay(100);
      }
    }
    if (!ready) {
      console.error(await docker('logs', pg));
      throw Error('Disposable PostgreSQL unavailable');
    }
    const root = resolve(import.meta.dirname, '..');
    const mounts = [
      'src',
      'migrations',
      'contracts/sql',
      'scripts/check-private-staging-durability-postgres.ts',
    ].flatMap((path) => [
      '--mount',
      `type=bind,src=${resolve(root, path)},dst=/app/${path},readonly`,
    ]);
    console.log(
      await docker(
        'run',
        '--rm',
        '--pull=never',
        '--name',
        node,
        '--platform',
        'linux/amd64',
        '--network',
        'none',
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--memory',
        '512m',
        '--memory-swap',
        '512m',
        '--pids-limit',
        '64',
        '--mount',
        `type=volume,src=${volume},dst=/socket`,
        ...mounts,
        '--entrypoint',
        'node',
        nodeImage,
        '--experimental-strip-types',
        'scripts/check-private-staging-durability-postgres.ts',
        '--inside',
      ),
    );
  } finally {
    await docker('rm', '-f', node).catch(() => undefined);
    await docker('rm', '-f', pg).catch(() => undefined);
    await docker('volume', 'rm', volume).catch(() => undefined);
  }
}
if (process.argv[2] === '--inside') await inside();
else if (process.argv.length === 2) await controller();
else throw Error('Explicit durability fixture arguments invalid');
