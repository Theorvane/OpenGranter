import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPostgresProtectedImportStore } from '../src/configuration/postgres-protected-import-store.ts';
import { captureProtectedHandoff } from '../src/configuration/protected-import-manifest.ts';
import { createProtectedImportService } from '../src/configuration/protected-import-service.ts';
import { canonical } from '../src/gateway/owned-runtime-approval.ts';
import { loadPostgresMigrationSources } from '../src/storage/postgres-migration-sources.ts';
import {
  applyPostgresMigrations,
  type MigrationConnection,
} from '../src/storage/postgres-migrations.ts';
import { validateProtectedImportSchema } from '../src/storage/protected-import-schema.ts';
import {
  byteDigest,
  completeSyntheticHandoff,
  encodeHandoff,
  syntheticHandoff,
} from './fixtures/protected-handoff.ts';
import { openMigrationTestDatabase } from './helpers/migration-test-database.ts';

for (const prior of [0, 16]) {
  test(`additive017 from${prior} preserves prior history and provisions only inactive empty tables`, async () => {
    const db = await openMigrationTestDatabase();
    try {
      const sources = (await loadPostgresMigrationSources()).filter(
        (source) => source.version <= '017',
      );
      assert.equal(sources.length, 17);
      if (prior) await applyPostgresMigrations(db, sources.slice(0, prior), () => 1);
      const before = prior
        ? (await db.query('SELECT version,checksum FROM schema_migrations ORDER BY version')).rows
        : [];
      await applyPostgresMigrations(db, sources, () => 2);
      const history = (
        await db.query('SELECT version,checksum FROM schema_migrations ORDER BY version')
      ).rows;
      assert.equal(history.length, 17);
      assert.deepEqual(history.slice(0, before.length), before);
      assert.deepEqual(await applyPostgresMigrations(db, sources, () => 3), []);
      assert.deepEqual((await db.query('SELECT * FROM protected_import_snapshots')).rows, []);
      assert.deepEqual((await db.query('SELECT * FROM protected_import_rows')).rows, []);
      assert.deepEqual(
        (
          await db.query(
            'SELECT revision_id,generation::text AS generation FROM owned_configuration_publication',
          )
        ).rows,
        [{ revision_id: null, generation: '0' }],
      );
      assert.deepEqual(
        (
          await db.query(
            "SELECT c.relname FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind='r' AND c.relname LIKE 'protected_import_%' AND EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0)",
          )
        ).rows,
        [],
      );
    } finally {
      await db.close();
    }
  });
}

test('real transactions serialize apply/replay, retain scoped rollback and deny activation even through SQL', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    const handoff = captureProtectedHandoff(syntheticHandoff());
    const store = createPostgresProtectedImportStore({
      connection: db,
      namespace: 'synthetic-source',
    });
    const service = createProtectedImportService({
      namespace: 'synthetic-source',
      store,
      now: () => 2,
      resolvePrincipal: async () => ({
        id: 'synthetic-operator',
        active: true,
        statements: [
          {
            effect: 'Allow',
            actions: ['routing:*Configuration'],
            resources: ['routing-configuration:organization'],
          },
        ],
      }),
      loadHandoff: async () => handoff,
      verifyCredentialReference: async () => true,
    });
    const input = {
      operation: 'apply',
      requestId: 'synthetic-request',
      confirmation: {
        snapshotId: handoff.manifest.snapshotId,
        generation: handoff.manifest.exportGeneration,
        manifestDigest: handoff.manifestDigest,
      },
    };
    const results = await Promise.all([
      service.execute(input, new AbortController().signal),
      service.execute(input, new AbortController().signal),
    ]);
    assert.deepEqual(results.map((r) => r.outcome).sort(), ['applied', 'existing']);
    assert.deepEqual(
      (await db.query('SELECT count(*)::text AS count FROM protected_import_rows')).rows,
      [{ count: '3' }],
    );
    await assert.rejects(db.exec('UPDATE protected_import_rows SET effective_enabled=true'));
    await assert.rejects(
      db.exec("UPDATE protected_import_rows SET payload=payload-'effectiveEnabled'"),
    );
    assert.deepEqual(
      (
        await db.query(
          'SELECT effective_enabled FROM protected_import_rows GROUP BY effective_enabled',
        )
      ).rows,
      [{ effective_enabled: false }],
    );
    assert.equal(
      (await service.execute({ ...input, operation: 'rollback' }, new AbortController().signal))
        .outcome,
      'rolled-back',
    );
    assert.deepEqual((await db.query('SELECT state FROM protected_import_snapshots')).rows, [
      { state: 'rolled-back' },
    ]);
    assert.deepEqual(
      (await db.query('SELECT count(*)::text AS count FROM protected_import_rows')).rows,
      [{ count: '3' }],
    );
    assert.deepEqual((await db.query('SELECT * FROM owned_configuration_revisions')).rows, []);
    assert.deepEqual((await db.query('SELECT * FROM iam_principals')).rows, []);
    assert.deepEqual(
      (await db.query('SELECT outcome FROM protected_import_audit ORDER BY audit_id')).rows,
      [{ outcome: 'applied' }, { outcome: 'existing' }, { outcome: 'rolled-back' }],
    );
  } finally {
    await db.close();
  }
});

