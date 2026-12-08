import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPostgresProtectedImportBootstrap } from '../src/configuration/protected-import-bootstrap.ts';
import { loadPostgresMigrationSources } from '../src/storage/postgres-migration-sources.ts';
import { applyPostgresMigrations } from '../src/storage/postgres-migrations.ts';
import { syntheticHandoff } from './fixtures/protected-handoff.ts';
import { openMigrationTestDatabase } from './helpers/migration-test-database.ts';

test('inactive bootstrap reuses existing auth and never opens protected files for missing or rejected identity', async () => {
  const db = await openMigrationTestDatabase();
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    let verificationCalls = 0;
    let credentialCalls = 0;
    const bootstrap = createPostgresProtectedImportBootstrap({
      namespace: 'synthetic-bootstrap',
      connection: db,
      configuration: {
        manifestPath: '/missing/manifest',
        rowsPath: '/missing/rows',
        valuesPath: '/missing/values',
        expectedManifestDigest: '0'.repeat(64),
        expectedSnapshotId: 'synthetic',
        expectedGeneration: 1,
      },
      verifyAccessToken: async () => {
        verificationCalls++;
        return undefined;
      },
      verifyCredentialReference: async () => {
        credentialCalls++;
        return true;
      },
      now: () => 2,
    });
    assert.equal(
      (
        await bootstrap.execute(
          { operation: 'apply', requestId: 'missing-token' },
          new AbortController().signal,
        )
      ).status,
      403,
    );
    assert.equal(verificationCalls, 0);
    assert.equal(
      (
        await bootstrap.execute(
          { operation: 'apply', requestId: 'rejected-token', accessToken: 'synthetic-only-token' },
          new AbortController().signal,
        )
      ).status,
      403,
    );
    assert.equal(verificationCalls, 1);
    assert.equal(credentialCalls, 0);
    assert.deepEqual((await db.query('SELECT * FROM protected_import_snapshots')).rows, []);
    assert.equal(
      JSON.stringify((await db.query('SELECT * FROM protected_import_audit')).rows).includes(
        'synthetic-only-token',
      ),
      false,
    );
  } finally {
    await db.close();
  }
});

test('inactive bootstrap authenticates exact existing human, requires Import and audits resolved versions', async () => {
  const db = await openMigrationTestDatabase();
  const dir = await mkdtemp(join(tmpdir(), 'protected-bootstrap-synthetic-'));
  await chmod(dir, 0o700);
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.exec(`INSERT INTO iam_principals VALUES ('synthetic-operator','human',true);
 INSERT INTO iam_sso_identity_bindings VALUES ('https://issuer.fixture.invalid','synthetic-subject','synthetic-operator');
 INSERT INTO iam_policies VALUES ('synthetic-import-policy','v1','[{"effect":"Allow","actions":["routing:WriteConfiguration","routing:ImportConfiguration"],"resources":["routing-configuration:organization"]}]');
 INSERT INTO iam_principal_policies VALUES ('synthetic-operator','synthetic-import-policy');`);
    const f = syntheticHandoff();
    const configuration = {
      manifestPath: join(dir, 'manifest'),
      rowsPath: join(dir, 'rows'),
      valuesPath: join(dir, 'values'),
      expectedManifestDigest: f.expectedManifestDigest,
      expectedSnapshotId: f.expectedSnapshotId,
      expectedGeneration: f.expectedGeneration,
    };
    for (const [path, bytes] of [
      [configuration.manifestPath, f.manifestBytes],
      [configuration.rowsPath, f.rowsBytes],
      [configuration.valuesPath, f.valuesBytes],
    ] as const)
      await writeFile(path, bytes, { mode: 0o600 });
    const service = createPostgresProtectedImportBootstrap({
      namespace: 'synthetic-bootstrap',
      connection: db,
      configuration,
      verifyAccessToken: async (token) =>
        token === 'synthetic-token'
          ? { issuer: 'https://issuer.fixture.invalid', subject: 'synthetic-subject' }
          : undefined,
      verifyCredentialReference: async () => true,
      now: () => 2,
    });
    const input = {
      operation: 'apply',
      requestId: 'synthetic',
      accessToken: 'synthetic-token',
      confirmation: {
        snapshotId: f.expectedSnapshotId,
        generation: 1,
        manifestDigest: f.expectedManifestDigest,
      },
    };
    assert.equal((await service.execute(input, new AbortController().signal)).outcome, 'applied');
    assert.deepEqual(
      (await db.query("SELECT policy_versions FROM protected_import_audit WHERE outcome='applied'"))
        .rows,
      [{ policy_versions: [{ id: 'synthetic-import-policy', version: 'v1' }] }],
    );
    await db.exec(
      'UPDATE iam_policies SET version=\'v2\',statements=\'[{"effect":"Deny","actions":["*"],"resources":["*"]}]\'',
    );
    assert.equal(
      (await service.execute({ ...input, operation: 'rollback' }, new AbortController().signal))
        .status,
      403,
    );
    assert.deepEqual((await db.query('SELECT state FROM protected_import_snapshots')).rows, [
      { state: 'applied' },
    ]);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
