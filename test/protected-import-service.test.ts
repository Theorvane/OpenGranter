import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureProtectedHandoff } from '../src/configuration/protected-import-manifest.ts';
import {
  createProtectedImportService,
  type ProtectedImportStore,
  type ProtectedImportTransaction,
  type StoredProtectedImport,
} from '../src/configuration/protected-import-service.ts';
import { canonical } from '../src/gateway/owned-runtime-approval.ts';
import { byteDigest, encodeHandoff, syntheticHandoff } from './fixtures/protected-handoff.ts';

function fixture() {
  const batches: StoredProtectedImport[] = [];
  const audit: unknown[] = [];
  let failAudit = false;
  let reads = 0;
  let secretReads = 0;
  let denied = false;
  const store: ProtectedImportStore = {
    async transaction<T>(callback: (tx: ProtectedImportTransaction) => Promise<T>) {
      const next = [...batches];
      const events: unknown[] = [];
      const result = await callback({
        get: async (namespace, snapshotId, generation) =>
          next.find(
            (batch) =>
              batch.namespace === namespace &&
              batch.handoff.manifest.snapshotId === snapshotId &&
              batch.handoff.manifest.exportGeneration === generation,
          ),
        latestGeneration: async (namespace, snapshotId) =>
          Math.max(
            0,
            ...next
              .filter(
                (batch) =>
                  batch.namespace === namespace && batch.handoff.manifest.snapshotId === snapshotId,
              )
              .map((batch) => batch.handoff.manifest.exportGeneration),
          ),
        currentRows: async (namespace) => {
          const current = new Map<string, StoredProtectedImport['handoff']['rows'][number]>();
          for (const batch of next.filter(
            (batch) => batch.namespace === namespace && batch.state === 'applied',
          ))
            for (const row of batch.handoff.rows)
              current.set(JSON.stringify([row.sourceKind, row.sourceId]), row);
          return [...current.values()];
        },
        put: async (batch) => {
          next.push(batch);
        },
        markRolledBack: async (namespace, snapshotId, generation) => {
          const i = next.findIndex(
            (batch) =>
              batch.namespace === namespace &&
              batch.handoff.manifest.snapshotId === snapshotId &&
              batch.handoff.manifest.exportGeneration === generation,
          );
          const batch = next[i];
          if (batch === undefined) throw new Error('synthetic batch is absent');
          next[i] = { ...batch, state: 'rolled-back' };
        },
        audit: async (event) => {
          if (failAudit) throw new Error('synthetic-sensitive-store-error');
          events.push(event);
        },
      });
      batches.splice(0, batches.length, ...next);
      audit.push(...events);
      return result;
    },
  };
  let handoff = captureProtectedHandoff(syntheticHandoff());
  const service = createProtectedImportService({
    namespace: 'synthetic-source',
    store,
    now: () => 42,
    resolvePrincipal: async () => ({
      id: 'synthetic-operator',
      active: true,
      policyVersions: [{ id: 'synthetic-policy', version: 'v1' }],
      statements: [
        {
          effect: 'Allow',
          actions: ['routing:WriteConfiguration', 'routing:ImportConfiguration'],
          resources: ['routing-configuration:organization'],
        },
        ...(denied ? [{ effect: 'Deny' as const, actions: ['*'], resources: ['*'] }] : []),
      ],
    }),
    loadHandoff: async () => {
      reads++;
      return handoff;
    },
    verifyCredentialReference: async () => {
      secretReads++;
      return true;
    },
  });
  const input = {
    requestId: 'synthetic-request',
    confirmation: {
      snapshotId: handoff.manifest.snapshotId,
      generation: handoff.manifest.exportGeneration,
      manifestDigest: handoff.manifestDigest,
    },
  };
  return {
    service,
    setHandoff: (value: typeof handoff) => {
      handoff = value;
    },
    batches,
    audit,
    input,
    setDenied: () => {
      denied = true;
    },
    failAudit: () => {
      failAudit = true;
    },
    counts: () => ({ reads, secretReads }),
  };
}

