import { randomUUID } from 'node:crypto';
import type { PolicyVersion } from '../policy/evaluate-attachments.ts';
import { validManagementPasswordRecord } from './builtin-management-password.ts';
import type { IdentitySnapshotSqlClient } from './postgres-snapshots.ts';

export interface ManagementCredential {
  readonly account: string;
  readonly principalId: string;
  readonly passwordRecord: string;
  readonly revision: string;
  readonly enabled: boolean;
}
export type ManagementAuthOperation =
  | 'enroll'
  | 'login'
  | 'logout'
  | 'session'
  | 'principal'
  | 'models';
export type ManagementAuthOutcome = 'allowed' | 'denied' | 'throttled' | 'unavailable';
export function validManagementAccount(account: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/u.test(account);
}
// Check on the actual append connection, not a different pooled startup connection.
const durableAudit = `current_setting('synchronous_commit') <> 'off' AND EXISTS (
  SELECT 1 FROM pg_class WHERE oid='management_auth_audit'::regclass
  AND relkind='r' AND relpersistence='p'
)`;
export function createBuiltinManagementStore(client: IdentitySnapshotSqlClient) {
  const unavailable = () => new Error('Management authentication store unavailable');
  function identifier(value: unknown): value is string {
    return (
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 256 &&
      !Array.from(value).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    );
  }
  return {
    async credential(account: string): Promise<ManagementCredential | undefined> {
      if (!validManagementAccount(account)) return undefined;
      try {
        const result = await client.query(
          'SELECT account_name, principal_id, password_record, revision, enabled FROM management_credentials WHERE account_name=$1',
          [account],
        );
        if (result.rows.length === 0) return undefined;
        const value = result.rows[0];
        if (result.rows.length !== 1 || !value || typeof value !== 'object') throw unavailable();
        const row = value as Record<string, unknown>;
        if (
          row.account_name !== account ||
          !identifier(row.principal_id) ||
          !identifier(row.revision) ||
          typeof row.password_record !== 'string' ||
          !validManagementPasswordRecord(row.password_record) ||
          typeof row.enabled !== 'boolean'
        )
          throw unavailable();
        return {
          account,
          principalId: row.principal_id,
          passwordRecord: row.password_record,
          revision: row.revision,
          enabled: row.enabled,
        };
      } catch {
        throw unavailable();
      }
    },
    /** Single autocommit statement: the credential cannot survive failure of its audit append. */
    async enroll(
      account: string,
      principalId: string,
      passwordRecord: string,
      requestId: string,
    ): Promise<void> {
      if (
        !validManagementAccount(account) ||
        !identifier(principalId) ||
        !identifier(requestId) ||
        !validManagementPasswordRecord(passwordRecord)
      )
        throw unavailable();
      try {
        const result = await client.query(
          `WITH enrolled AS (
          INSERT INTO management_credentials(account_name, principal_id, password_record, revision)
          SELECT $1, principal_id, $3, $4 FROM iam_principals
          WHERE principal_id=$2 AND kind='human' AND active=true AND ${durableAudit}
          RETURNING principal_id
        ) INSERT INTO management_auth_audit(request_id,operation,outcome,principal_id)
          SELECT $5,'enroll','allowed',principal_id FROM enrolled RETURNING event_id`,
          [account, principalId, passwordRecord, randomUUID(), requestId],
        );
        if (result.rows.length !== 1) throw unavailable();
      } catch {
        try {
          await client.query(
            `INSERT INTO management_auth_audit(request_id,operation,outcome,principal_id) SELECT $1,'enroll','denied',NULL WHERE ${durableAudit}`,
            [requestId],
          );
        } catch {
          /* A denial never becomes success when its required audit is unavailable. */
        }
        throw unavailable();
      }
    },
    async audit(
      operation: ManagementAuthOperation,
      outcome: ManagementAuthOutcome,
      principalId: string | null,
      requestId: string,
      policyVersions: readonly PolicyVersion[] | null = null,
    ): Promise<void> {
      if (!identifier(requestId) || (principalId !== null && !identifier(principalId)))
        throw unavailable();
      try {
        const result = await client.query(
          `INSERT INTO management_auth_audit(request_id,operation,outcome,principal_id,policy_versions) SELECT $1,$2,$3,$4,$5::jsonb WHERE ${durableAudit} RETURNING event_id`,
          [
            requestId,
            operation,
            outcome,
            principalId,
            policyVersions === null
              ? null
              : JSON.stringify(policyVersions.map(({ id, version }) => ({ id, version }))),
          ],
        );
        if (result.rows.length !== 1) throw unavailable();
      } catch {
        throw unavailable();
      }
    },
  };
}
