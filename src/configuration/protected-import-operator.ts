import { createHash } from 'node:crypto';
import { z } from 'zod';
import { loadPostgresMigrationSources } from '../storage/postgres-migration-sources.ts';
import type { MigrationConnection, MigrationTransaction } from '../storage/postgres-migrations.ts';
import { validConfigurationId } from './owned-configuration.ts';
import { createPostgresProtectedImportBootstrap } from './protected-import-bootstrap.ts';
import type { ProtectedImportResult } from './protected-import-service.ts';

export type ProtectedImportOperatorPorts = Parameters<
  typeof createPostgresProtectedImportBootstrap
>[0];
const unavailable: ProtectedImportResult = { status: 503, outcome: 'unavailable' };
const callable = z.custom<(...args: never[]) => unknown>((value) => typeof value === 'function');
// z.custom returns the original object, so a this-bound transaction method keeps its receiver.
const connectionPort = z.custom<MigrationConnection>(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    'transaction' in value &&
    typeof value.transaction === 'function',
);
const portsSchema = z.strictObject({
  namespace: z.string().refine(validConfigurationId),
  configuration: z.strictObject({
    manifestPath: z.string(),
    rowsPath: z.string(),
    valuesPath: z.string(),
    expectedManifestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    expectedSnapshotId: z.string().min(1),
    expectedGeneration: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  }),
  connection: connectionPort,
  verifyAccessToken: callable,
  verifyCredentialReference: callable,
  now: callable,
});
const historyRow = z.strictObject({ version: z.string(), checksum: z.string() });
const digest = (sql: string) => createHash('sha256').update(sql).digest('hex');

type MigrationSources = Awaited<ReturnType<typeof loadPostgresMigrationSources>>;

/** Exact complete ordered history; only the two trusted 015 checksums are accepted. */
async function verifyMigrationHistory(
  tx: MigrationTransaction,
  sources: MigrationSources,
): Promise<void> {
  const history = await tx.query(
    'SELECT version,checksum FROM schema_migrations ORDER BY version',
    [],
  );
  if (history.rows.length !== sources.length) throw new Error('Unavailable');
  for (const [index, source] of sources.entries()) {
    const row = historyRow.parse(history.rows[index]);
    if (
      row.version !== source.version ||
      (row.checksum !== digest(source.sql) &&
        !(
          source.version === '015' &&
          source.historicalSql !== undefined &&
          row.checksum === digest(source.historicalSql)
        ))
    )
      throw new Error('Unavailable');
  }
}

/** Trusted operator ports only; the request cannot supply identity, trust or a database. */
export async function executeProtectedImportOperator(
  value: unknown,
  request: unknown,
  signal: AbortSignal,
): Promise<ProtectedImportResult> {
  try {
    // Snapshot validated ports before any await; later mutation of `value` has no effect.
    const parsed = portsSchema.safeParse(value);
    if (!parsed.success || signal.aborted) return unavailable;
    const {
      namespace,
      configuration,
      connection: target,
      verifyAccessToken,
      verifyCredentialReference,
      now,
    } = parsed.data as typeof parsed.data & ProtectedImportOperatorPorts;
    const begin: MigrationConnection['transaction'] = target.transaction.bind(target);
    const sources = await loadPostgresMigrationSources();
    if (signal.aborted) return unavailable;
    // Read-only preflight: never create history, repair checksums, or apply missing DDL.
    await begin(async (tx) => {
      await tx.exec('SET TRANSACTION READ ONLY');
      await verifyMigrationHistory(tx, sources);
    });
    if (signal.aborted) return unavailable;
    // Every bootstrap transaction, including the serialized mutating store transaction with
    // its 017 schema gate, re-verifies history first so a change after preflight fails closed.
    const connection: MigrationConnection = {
      transaction: (callback) =>
        begin(async (tx) => {
          await verifyMigrationHistory(tx, sources);
          return callback(tx);
        }),
    };
    return await createPostgresProtectedImportBootstrap({
      namespace,
      connection,
      configuration,
      verifyAccessToken,
      now,
      verifyCredentialReference: async (reference, cancellation) =>
        (await verifyCredentialReference(reference, cancellation)) === true,
    }).execute(request, signal);
  } catch {
    return unavailable;
  }
}
