import type { GatewayAuditSqlClient } from '../audit/postgres-gateway-audit.ts';
import type { PostgresConnection } from '../storage/postgres-connection.ts';

/** Local crash-durability prerequisites, not replica, hardware or backup attestation. */
export const privateStagingAuditDurabilitySql = `
WITH audits AS (
 SELECT c.* FROM pg_catalog.pg_class c
 WHERE c.oid IN (to_regclass('public.sso_current_principal_audit_events'),to_regclass('public.sso_catalog_audit_events'))
), sequences AS (
 SELECT s.* FROM audits a JOIN pg_catalog.pg_class s
 ON s.oid=pg_get_serial_sequence(a.oid::regclass::text,'event_id')::regclass
), storage AS (
 SELECT oid FROM audits UNION SELECT reltoastrelid FROM audits WHERE reltoastrelid<>0
), family AS (
 SELECT oid FROM storage UNION SELECT indexrelid FROM pg_catalog.pg_index WHERE indrelid IN (SELECT oid FROM storage)
)
SELECT current_setting('synchronous_commit')='on'
 AND current_setting('fsync')='on' AND current_setting('full_page_writes')='on'
 AND (SELECT count(*)=2 FROM audits)
 AND (SELECT COALESCE(bool_and(relkind='r' AND relpersistence='p' AND NOT relispartition),false) FROM audits)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits WHERE inhrelid IN (SELECT oid FROM audits) OR inhparent IN (SELECT oid FROM audits))
 AND (SELECT count(*)=2 FROM sequences)
 AND (SELECT COALESCE(bool_and(relkind='S' AND relpersistence='p'),false) FROM sequences)
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid IN (SELECT oid FROM family) AND relpersistence<>'p')
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index WHERE indrelid IN (SELECT oid FROM storage) AND (NOT indisvalid OR NOT indisready)) AS allowed`;

const unavailable = () => new Error('Private staging audit unavailable');
export async function verifyPrivateStagingAuditDurability(
  client: GatewayAuditSqlClient,
): Promise<void> {
  try {
    const result = await client.query(privateStagingAuditDurabilitySql, []);
    if (result.rows.length !== 1 || (result.rows[0] as { allowed?: unknown })?.allowed !== true)
      throw unavailable();
  } catch {
    throw unavailable();
  }
}
/** Every leased statement (including both canonical audit writers) is guarded on
 * that same connection, before execution and before its owned commit completes.
 * No caller transaction is adopted or committed; no settings are repaired here.
 */
export function createPrivateStagingDurableClient(
  connection: PostgresConnection,
): GatewayAuditSqlClient {
  return {
    query: async (sql, params) => {
      try {
        return await connection.transaction(async (tx) => {
          await verifyPrivateStagingAuditDurability(tx);
          const result = await tx.query(sql, params);
          await verifyPrivateStagingAuditDurability(tx);
          return result;
        });
      } catch {
        throw unavailable();
      }
    },
  };
}
