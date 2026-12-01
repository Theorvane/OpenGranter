import { z } from 'zod';
import type { MigrationConnection } from '../storage/postgres-migrations.ts';
import { validateProtectedImportSchema } from '../storage/protected-import-schema.ts';
import { validConfigurationId } from './owned-configuration.ts';
import { ProtectedImportUnavailable } from './protected-import-errors.ts';
import type { ProtectedImportStore } from './protected-import-service.ts';

const text = z.string().min(1).max(1024);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const state = z.enum(['applied', 'rolled-back']);
function safeInteger(value: unknown): number {
  const result =
    typeof value === 'string' && /^(0|[1-9][0-9]*)$/u.test(value) ? Number(value) : value;
  if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 0)
    throw new ProtectedImportUnavailable();
  return result;
}

/** Application-owned017 tables only. No deployment347 schema, key, IAM or route writes. */
export function createPostgresProtectedImportStore(ports: {
  readonly connection: MigrationConnection;
  readonly namespace: string;
}): ProtectedImportStore {
  const { connection, namespace } = ports;
  if (!validConfigurationId(namespace)) throw new ProtectedImportUnavailable();
  const checkNamespace = (value: string) => {
    if (value !== namespace) throw new ProtectedImportUnavailable();
  };
  return {
    async transaction(callback) {
      try {
        return await connection.transaction(async (tx) => {
          await validateProtectedImportSchema(tx);
          // INSERT conflict and row lock serialize concurrent instances in this namespace.
          await tx.query(
            'INSERT INTO protected_import_namespaces(namespace) VALUES ($1) ON CONFLICT DO NOTHING',
            [namespace],
          );
          const locked = await tx.query(
            'SELECT namespace FROM protected_import_namespaces WHERE namespace=$1 FOR UPDATE',
            [namespace],
          );
          if (locked.rows.length !== 1) throw new ProtectedImportUnavailable();
          return callback({
            async get(value, snapshotId, generation) {
              checkNamespace(value);
              const result = await tx.query(
                'SELECT manifest_digest,state FROM protected_import_snapshots WHERE namespace=$1 AND snapshot_id=$2 AND generation=$3',
                [namespace, snapshotId, generation],
              );
              if (result.rows.length === 0) return undefined;
              if (result.rows.length !== 1) throw new ProtectedImportUnavailable();
              const row = z.strictObject({ manifest_digest: digest, state }).parse(result.rows[0]);
              return { handoff: { manifestDigest: row.manifest_digest }, state: row.state };
            },
            async latestGeneration(value, snapshotId) {
              checkNamespace(value);
              const result = await tx.query(
                'SELECT coalesce(max(generation),0)::text AS generation FROM protected_import_snapshots WHERE namespace=$1 AND snapshot_id=$2',
                [namespace, snapshotId],
              );
              if (result.rows.length !== 1) throw new ProtectedImportUnavailable();
              return safeInteger(
                z.object({ generation: z.unknown() }).parse(result.rows[0]).generation,
              );
            },
            async currentRows(value) {
              checkNamespace(value);
              const result = await tx.query(
                "SELECT DISTINCT ON (r.source_kind,r.source_id) r.source_kind,r.source_id,r.source_row_digest FROM protected_import_rows r JOIN protected_import_snapshots s USING(import_id) WHERE s.namespace=$1 AND s.state='applied' ORDER BY r.source_kind,r.source_id,s.import_id DESC",
                [namespace],
              );
              return result.rows.map((input) => {
                const row = z
                  .strictObject({ source_kind: text, source_id: text, source_row_digest: digest })
                  .parse(input);
                return {
                  sourceKind: row.source_kind,
                  sourceId: row.source_id,
                  sourceRowDigest: row.source_row_digest,
                };
              });
            },
            async put(batch) {
              checkNamespace(batch.namespace);
              if (
                batch.state !== 'applied' ||
                batch.handoff.manifest.effectiveEnabled !== false ||
                batch.handoff.rows.some((row) => row.effectiveEnabled !== false)
              )
                throw new ProtectedImportUnavailable();
              const { handoff } = batch;
              const result = await tx.query(
                "INSERT INTO protected_import_snapshots(namespace,snapshot_id,generation,manifest_digest,manifest,state) VALUES ($1,$2,$3,$4,$5::jsonb,'applied') RETURNING import_id::text AS id",
                [
                  namespace,
                  handoff.manifest.snapshotId,
                  handoff.manifest.exportGeneration,
                  handoff.manifestDigest,
                  JSON.stringify(handoff.manifest),
                ],
              );
              if (result.rows.length !== 1) throw new ProtectedImportUnavailable();
              const importId = safeInteger(z.object({ id: z.unknown() }).parse(result.rows[0]).id);
              for (const row of handoff.rows)
                await tx.query(
                  'INSERT INTO protected_import_rows(import_id,source_kind,source_id,source_row_digest,effective_enabled,payload) VALUES ($1,$2,$3,$4,false,$5::jsonb)',
                  [
                    importId,
                    row.sourceKind,
                    row.sourceId,
                    row.sourceRowDigest,
                    JSON.stringify(row),
                  ],
                );
            },
            async markRolledBack(value, snapshotId, generation) {
              checkNamespace(value);
              const result = await tx.query(
                "UPDATE protected_import_snapshots SET state='rolled-back' WHERE namespace=$1 AND snapshot_id=$2 AND generation=$3 AND state='applied' RETURNING import_id",
                [namespace, snapshotId, generation],
              );
              if (result.rows.length !== 1) throw new ProtectedImportUnavailable();
            },
            async audit(event) {
              checkNamespace(event.namespace);
              await tx.query(
                'INSERT INTO protected_import_audit(namespace,request_id,principal_id,operation,outcome,manifest_digest,row_count,at_ms,policy_versions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',
                [
                  namespace,
                  event.requestId,
                  event.principalId,
                  event.operation,
                  event.outcome,
                  event.manifestDigest,
                  event.rowCount,
                  event.atMs,
                  JSON.stringify(event.policyVersions),
                ],
              );
            },
          });
        });
      } catch {
        throw new ProtectedImportUnavailable();
      }
    },
  };
}