test('failed mandatory audit rolls back the complete inventory apply', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    let rowsBeforeAudit = 0;
    const failingAuditConnection: MigrationConnection = {
      transaction: (callback) =>
        db.transaction((tx) =>
          callback({
            ...tx,
            query: async (sql, params) => {
              if (sql.startsWith('INSERT INTO protected_import_audit')) {
                rowsBeforeAudit = Number(
                  (
                    await tx.query('SELECT count(*)::text AS count FROM protected_import_rows', [])
                  ).rows.map((row) => (row as { count: string }).count)[0],
                );
                throw new Error('synthetic audit driver unavailable');
              }
              return tx.query(sql, params);
            },
          }),
        ),
    };
    const handoff = captureProtectedHandoff(syntheticHandoff());
    const service = createProtectedImportService({
      namespace: 'audit-failure',
      store: createPostgresProtectedImportStore({
        connection: failingAuditConnection,
        namespace: 'audit-failure',
      }),
      now: () => 2,
      resolvePrincipal: async () => ({
        id: 'synthetic-operator',
        active: true,
        statements: [{ effect: 'Allow', actions: ['*'], resources: ['*'] }],
      }),
      loadHandoff: async () => handoff,
      verifyCredentialReference: async () => true,
    });
    const result = await service.execute(
      {
        operation: 'apply',
        requestId: 'synthetic-request',
        confirmation: {
          snapshotId: handoff.manifest.snapshotId,
          generation: 1,
          manifestDigest: handoff.manifestDigest,
        },
      },
      new AbortController().signal,
    );
    assert.equal(result.status, 503);
    assert.equal(rowsBeforeAudit, 3);
    assert.deepEqual((await db.query('SELECT * FROM protected_import_snapshots')).rows, []);
    assert.deepEqual((await db.query('SELECT * FROM protected_import_rows')).rows, []);
    assert.deepEqual((await db.query('SELECT * FROM protected_import_audit')).rows, []);
  } finally {
    await db.close();
  }
});

