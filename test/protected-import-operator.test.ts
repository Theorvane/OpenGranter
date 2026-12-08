import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { executeProtectedImportOperator } from '../src/configuration/protected-import-operator.ts';
import { loadPostgresMigrationSources } from '../src/storage/postgres-migration-sources.ts';
import { applyPostgresMigrations } from '../src/storage/postgres-migrations.ts';
import { syntheticHandoff } from './fixtures/protected-handoff.ts';
import { openMigrationTestDatabase } from './helpers/migration-test-database.ts';

test('executable fails privately without explicit adapter and closes on invalid input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'operator-cli-synthetic-'));
  try {
    const adapter = join(dir, 'adapter.mjs');
    const closed = join(dir, 'closed');
    await writeFile(
      adapter,
      `import { writeFile } from 'node:fs/promises';
export async function openOperator() { return { ports: {}, close: () => writeFile(${JSON.stringify(closed)}, 'closed') }; }`,
    );
    const script = fileURLToPath(new URL('../scripts/protected-import.ts', import.meta.url));
    const run = (args: string[], input: string) =>
      spawnSync(
        process.execPath,
        ['--disable-warning=ExperimentalWarning', '--experimental-strip-types', script, ...args],
        { input, encoding: 'utf8', timeout: 10000 },
      );
    for (const [args, input] of [
      [[], 'synthetic-private-token'],
      [[adapter], '{"accessToken":"synthetic-private-token"}'],
      [[adapter], '{invalid synthetic-private-token'],
      [[adapter], 'x'.repeat(1048577)],
    ] as const) {
      const result = run([...args], input);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, '');
      assert.deepEqual(JSON.parse(result.stdout), { status: 503, outcome: 'unavailable' });
    }
    assert.equal(
      await import('node:fs/promises').then((fs) => fs.readFile(closed, 'utf8')),
      'closed',
    );
    await writeFile(adapter, `throw new Error('synthetic-private-token');`);
    const thrown = run([adapter], '{}');
    assert.equal(thrown.stderr, '');
    assert.equal(thrown.stdout.includes('synthetic-private-token'), false);
    assert.equal(thrown.status, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('offline operator preserves exact apply, replay, rollback, IAM and literal reference gates', async () => {
  const db = await openMigrationTestDatabase();
  const dir = await mkdtemp(join(tmpdir(), 'operator-synthetic-'));
  await chmod(dir, 0o700);
  try {
    await applyPostgresMigrations(db, await loadPostgresMigrationSources(), () => 1);
    await db.exec(`INSERT INTO iam_principals VALUES ('synthetic-operator','human',true);
      INSERT INTO iam_sso_identity_bindings VALUES ('https://issuer.fixture.invalid','synthetic-subject','synthetic-operator');
      INSERT INTO iam_policies VALUES ('synthetic-policy','v1','[{"effect":"Allow","actions":["routing:WriteConfiguration","routing:ImportConfiguration"],"resources":["routing-configuration:organization"]}]');
      INSERT INTO iam_principal_policies VALUES ('synthetic-operator','synthetic-policy');`);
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
    let credentialResult: unknown = true;
    let calls = 0;
    const ports = {
      connection: db,
      namespace: 'synthetic-operator',
      configuration,
      verifyAccessToken: async (token: string) =>
        token === 'synthetic-token'
          ? { issuer: 'https://issuer.fixture.invalid', subject: 'synthetic-subject' }
          : undefined,
      verifyCredentialReference: async () => {
        calls++;
        return credentialResult;
      },
      now: () => 2,
    };
    const input = {
      requestId: 'synthetic-request',
      accessToken: 'synthetic-token',
      operation: 'apply',
      confirmation: {
        snapshotId: f.expectedSnapshotId,
        generation: f.expectedGeneration,
        manifestDigest: f.expectedManifestDigest,
      },
    };
    const direct = (value: unknown = input) =>
      executeProtectedImportOperator(ports, value, new AbortController().signal);
    let run = direct;
    for (const override of [
      { verifyAccessToken: undefined },
      { verifyCredentialReference: undefined },
      {
        verifyAccessToken: async () => {
          throw new Error('synthetic-private-token');
        },
      },
      {
        verifyCredentialReference: async () => {
          throw new Error('synthetic-private-reference');
        },
      },
    ]) {
      assert.deepEqual(
        await executeProtectedImportOperator(
          { ...ports, ...override },
          input,
          new AbortController().signal,
        ),
        { status: 503, outcome: 'unavailable' },
      );
    }
    assert.equal((await direct({ ...input, accessToken: 'rejected' })).outcome, 'denied');
    assert.equal(calls, 0);
    for (const value of [false, 'true', 1, {}]) {
      credentialResult = value;
      assert.equal((await run()).outcome, 'unavailable');
    }
    credentialResult = true;
    // Installed PostgreSQL additionally exercises the packaged child-process boundary
    // against this test's new disposable schema, never an existing account/database.
    const socket = process.env.OPENGRANTER_MIGRATION_TEST_SOCKET;
    if (socket) {
      const schema = (await db.query('SELECT current_schema() AS name')).rows[0];
      assert.ok(
        schema && typeof schema === 'object' && 'name' in schema && typeof schema.name === 'string',
      );
      const adapterPath = join(dir, 'synthetic-adapter.mjs');
      const connectionModule = new URL('../src/storage/postgres-connection.ts', import.meta.url)
        .href;
      await writeFile(
        adapterPath,
        `import { createPostgresConnection } from ${JSON.stringify(connectionModule)};
export function openOperator() {
  const connection = createPostgresConnection(${JSON.stringify({ host: socket, port: 55438, database: 'postgres', user: process.env.USER, options: `-c search_path=${schema.name}` })});
  return { ports: { connection, namespace: 'synthetic-operator', configuration: ${JSON.stringify(configuration)},
    verifyAccessToken: async token => token === 'synthetic-token' ? { issuer: 'https://issuer.fixture.invalid', subject: 'synthetic-subject' } : undefined,
    verifyCredentialReference: async reference => reference === 'secret:synthetic-1', now: () => 2 }, close: () => connection.close() };
}`,
        { mode: 0o600 },
      );
      run = async (value: unknown = input) => {
        const child = spawnSync(
          process.execPath,
          [
            '--disable-warning=ExperimentalWarning',
            '--experimental-strip-types',
            fileURLToPath(new URL('../scripts/protected-import.ts', import.meta.url)),
            adapterPath,
          ],
          { input: JSON.stringify(value), encoding: 'utf8', timeout: 10000 },
        );
        assert.equal(child.stderr, '');
        const result = JSON.parse(child.stdout);
        assert.equal(child.status, result.status === 200 ? 0 : 1);
        return result;
      };
    }
    assert.equal((await run({ ...input, operation: 'dry-run' })).outcome, 'planned');
    assert.deepEqual((await db.query('SELECT * FROM protected_import_snapshots')).rows, []);
    assert.equal(
      (await run({ ...input, confirmation: { ...input.confirmation, generation: 2 } })).outcome,
      'conflict',
    );
    assert.equal((await run()).outcome, 'applied');
    assert.equal((await run()).outcome, 'existing');
    await db.exec(
      `UPDATE iam_policies SET version='v2',statements='[{"effect":"Allow","actions":["routing:WriteConfiguration"],"resources":["routing-configuration:organization"]}]'`,
    );
    assert.equal((await run({ ...input, operation: 'rollback' })).outcome, 'denied');
    await db.exec(
      `UPDATE iam_policies SET version='v3',statements='[{"effect":"Allow","actions":["routing:WriteConfiguration","routing:ImportConfiguration"],"resources":["routing-configuration:organization"]}]'`,
    );
    assert.equal((await run({ ...input, operation: 'rollback' })).outcome, 'rolled-back');
    assert.equal((await run({ ...input, operation: 'rollback' })).outcome, 'existing');
    assert.equal((await run()).outcome, 'conflict');
    assert.equal(
      JSON.stringify((await db.query('SELECT * FROM protected_import_audit')).rows).includes(
        'synthetic-token',
      ),
      false,
    );
    await db.exec("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE version='001'");
    assert.equal((await run()).outcome, 'unavailable');
    assert.equal(
      (await executeProtectedImportOperator({}, input, new AbortController().signal)).outcome,
      'unavailable',
    );
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