test('dry-run audits metadata, applies only explicitly, replays idempotently, rollback retains inert evidence', async () => {
  const f = fixture();
  const signal = new AbortController().signal;
  assert.equal(
    (await f.service.execute({ operation: 'dry-run', requestId: 'dry' }, signal)).outcome,
    'planned',
  );
  assert.equal(f.batches.length, 0);
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'apply' }, signal)).outcome,
    'applied',
  );
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'apply' }, signal)).outcome,
    'existing',
  );
  assert.equal(f.batches.length, 1);
  const applied = f.batches[0];
  assert.ok(applied);
  assert.equal(
    applied.handoff.rows.every((row) => row.effectiveEnabled === false),
    true,
  );
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'rollback' }, signal)).outcome,
    'rolled-back',
  );
  assert.equal(f.batches[0]?.state, 'rolled-back');
  assert.equal(JSON.stringify(f.audit).includes('secret:synthetic-1'), false);
  assert.equal(JSON.stringify(f.audit).includes('source-value:'), false);
  assert.equal(JSON.stringify(f.batches).includes('synthetic-only'), false);
});

test('explicit Deny is checked before reading protected handoff or credentials', async () => {
  const f = fixture();
  f.setDenied();
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'apply' }, new AbortController().signal))
      .status,
    403,
  );
  assert.deepEqual(f.counts(), { reads: 0, secretReads: 0 });
  assert.equal(f.batches.length, 0);
  assert.equal(f.audit.length, 1);
});

test('missing explicit confirmation, cancellation and failed audit cannot apply', async () => {
  const f = fixture();
  assert.equal(
    (
      await f.service.execute(
        { operation: 'apply', requestId: 'no-confirmation' },
        new AbortController().signal,
      )
    ).status,
    409,
  );
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'apply' }, AbortSignal.abort())).status,
    503,
  );
  f.failAudit();
  const result = await f.service.execute(
    { ...f.input, operation: 'apply' },
    new AbortController().signal,
  );
  assert.equal(result.status, 503);
  assert.equal(f.batches.length, 0);
  assert.equal(JSON.stringify(result).includes('synthetic-sensitive'), false);
});

test('metadata audit records resolved policy versions without source values', async () => {
  const f = fixture();
  await f.service.execute({ ...f.input, operation: 'apply' }, new AbortController().signal);
  assert.deepEqual((f.audit[0] as Record<string, unknown>).policyVersions, [
    { id: 'synthetic-policy', version: 'v1' },
  ]);
});

test('same-generation collisions deny; changed rows require exact explicit reconciliation in a retained new generation', async () => {
  const f = fixture();
  const signal = new AbortController().signal;
  assert.equal(
    (await f.service.execute({ ...f.input, operation: 'apply' }, signal)).outcome,
    'applied',
  );
  const original = f.batches[0]?.handoff.rows[0];
  assert.ok(original);
  const envelope = JSON.parse(syntheticHandoff().rowsBytes.toString('utf8'));
  envelope.rows[0].disposition = 'synthetic-new-observation';
  const { sourceRowDigest: _, credentialRef, ...row } = envelope.rows[0];
  envelope.rows[0].sourceRowDigest = byteDigest(
    Buffer.from(canonical({ ...row, secretRef: credentialRef })),
  );
  let changed = captureProtectedHandoff(encodeHandoff(envelope));
  f.setHandoff(changed);
  const confirmation = () => ({
    snapshotId: changed.manifest.snapshotId,
    generation: changed.manifest.exportGeneration,
    manifestDigest: changed.manifestDigest,
  });
  assert.equal(
    (
      await f.service.execute(
        { operation: 'apply', requestId: 'collision', confirmation: confirmation() },
        signal,
      )
    ).status,
    409,
  );
  envelope.exportGeneration = 2;
  changed = captureProtectedHandoff(encodeHandoff(envelope));
  f.setHandoff(changed);
  const planned = await f.service.execute(
    { operation: 'dry-run', requestId: 'plan-reconciliation' },
    signal,
  );
  assert.equal(planned.outcome, 'planned');
  assert.deepEqual(planned.reconciliationRequired, [
    {
      sourceKind: original.sourceKind,
      sourceId: original.sourceId,
      previousDigest: original.sourceRowDigest,
    },
  ]);
  assert.equal(
    (
      await f.service.execute(
        { operation: 'apply', requestId: 'needs-reconciliation', confirmation: confirmation() },
        signal,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.service.execute(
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
        signal,
      )
    ).outcome,
    'applied',
  );
  assert.equal(f.batches.length, 2);
  assert.equal(f.batches[0]?.handoff.rows[0]?.sourceRowDigest, original.sourceRowDigest);
  assert.notEqual(f.batches[1]?.handoff.rows[0]?.sourceRowDigest, original.sourceRowDigest);
});