test('complete invented inventory persists losslessly; new generation collisions require reconciliation', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    const full = completeSyntheticHandoff();
    let handoff = captureProtectedHandoff(full);
    const service = createProtectedImportService({
      namespace: 'complete-synthetic',
      store: createPostgresProtectedImportStore({
        connection: db,
        namespace: 'complete-synthetic',
      }),
      now: () => 2,
      resolvePrincipal: async () => ({
        id: 'synthetic-operator',
        active: true,
        statements: [{ effect: 'Allow', actions: ['*'], resources: ['*'] }],
      }),
      loadHandoff: async () => handoff,
      verifyCredentialReference: async () => true,
    });
    const confirmation = () => ({
      snapshotId: handoff.manifest.snapshotId,
      generation: handoff.manifest.exportGeneration,
      manifestDigest: handoff.manifestDigest,
    });
    assert.equal(
      (
        await service.execute(
          { operation: 'apply', requestId: 'complete', confirmation: confirmation() },
          new AbortController().signal,
        )
      ).outcome,
      'applied',
    );
    const stored = (
      await db.query('SELECT payload FROM protected_import_rows ORDER BY source_kind,source_id')
    ).rows;
    const expected = [...handoff.rows].sort((a, b) =>
      a.sourceKind < b.sourceKind
        ? -1
        : a.sourceKind > b.sourceKind
          ? 1
          : a.sourceId < b.sourceId
            ? -1
            : a.sourceId > b.sourceId
              ? 1
              : 0,
    );
    assert.equal(
      byteDigest(Buffer.from(canonical(stored))),
      byteDigest(Buffer.from(canonical(expected.map((payload) => ({ payload }))))),
    );
    assert.equal(JSON.stringify(stored).includes('nested'), false);
    const original = handoff.rows[0];
    assert.ok(original);
    const envelope = JSON.parse(full.rowsBytes.toString('utf8'));
    envelope.rows[0].disposition = 'synthetic-changed-observation';
    const { sourceRowDigest: _, credentialRef, ...row } = envelope.rows[0];
    envelope.rows[0].sourceRowDigest = byteDigest(
      Buffer.from(canonical({ ...row, secretRef: credentialRef })),
    );
    const values = JSON.parse(full.valuesBytes.toString('utf8'));
    handoff = captureProtectedHandoff(encodeHandoff(envelope, values));
    assert.equal(
      (
        await service.execute(
          {
            operation: 'apply',
            requestId: 'same-generation-collision',
            confirmation: confirmation(),
          },
          new AbortController().signal,
        )
      ).status,
      409,
    );
    envelope.exportGeneration = 2;
    handoff = captureProtectedHandoff(encodeHandoff(envelope, values));
    assert.equal(
      (
        await service.execute(
          { operation: 'apply', requestId: 'unreconciled', confirmation: confirmation() },
          new AbortController().signal,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await service.execute(
          {
            operation: 'apply',
            requestId: 'reconciled',
            confirmation: confirmation(),
            reconciliation: [
              {
                sourceKind: original.sourceKind,
                sourceId: original.sourceId,
                previousDigest: original.sourceRowDigest,
              },
            ],
          },
          new AbortController().signal,
        )
      ).outcome,
      'applied',
    );
    assert.deepEqual(
      (
        await db.query(
          'SELECT generation::text AS generation,state FROM protected_import_snapshots ORDER BY generation',
        )
      ).rows,
      [
        { generation: '1', state: 'applied' },
        { generation: '2', state: 'applied' },
      ],
    );
    assert.deepEqual(
      (await db.query('SELECT count(*)::text AS count FROM protected_import_rows')).rows,
      [{ count: '5602' }],
    );
  } finally {
    await db.close();
  }
});

