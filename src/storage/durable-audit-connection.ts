import type { MigrationConnection, MigrationTransaction } from './postgres-migrations.ts';

type QueryResult = { readonly rows: readonly unknown[] };

export class AuditDurabilityUnavailable extends Error {
  constructor() {
    super('Audit durability unavailable');
    this.name = 'AuditDurabilityUnavailable';
  }
}

const durableSql = `SELECT current_setting('synchronous_commit') <> 'off' AND (
  SELECT count(*) FROM unnest($1::text[]) AS required(name)
  JOIN pg_class c ON c.oid = to_regclass(required.name)
  WHERE c.relkind = 'r' AND c.relpersistence = 'p'
) = $2 AS durable`;

/** Every statement and transaction first proves, on the same connection, that commits are
 * synchronous and each named audit relation is a logged ordinary table. Table names are
 * trusted module constants, never caller input.
 */
export function createDurableAuditConnection(
  connection: MigrationConnection,
  auditTables: readonly string[],
): MigrationConnection & {
  readonly query: (sql: string, params: readonly unknown[]) => Promise<QueryResult>;
} {
  if (auditTables.length === 0 || auditTables.some((name) => !/^[a-z_][a-z0-9_]*$/u.test(name)))
    throw new AuditDurabilityUnavailable();
  const tables = [...auditTables];
  async function check(tx: MigrationTransaction) {
    const { rows } = await tx.query(durableSql, [tables, tables.length]);
    const row = rows[0] as { durable?: unknown } | undefined;
    if (rows.length !== 1 || row?.durable !== true) throw new AuditDurabilityUnavailable();
  }
  return {
    query: (sql, params) =>
      connection.transaction(async (tx) => {
        await check(tx);
        return tx.query(sql, params);
      }),
    transaction: (callback) =>
      connection.transaction(async (tx) => {
        await check(tx);
        return callback(tx);
      }),
  };
}
