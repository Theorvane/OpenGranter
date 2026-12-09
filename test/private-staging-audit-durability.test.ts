import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPrivateStagingDurableClient,
  privateStagingAuditDurabilitySql,
  verifyPrivateStagingAuditDurability,
} from '../src/gateway/private-staging-audit-durability.ts';
import type { PostgresConnection } from '../src/storage/postgres-connection.ts';
import type { MigrationTransaction } from '../src/storage/postgres-migrations.ts';

test('audit durability rejects missing, false and malformed effective attestations', async () => {
  for (const rows of [
    [],
    [{ allowed: false }],
    [{ allowed: 'true' }],
    [{ allowed: true }, { allowed: true }],
  ])
    await assert.rejects(
      verifyPrivateStagingAuditDurability({ query: async () => ({ rows }) }),
      /Private staging audit unavailable/u,
    );
});
test('each fresh lease is checked before work and before awaited commit; unsafe or failed commits release no result', async () => {
  const events: string[] = [];
  let allowed = true,
    failCommit = false,
    changeAfter = false;
  const connection = {
    query: async () => {
      throw Error('No unleased query');
    },
    close: async () => {},
    transaction: async <T>(work: (tx: MigrationTransaction) => Promise<T>) => {
      events.push('lease');
      const result = await work({
        exec: async () => {
          throw Error('No raw exec');
        },
        query: async (sql) => {
          if (sql === privateStagingAuditDurabilitySql) {
            events.push('check');
            return { rows: [{ allowed }] };
          }
          events.push('statement');
          if (changeAfter) allowed = false;
          return { rows: [{ event_id: '1' }] };
        },
      });
      events.push('commit');
      if (failCommit) throw Error('sensitive-driver');
      return result;
    },
  } as PostgresConnection;
  const client = createPrivateStagingDurableClient(connection);
  assert.deepEqual(await client.query('synthetic statement', []), { rows: [{ event_id: '1' }] });
  assert.deepEqual(events, ['lease', 'check', 'statement', 'check', 'commit']);
  events.length = 0;
  allowed = false;
  await assert.rejects(
    client.query('synthetic statement', []),
    /Private staging audit unavailable/u,
  );
  assert.deepEqual(events, ['lease', 'check']);
  allowed = true;
  changeAfter = true;
  events.length = 0;
  await assert.rejects(client.query('synthetic statement', []));
  assert.ok(!events.includes('commit'));
  allowed = true;
  changeAfter = false;
  failCommit = true;
  await assert.rejects(
    client.query('synthetic statement', []),
    /^Error: Private staging audit unavailable$/u,
  );
});