test('application017 history and inert metadata reopen without replaying DDL or altering published history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'protected-inventory-reopen-'));
  const path = join(root, 'database');
  const sources = await loadPostgresMigrationSources();
  const first = await openMigrationTestDatabase(path);
  let history: readonly unknown[];
  try {
    await applyPostgresMigrations(first, sources, () => 1);
    await first.exec("INSERT INTO protected_import_namespaces VALUES ('synthetic-reopen')");
    history = (await first.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
  } finally {
    await first.close();
  }
  try {
    const reopened = await openMigrationTestDatabase(path);
    try {
      assert.deepEqual(await applyPostgresMigrations(reopened, sources, () => 2), []);
      assert.deepEqual(
        (await reopened.query('SELECT * FROM schema_migrations ORDER BY version')).rows,
        history,
      );
      assert.deepEqual(
        (await reopened.query('SELECT namespace FROM protected_import_namespaces')).rows,
        [{ namespace: 'synthetic-reopen' }],
      );
      assert.deepEqual((await reopened.query('SELECT * FROM protected_import_snapshots')).rows, []);
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const corruption of ['missing-table', 'inactive-check', 'public-read']) {
  test(`already017 runner fails closed on ${corruption} without repairing history`, async () => {
    const db = await openMigrationTestDatabase();
    try {
      const sources = await loadPostgresMigrationSources();
      await applyPostgresMigrations(db, sources, () => 1);
      const before = (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
      if (corruption === 'missing-table') await db.exec('DROP TABLE protected_import_rows');
      if (corruption === 'inactive-check')
        await db.exec(
          'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_effective_enabled_check',
        );
      if (corruption === 'public-read')
        await db.exec('GRANT SELECT ON protected_import_rows TO PUBLIC');
      await assert.rejects(
        applyPostgresMigrations(db, sources, () => 2),
        { name: 'MigrationUnavailable' },
      );
      assert.deepEqual(
        (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows,
        before,
      );
    } finally {
      await db.close();
    }
  });
}

for (const [defect, sql] of [
  ['nullable', 'ALTER TABLE protected_import_rows ALTER COLUMN payload DROP NOT NULL'],
  ['wrong-type', 'ALTER TABLE protected_import_rows ALTER COLUMN source_id TYPE varchar(1024)'],
  ['missing-key', 'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_pkey'],
  [
    'missing-foreign-key',
    'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_import_id_fkey',
  ],
  ['public-sequence', 'GRANT USAGE ON SEQUENCE protected_import_audit_audit_id_seq TO PUBLIC'],
  [
    'identity-mode',
    'ALTER TABLE protected_import_snapshots ALTER COLUMN import_id SET GENERATED BY DEFAULT',
  ],
  [
    'unvalidated-check',
    'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_effective_enabled_check; ALTER TABLE protected_import_rows ADD CHECK (NOT effective_enabled) NOT VALID',
  ],
  [
    'unsupported-equivalent-shape',
    'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_effective_enabled_check; ALTER TABLE protected_import_rows ADD CHECK (effective_enabled = false)',
  ],
] as const) {
  test(`017 schema gate rejects ${defect} on reopen and before store writes`, async () => {
    const db = await openMigrationTestDatabase();
    try {
      const sources = await loadPostgresMigrationSources();
      await applyPostgresMigrations(db, sources, () => 1);
      await db.exec(sql);
      const before = (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
      await assert.rejects(
        applyPostgresMigrations(db, sources, () => 2),
        { name: 'MigrationUnavailable' },
      );
      const store = createPostgresProtectedImportStore({
        connection: db,
        namespace: 'corrupt-schema',
      });
      await assert.rejects(
        store.transaction(async () => true),
        { name: 'ProtectedImportUnavailable' },
      );
      assert.deepEqual(
        (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows,
        before,
      );
      assert.deepEqual((await db.query('SELECT * FROM protected_import_namespaces')).rows, []);
    } finally {
      await db.close();
    }
  });
}

test('017 post-DDL schema failure rolls back new tables before history insertion', async () => {
  const db = await openMigrationTestDatabase();
  try {
    const sources = await loadPostgresMigrationSources();
    await applyPostgresMigrations(db, sources.slice(0, 16), () => 1);
    const prior = (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
    const intercepted: MigrationConnection = {
      transaction: (callback) =>
        db.transaction((tx) =>
          callback({
            ...tx,
            exec: async (sql) => {
              const result = await tx.exec(sql);
              if (sql === sources[16]?.sql)
                await tx.exec(
                  'ALTER TABLE protected_import_rows DROP CONSTRAINT protected_import_rows_effective_enabled_check',
                );
              return result;
            },
          }),
        ),
    };
    await assert.rejects(
      applyPostgresMigrations(intercepted, sources, () => 2),
      { name: 'MigrationUnavailable' },
    );
    assert.deepEqual(
      (await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows,
      prior,
    );
    assert.deepEqual(
      (await db.query("SELECT to_regclass('protected_import_namespaces') AS name")).rows,
      [{ name: null }],
    );
    assert.deepEqual((await db.query("SELECT to_regclass('protected_import_rows') AS name")).rows, [
      { name: null },
    ]);
  } finally {
    await db.close();
  }
});

test('017 constraint names do not confer authority; unchanged definitions remain supported', async () => {
  const db = await openMigrationTestDatabase();
  try {
    const sources = await loadPostgresMigrationSources();
    await applyPostgresMigrations(db, sources, () => 1);
    await db.exec(
      'ALTER TABLE protected_import_rows RENAME CONSTRAINT protected_import_rows_effective_enabled_check TO synthetic_renamed_check',
    );
    assert.deepEqual(await applyPostgresMigrations(db, sources, () => 2), []);
  } finally {
    await db.close();
  }
});

test('017 accepts the supported PostgreSQL17 presentation of the inactive-row check', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.transaction(async (tx) =>
      validateProtectedImportSchema({
        exec: tx.exec,
        query: async (sql, params) => {
          const result = await tx.query(sql, params);
          if (!sql.includes("'constraints'")) return result;
          return {
            rows: result.rows.map((row) => {
              if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
              const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
              if (!Array.isArray(descriptor.constraints)) return row;
              descriptor.constraints = descriptor.constraints.map((constraint) =>
                constraint === 'CHECK ((NOT effective_enabled))'
                  ? 'CHECK (NOT effective_enabled)'
                  : constraint,
              );
              return { ...row, descriptor };
            }),
          };
        },
      }),
    );
  } finally {
    await db.close();
  }
});

test('017 accepts redundant-parenthesis presentations of verified CHECK descriptors', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.transaction(async (tx) =>
      validateProtectedImportSchema({
        exec: tx.exec,
        query: async (sql, params) => {
          const result = await tx.query(sql, params);
          if (!sql.includes("'constraints'")) return result;
          return {
            rows: result.rows.map((row) => {
              if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
              const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
              if (!Array.isArray(descriptor.constraints)) return row;
              descriptor.constraints = descriptor.constraints.map((constraint) => {
                if (
                  typeof constraint !== 'string' ||
                  !constraint.startsWith('CHECK ((') ||
                  !constraint.endsWith(')')
                )
                  return constraint;
                return `CHECK ${constraint.slice('CHECK ('.length, -1)}`;
              });
              return { ...row, descriptor };
            }),
          };
        },
      }),
    );
  } finally {
    await db.close();
  }
});

test('017 accepts ordinary ASCII formatting of a verified CHECK descriptor', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.transaction(async (tx) =>
      validateProtectedImportSchema({
        exec: tx.exec,
        query: async (sql, params) => {
          const result = await tx.query(sql, params);
          if (!sql.includes("'constraints'")) return result;
          return {
            rows: result.rows.map((row) => {
              if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
              const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
              if (!Array.isArray(descriptor.constraints)) return row;
              descriptor.constraints = descriptor.constraints.map((constraint) =>
                constraint === 'CHECK ((NOT effective_enabled))'
                  ? 'CHECK\t(\n( NOT\teffective_enabled )\n)'
                  : constraint,
              );
              return { ...row, descriptor };
            }),
          };
        },
      }),
    );
  } finally {
    await db.close();
  }
});

test('017 accepts verified constraints in any database-collation order', async () => {
  // glibc en_US.utf8 (the CI postgres:17 image) ignores punctuation while sorting,
  // which reorders deparsed CHECK definitions relative to C-collation order.
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.transaction(async (tx) =>
      validateProtectedImportSchema({
        exec: tx.exec,
        query: async (sql, params) => {
          const result = await tx.query(sql, params);
          if (!sql.includes("'constraints'")) return result;
          return {
            rows: result.rows.map((row) => {
              if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
              const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
              if (!Array.isArray(descriptor.constraints)) return row;
              descriptor.constraints = [...descriptor.constraints].reverse();
              return { ...row, descriptor };
            }),
          };
        },
      }),
    );
  } finally {
    await db.close();
  }
});

test('017 rejects a duplicated constraint even when order is collation dependent', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await assert.rejects(
      db.transaction(async (tx) =>
        validateProtectedImportSchema({
          exec: tx.exec,
          query: async (sql, params) => {
            const result = await tx.query(sql, params);
            if (!sql.includes("'constraints'") || params[0] !== 'protected_import_audit')
              return result;
            return {
              rows: result.rows.map((row) => {
                if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
                const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
                if (!Array.isArray(descriptor.constraints)) return row;
                const reversed = [...descriptor.constraints].reverse();
                descriptor.constraints = [...reversed.slice(0, -1), reversed[0]];
                return { ...row, descriptor };
              }),
            };
          },
        }),
      ),
      { message: 'Protected inventory schema unavailable' },
    );
  } finally {
    await db.close();
  }
});

