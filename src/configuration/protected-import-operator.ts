import { createHash } from 'node:crypto';
import { z } from 'zod';
import { loadPostgresMigrationSources } from '../storage/postgres-migration-sources.ts';
import { createPostgresProtectedImportBootstrap } from './protected-import-bootstrap.ts';
import type { ProtectedImportResult } from './protected-import-service.ts';

export type ProtectedImportOperatorPorts = Parameters<
  typeof createPostgresProtectedImportBootstrap
>[0];
const unavailable: ProtectedImportResult = { status: 503, outcome: 'unavailable' };
const callable = z.custom<(...args: never[]) => unknown>((value) => typeof value === 'function');
const portsSchema = z.strictObject({
  namespace: z.string().min(1),
  configuration: z.strictObject({
    manifestPath: z.string(),
    rowsPath: z.string(),
    valuesPath: z.string(),
    expectedManifestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    expectedSnapshotId: z.string().min(1),
    expectedGeneration: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  }),
  connection: z.object({ transaction: callable }),
  verifyAccessToken: callable,
  verifyCredentialReference: callable,
  now: callable,
});

/** Trusted operator ports only; the request cannot supply identity, trust or a database. */
export async function executeProtectedImportOperator(
  value: unknown,
  request: unknown,
  signal: AbortSignal,
): Promise<ProtectedImportResult> {
  try {
    if (!portsSchema.safeParse(value).success || signal.aborted) return unavailable;
    const ports = value as ProtectedImportOperatorPorts;
    const sources = await loadPostgresMigrationSources();
    // Read-only preflight: never create history, repair checksums, or apply missing DDL.
    await ports.connection.transaction(async (tx) => {
      const history = await tx.query(
        'SELECT version,checksum FROM schema_migrations ORDER BY version',
        [],
      );
      if (history.rows.length !== sources.length) throw new Error('Unavailable');
      for (const [index, source] of sources.entries()) {
        const row = z
          .strictObject({ version: z.string(), checksum: z.string() })
          .parse(history.rows[index]);
        const digest = (sql: string) => createHash('sha256').update(sql).digest('hex');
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
    });
    const verify = ports.verifyCredentialReference;
    return await createPostgresProtectedImportBootstrap({
      ...ports,
      verifyCredentialReference: async (reference, cancellation) =>
        (await verify(reference, cancellation)) === true,
    }).execute(request, signal);
  } catch {
    return unavailable;
  }
}
