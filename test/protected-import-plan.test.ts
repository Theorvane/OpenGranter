import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureProtectedHandoff } from '../src/configuration/protected-import-manifest.ts';
import { planProtectedImport } from '../src/configuration/protected-import-plan.ts';
import { syntheticHandoff } from './fixtures/protected-handoff.ts';

test('plan actual captured HANDOFF additions, unchanged rows and exact prior-digest reconciliation', () => {
  const handoff = captureProtectedHandoff(syntheticHandoff());
  const first = handoff.rows[0];
  assert.ok(first);
  const empty = planProtectedImport(handoff, []);
  assert.equal(empty.added, 3);
  assert.equal(empty.unchanged, 0);
  assert.deepEqual(empty.reconciliationRequired, []);
  const same = planProtectedImport(handoff, handoff.rows);
  assert.equal(same.added, 0);
  assert.equal(same.unchanged, 3);
  const changed = planProtectedImport(handoff, [{ ...first, sourceRowDigest: '0'.repeat(64) }]);
  assert.equal(changed.added, 2);
  assert.equal(changed.unchanged, 0);
  assert.deepEqual(changed.reconciliationRequired, [
    { sourceKind: first.sourceKind, sourceId: first.sourceId, previousDigest: '0'.repeat(64) },
  ]);
  assert.equal(Object.isFrozen(changed.reconciliationRequired[0]), true);
  assert.equal(JSON.stringify(changed).includes('secret:'), false);
  assert.equal('approval' in changed, false);
});

test('duplicate or invalid persisted source evidence fails closed rather than selecting an arbitrary digest', () => {
  const handoff = captureProtectedHandoff(syntheticHandoff());
  const first = handoff.rows[0];
  assert.ok(first);
  assert.throws(
    () => planProtectedImport(handoff, [first, first]),
    /Protected import unavailable/u,
  );
  assert.throws(
    () => planProtectedImport(handoff, [{ ...first, sourceRowDigest: 'bad' }]),
    /Protected import unavailable/u,
  );
});