test('017 rejects unsupported Unicode descriptor separators', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await assert.rejects(
      db.transaction(async (tx) =>
        validateProtectedImportSchema({
          exec: tx.exec,
          query: async (sql, params) => {
            const result = await tx.query(sql, params);
            if (!sql.includes("'constraints'")) return result;
            return {
              rows: result.rows.map((row) => {
                if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
                const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
                if (!Array.isArray(descriptor.constraints)) return row;
                descriptor.constraints = descriptor.constraints.map((constraint) =>
                  constraint === 'CHECK ((NOT effective_enabled))'
                    ? 'CHECK (\u00a0(NOT effective_enabled))'
                    : constraint,
                );
                return { ...row, descriptor };
              }),
            };
          },
        }),
      ),
      { message: 'Protected inventory schema unavailable' },
    );
  } finally {
    await db.close();
  }
});

test('017 reports fixed validator checks without changing valid schema acceptance', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    const checks: string[] = [];
    await db.transaction((tx) =>
      validateProtectedImportSchema(
        { exec: tx.exec, query: tx.query },
        { onCheck: (check) => checks.push(check) },
      ),
    );
    assert.deepEqual(checks, [
      'namespaces',
      'snapshots',
      'rows',
      'audit',
      'snapshots-import-id',
      'audit-id',
    ]);
  } finally {
    await db.close();
  }
});

