import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createBuiltinManagementStore } from '../src/identity/postgres-builtin-management.ts';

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
