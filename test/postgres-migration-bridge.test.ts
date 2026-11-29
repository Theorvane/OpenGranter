import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { loadPostgresMigrationSources } from '../src/storage/postgres-migration-sources.ts';
import {
  applyPostgresMigrations,
  type MigrationConnection,
  type MigrationSource,
} from '../src/storage/postgres-migrations.ts';

const originalConfiguration = await readFile(
  new URL('./fixtures/migration-history/015_owned_configuration.sql', import.meta.url),
  'utf8',
);
const originalReservations = await readFile(
  new URL('./fixtures/migration-history/015_durable_reservations.sql', import.meta.url),
  'utf8',
);
const checksum = (sql: string) => createHash('sha256').update(sql).digest('hex');
const connection = (db: PGlite): MigrationConnection => ({
  transaction: (callback) =>
    db.transaction((tx) =>
      callback({ exec: (sql) => tx.exec(sql), query: (sql, params) => tx.query(sql, [...params]) }),
    ),
});
const history = (db: PGlite) => db.query('SELECT * FROM schema_migrations ORDER BY version');
const baseTables = ['iam_principals', 'usage_records', 'gateway_audit_events'];
const configurationTables = [
  'owned_configuration_revisions',
  'owned_configuration_publication',
  'owned_configuration_audit',
];
const reservationTables = [
  'reservation_principals',
  'routing_reservations',
  'routing_reservation_attempts',
];

async function seedBase(db: PGlite) {
  await db.exec(`
    INSERT INTO iam_principals VALUES ('retained-human', 'human', true);
    INSERT INTO usage_records(attempt_id,request_id,principal_id,occurred_at_ms,record)
      VALUES ('retained/managed/1','retained','retained-human',10,'{"attemptId":"retained/managed/1"}');
    INSERT INTO gateway_audit_events(occurred_at_ms,kind,request_id,details)
      VALUES (10,'retained','retained','{}');
  `);
}

async function seedConfiguration(db: PGlite) {
  await db.exec(`
    INSERT INTO owned_configuration_revisions(schema_version,configuration,registry_version,created_at_ms,principal_id,policy_versions)
      VALUES (1,'{"retained":true}','registry-v1',10,'retained-human','[]');
    UPDATE owned_configuration_publication SET revision_id=1,generation=9;
    INSERT INTO owned_configuration_audit(occurred_at_ms,request_id,operation,outcome,principal_id,policy_versions)
      VALUES (10,'retained','publish','allowed','retained-human','[]');
  `);
}

async function seedReservations(db: PGlite) {
  await db.exec(`
    INSERT INTO reservation_principals VALUES ('retained-human','policy-v1','USD',1000,10,100,999999,false);
    INSERT INTO routing_reservations VALUES ('retained','retained-human',0,'USD',1000,100,'opaque-fence','{}','policy-v1','{}');
    INSERT INTO routing_reservation_attempts(request_id,candidate_id,liability,attempt_id,started_at_ms)
      VALUES ('retained','candidate-a',7.25,'retained/managed/1',10);
  `);
}

async function snapshot(db: PGlite, tables: readonly string[]) {
  const rows: Record<string, unknown[]> = {};
  for (const table of tables) rows[table] = (await db.query(`SELECT * FROM ${table}`)).rows;
  return rows;
}

test('published015 fixture bytes remain immutable', () => {
  assert.equal(
    checksum(originalConfiguration),
    '0fc59dcc29ef42edfdb8965931c881084f32e4ac26a703d8545015d84c1eabed',
  );
  assert.equal(
    checksum(originalReservations),
    '7426bc4403dde6b164e0adde7611ac1982b05aac509e07d2c431e9d59670531c',
  );
});

for (const lineage of ['fresh', '014', 'configuration015', 'reservations015'] as const) {
  test(`complete migration bundle preserves ${lineage} history/data across bridge and disk reopen`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'owned-migration-bridge-'));
    let db = new PGlite(directory);
    try {
      const sources = await loadPostgresMigrationSources();
      const prior: MigrationSource[] = sources
        .slice(0, 14)
        .map(({ version, sql }) => ({ version, sql }));
      if (lineage === 'configuration015')
        prior.push({ version: '015', sql: originalConfiguration });
      if (lineage === 'reservations015') prior.push({ version: '015', sql: originalReservations });
      const retainedTables = [...baseTables];
      if (lineage !== 'fresh') {
        await applyPostgresMigrations(connection(db), prior, () => 100);
        await seedBase(db);
        if (lineage === 'configuration015') {
          await seedConfiguration(db);
          retainedTables.push(...configurationTables);
        }
        if (lineage === 'reservations015') {
          await seedReservations(db);
          retainedTables.push(...reservationTables);
        }
      }
      const beforeHistory = lineage === 'fresh' ? [] : (await history(db)).rows;
      const beforeData = lineage === 'fresh' ? {} : await snapshot(db, retainedTables);
      const applied = await applyPostgresMigrations(connection(db), sources, () => 200);
      assert.equal(applied.at(-1), '016');
      const afterHistory = (await history(db)).rows;
      assert.deepEqual(afterHistory.slice(0, beforeHistory.length), beforeHistory);
      assert.equal(afterHistory.length, 16);
      if (lineage !== 'fresh') assert.deepEqual(await snapshot(db, retainedTables), beforeData);
      for (const table of [...configurationTables, ...reservationTables])
        await db.query(`SELECT * FROM ${table}`);
      const afterData = await snapshot(db, [
        ...baseTables,
        ...configurationTables,
        ...reservationTables,
      ]);
      await db.close();
      db = new PGlite(directory);
      assert.deepEqual(await applyPostgresMigrations(connection(db), sources, () => 300), []);
      assert.deepEqual((await history(db)).rows, afterHistory);
      assert.deepEqual(
        await snapshot(db, [...baseTables, ...configurationTables, ...reservationTables]),
        afterData,
      );
      await assert.rejects(
        applyPostgresMigrations(connection(db), sources.slice(0, 15), () => 400),
        { name: 'MigrationHistoryMismatch' },
      );
    } finally {
      await db.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
}