test('017 reports the failing rows check without exposing its descriptor', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    const checks: string[] = [];
    await assert.rejects(
      db.transaction((tx) =>
        validateProtectedImportSchema(
          {
            exec: tx.exec,
            query: async (sql, params) => {
              const result = await tx.query(sql, params);
              if (!sql.includes("'constraints'") || params[0] !== 'protected_import_rows')
                return result;
              return {
                rows: result.rows.map((row) => {
                  if (!row || typeof row !== 'object' || !('descriptor' in row)) return row;
                  const descriptor = structuredClone(row.descriptor) as { constraints?: unknown };
                  if (!Array.isArray(descriptor.constraints)) return row;
                  descriptor.constraints = descriptor.constraints.map((constraint) =>
                    constraint === 'CHECK ((NOT effective_enabled))'
                      ? 'CHECK (effective_enabled = false)'
                      : constraint,
                  );
                  return { ...row, descriptor };
                }),
              };
            },
          },
          { onCheck: (check) => checks.push(check) },
        ),
      ),
      { message: 'Protected inventory schema unavailable' },
    );
    assert.deepEqual(checks, ['namespaces', 'snapshots', 'rows']);
  } finally {
    await db.close();
  }
});

test('017 explicit revocations override PUBLIC default object grants without changing legacy schema usage', async () => {
  const db = await openMigrationTestDatabase();
  try {
    const sources = (await loadPostgresMigrationSources()).filter(
      (source) => source.version <= '017',
    );
    await applyPostgresMigrations(db, sources.slice(0, 16), () => 1);
    const current = (await db.query('SELECT current_schema() AS name')).rows[0] as { name: string };
    assert.match(current.name, /^[a-zA-Z0-9_]+$/u);
    const schema = `"${current.name}"`;
    await db.exec(`GRANT USAGE ON SCHEMA ${schema} TO PUBLIC;
      ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT SELECT ON TABLES TO PUBLIC;
      ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT USAGE ON SEQUENCES TO PUBLIC;`);
    assert.deepEqual(await applyPostgresMigrations(db, sources, () => 2), ['017']);
    assert.deepEqual(
      (
        await db.query(
          "SELECT c.relname FROM pg_class c WHERE c.relnamespace=current_schema()::regnamespace AND c.relname LIKE 'protected_import_%' AND c.relkind IN ('r','S') AND EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee=0)",
        )
      ).rows,
      [],
    );
    assert.deepEqual(await applyPostgresMigrations(db, sources, () => 3), []);
  } finally {
    await db.close();
  }
});

test('edited017 checksum is rejected before any history/schema access', async () => {
  const sources = [...(await loadPostgresMigrationSources())];
  const last = sources[16];
  assert.ok(last);
  sources[16] = { ...last, sql: `${last.sql}\n-- unapproved edit` };
  let contacted = false;
  await assert.rejects(
    applyPostgresMigrations(
      {
        transaction: async () => {
          contacted = true;
          throw new Error('should not be reached');
        },
      },
      sources,
      () => 1,
    ),
    { name: 'InvalidMigrationSet' },
  );
  assert.equal(contacted, false);
});

for (const mode of ['column-read', 'schema-create']) {
  test(`017 denies effective PUBLIC ${mode} without altering existing grants`, async () => {
    const db = await openMigrationTestDatabase();
    try {
      const sources = (await loadPostgresMigrationSources()).filter(
        (source) => source.version <= '017',
      );
      await applyPostgresMigrations(db, sources, () => 1);
      if (mode === 'column-read')
        await db.exec('GRANT SELECT(payload) ON protected_import_rows TO PUBLIC');
      else {
        const current = (await db.query('SELECT current_schema() AS name')).rows[0] as {
          name: string;
        };
        assert.match(current.name, /^[a-zA-Z0-9_]+$/u);
        await db.exec(`GRANT CREATE ON SCHEMA "${current.name}" TO PUBLIC`);
      }
      await assert.rejects(
        applyPostgresMigrations(db, sources, () => 2),
        { name: 'MigrationUnavailable' },
      );
      assert.deepEqual(
        (await db.query('SELECT count(*)::text AS count FROM schema_migrations')).rows,
        [{ count: '17' }],
      );
    } finally {
      await db.close();
    }
  });
}
