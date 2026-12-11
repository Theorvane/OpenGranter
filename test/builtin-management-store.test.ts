import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  bootstrapFirstOwner,
  createBuiltinManagementStore,
} from '../src/identity/postgres-builtin-management.ts';
import type { MigrationTransaction } from '../src/storage/postgres-migrations.ts';

test('management credential/audit migration overrides inherited PUBLIC table and sequence grants', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      await readFile(new URL('../migrations/004_iam_snapshots.sql', import.meta.url), 'utf8'),
    );
    await db.exec(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO PUBLIC;',
    );
    await db.exec(
      await readFile(new URL('../migrations/018_builtin_management.sql', import.meta.url), 'utf8'),
    );
    const grants = await db.query(
      "SELECT relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname LIKE 'management_%' AND EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee=0)",
    );
    assert.deepEqual(grants.rows, []);
  } finally {
    await db.close();
  }
});

test('operator enrollment is active-human only and atomic with durable audit', async () => {
  const db = new PGlite();
  const client = { query: (sql: string, params: readonly unknown[]) => db.query(sql, [...params]) };
  try {
    for (const name of ['004_iam_snapshots.sql', '018_builtin_management.sql'])
      await db.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
    await db.exec(
      "INSERT INTO iam_principals VALUES ('synthetic-human','human',true),('synthetic-service','service',true),('synthetic-disabled','human',false)",
    );
    const store = createBuiltinManagementStore(client);
    const record = `scrypt-v1$32768$8$3$${'ab'.repeat(32)}$${'cd'.repeat(64)}`;
    await store.enroll('synthetic.user', 'synthetic-human', record, 'test-enroll');
    assert.equal((await store.credential('synthetic.user'))?.principalId, 'synthetic-human');
    for (const id of ['synthetic-service', 'synthetic-disabled', 'missing'])
      await assert.rejects(store.enroll(`account.${id}`, id, record, 'test-denial'));
    await assert.rejects(store.enroll('synthetic.user', 'synthetic-human', record, 'duplicate'));
    assert.equal((await db.query('SELECT * FROM management_auth_audit')).rows.length, 5);
    await db.exec('DROP TABLE management_auth_audit');
    await assert.rejects(store.enroll('audit.failure', 'synthetic-human', record, 'audit-failure'));
    assert.equal(await store.credential('audit.failure'), undefined);
    await assert.rejects(store.audit('login', 'denied', null, 'required-audit'));
  } finally {
    await db.close();
  }
});

test('bootstrapFirstOwner atomically enrolls 0-account first owner with durable audit and rejects races or durability loss', async () => {
  const db = new PGlite();
  const client = { query: (sql: string, params: readonly unknown[]) => db.query(sql, [...params]) };
  const writer = {
    transaction: <T>(callback: (tx: MigrationTransaction) => Promise<T>) =>
      db.transaction((tx) =>
        callback({
          query: (sql: string, params: readonly unknown[] = []) => tx.query(sql, [...params]),
          exec: (sql: string) => tx.query(sql),
        }),
      ),
  };
  const record = `scrypt-v1$32768$8$3$${'ab'.repeat(32)}$${'cd'.repeat(64)}`;
  try {
    for (const name of ['004_iam_snapshots.sql', '018_builtin_management.sql'])
      await db.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
    const store = createBuiltinManagementStore(client);
    assert.equal(await store.hasCredentials(), false);

    // Fails closed when synchronous_commit is off and commits zero rows
    await db.exec('SET synchronous_commit=off');
    await assert.rejects(bootstrapFirstOwner(writer, 'owner.first', record, 'req-async'));
    assert.equal(await store.hasCredentials(), false);
    assert.equal((await db.query('SELECT * FROM iam_principals')).rows.length, 0);
    await db.exec('SET synchronous_commit=on');

    // Conflicting pre-existing principal rolls back cleanly without inserting credential
    await db.exec("INSERT INTO iam_principals VALUES ('human:conflict.user','human',true)");
    const conflict = await bootstrapFirstOwner(writer, 'conflict.user', record, 'req-conflict');
    assert.deepEqual(conflict, { status: 'principal_conflict' });
    assert.equal(await store.hasCredentials(), false);

    // Concurrent race: only one succeeds, the other sees already_initialized
    const [first, second] = await Promise.all([
      bootstrapFirstOwner(writer, 'owner.one', record, 'req-race-1'),
      bootstrapFirstOwner(writer, 'owner.two', record, 'req-race-2'),
    ]);
    const enrolled = [first, second].filter((r) => r.status === 'enrolled');
    const already = [first, second].filter((r) => r.status === 'already_initialized');
    assert.equal(enrolled.length, 1);
    assert.equal(already.length, 1);
    assert.equal(await store.hasCredentials(), true);

    const winner = enrolled[0];
    assert.ok(winner && winner.status === 'enrolled');
    const account = winner.principalId.replace(/^human:/u, '');
    assert.equal((await store.credential(account))?.principalId, winner.principalId);
    const auditRows = await db.query<{ operation: string; outcome: string; principal_id: string }>(
      "SELECT operation, outcome, principal_id FROM management_auth_audit WHERE operation='enroll' AND outcome='allowed'",
    );
    assert.equal(auditRows.rows.length, 1);
    assert.equal(auditRows.rows[0]?.principal_id, winner.principalId);

    // Subsequent call after initialization returns already_initialized with zero extra rows
    const third = await bootstrapFirstOwner(writer, 'owner.three', record, 'req-after');
    assert.deepEqual(third, { status: 'already_initialized' });
    assert.equal((await db.query('SELECT * FROM management_credentials')).rows.length, 1);
  } finally {
    await db.close();
  }
});
