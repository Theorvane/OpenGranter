import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureProtectedHandoff } from '../src/configuration/protected-import-manifest.ts';
import { canonical } from '../src/gateway/owned-runtime-approval.ts';
import {
  byteDigest,
  completeSyntheticHandoff,
  encodeHandoff,
  syntheticHandoff,
} from './fixtures/protected-handoff.ts';

test('capture exact HANDOFFv1 bytes and original canonical row evidence separately', () => {
  const input = syntheticHandoff();
  const captured = captureProtectedHandoff(input);
  assert.equal(captured.rows.length, 3);
  assert.equal(
    captured.rows.every((row) => row.effectiveEnabled === false),
    true,
  );
  assert.equal(captured.rows[1]!.metadata.endpoint_scope, '');
  assert.equal(captured.rows[1]!.metadata.context_window, null);
  assert.equal(captured.rows[0]!.metadata.customIdentity, 'synthetic-custom-1');
  assert.equal(captured.manifest.rowsFileDigest, byteDigest(input.rowsBytes));
  assert.equal('registry' in captured, false);
  input.rowsBytes.fill(0);
  assert.equal(captured.rows[0]!.sourceId, '1');
  assert.equal(Object.isFrozen(captured.rows[0]!.metadata), true);
});

for (const scenario of [
  'manifest-pin',
  'rows-bytes',
  'original-row-hash',
  'enabled',
  'count',
  'duplicate',
  'revision',
  'reference',
  'credential-leak',
  'source-value-pair',
]) {
  test(`HANDOFFv1 fails closed: ${scenario}`, () => {
    let input = syntheticHandoff();
    const envelope = JSON.parse(input.rowsBytes.toString('utf8'));
    switch (scenario) {
      case 'manifest-pin':
        input.expectedManifestDigest = '0'.repeat(64);
        break;
      case 'rows-bytes':
        input.rowsBytes[0] = 0;
        break;
      case 'original-row-hash':
        envelope.rows[0].sourceRowDigest = '0'.repeat(64);
        input = encodeHandoff(envelope);
        break;
      case 'enabled':
        envelope.rows[0].effectiveEnabled = true;
        input = encodeHandoff(envelope);
        break;
      case 'duplicate':
        envelope.rows.push(envelope.rows[0]);
        input = encodeHandoff(envelope);
        break;
      case 'revision':
        envelope.rows[0].sourceRevision = 'bad';
        input = encodeHandoff(envelope);
        break;
      case 'reference':
        envelope.rows[1].metadata.key_id = 999;
        {
          const { sourceRowDigest: _, credentialRef, ...original } = envelope.rows[1];
          envelope.rows[1].sourceRowDigest = byteDigest(
            Buffer.from(canonical({ ...original, secretRef: credentialRef })),
          );
        }
        input = encodeHandoff(envelope);
        break;
      case 'credential-leak':
        envelope.rows[0].rawSecret = 'synthetic-sensitive';
        input = encodeHandoff(envelope);
        break;
      case 'source-value-pair':
        envelope.rows[0].sourceValueRef = null;
        input = encodeHandoff(envelope);
        break;
      case 'count': {
        const manifest = JSON.parse(input.manifestBytes.toString('utf8'));
        manifest.rowCount++;
        input.manifestBytes = Buffer.from(JSON.stringify(manifest));
        input.expectedManifestDigest = byteDigest(input.manifestBytes);
        break;
      }
    }
    assert.throws(() => captureProtectedHandoff(input), /Protected import unavailable/u);
  });
}

test('complete invented2801-row inventory preserves68/63/6custom, all models/settings and no enablement', () => {
  const captured = captureProtectedHandoff(completeSyntheticHandoff());
  assert.equal(captured.rows.length, 2801);
  const keys = captured.rows.filter((row) => row.sourceKind === 'api_keys');
  assert.equal(keys.length, 68);
  assert.equal(new Set(keys.map((row) => row.metadata.platform)).size, 63);
  assert.equal(keys.filter((row) => row.metadata.customIdentity !== null).length, 6);
  assert.equal(keys.filter((row) => row.sourceEnabled === true).length, 67);
  assert.equal(captured.manifest.perKindCounts.models, 691);
  assert.equal(captured.manifest.perKindCounts.embedding_models, 37);
  assert.equal(captured.manifest.perKindCounts.media_models, 57);
  assert.equal(captured.manifest.perKindCounts.settings, 19);
  assert.equal(
    captured.rows.every((row) => row.effectiveEnabled === false),
    true,
  );
  assert.equal(JSON.stringify(captured).includes('nested'), false);
});

for (const scenario of [
  'generation',
  'snapshot',
  'value-bytes',
  'value-object-hash',
  'orphan',
  'non-object',
  'wrong-prefix',
  'wrong-source-key',
  'noncanonical-values',
]) {
  test(`strict protected values and handoff binding: ${scenario}`, () => {
    const input = syntheticHandoff();
    const manifest = JSON.parse(input.manifestBytes.toString('utf8'));
    const envelope = JSON.parse(input.rowsBytes.toString('utf8'));
    const values = JSON.parse(input.valuesBytes.toString('utf8'));
    if (scenario === 'generation') input.expectedGeneration++;
    else if (scenario === 'snapshot') input.expectedSnapshotId = 'other-synthetic-snapshot';
    else if (scenario === 'value-bytes') input.valuesBytes[0] = 0;
    else {
      if (scenario === 'value-object-hash') values['credential-1'].id = 999;
      if (scenario === 'orphan') values['credential-999'] = { synthetic: true };
      if (scenario === 'non-object') values['credential-1'] = 'future-scalar-not-supported';
      if (scenario === 'wrong-prefix' || scenario === 'wrong-source-key') {
        envelope.rows[0].sourceValueRef =
          scenario === 'wrong-prefix' ? 'credential-1' : 'source-value:credential-2';
        const { sourceRowDigest: _, credentialRef, ...original } = envelope.rows[0];
        envelope.rows[0].sourceRowDigest = byteDigest(
          Buffer.from(canonical({ ...original, secretRef: credentialRef })),
        );
      }
      input.rowsBytes = Buffer.from(JSON.stringify(envelope));
      input.valuesBytes = Buffer.from(
        scenario === 'noncanonical-values' ? `${canonical(values)}\n` : canonical(values),
      );
      manifest.rowsFileDigest = byteDigest(input.rowsBytes);
      manifest.sourceValuesDigest = byteDigest(input.valuesBytes);
      input.manifestBytes = Buffer.from(JSON.stringify(manifest));
      input.expectedManifestDigest = byteDigest(input.manifestBytes);
    }
    assert.throws(() => captureProtectedHandoff(input), /Protected import unavailable/u);
  });
}

test('source canonical object example matches the exporter contract, preserving nested null/empty', () => {
  assert.equal(
    byteDigest(Buffer.from(canonical({ a: null, n: 7, nested: { a: 'sample', b: false }, z: '' }))),
    '034900c3df9b7c85d9cbc1c006adbf321d0b6746b2548e522acbf1bf7c226423',
  );
});

for (const sourceKind of [
  'fallback_config',
  'profile_models',
  'quirk_targets',
  'key_monthly_usage',
]) {
  test(`required source relationship cannot become an unbound null: ${sourceKind}`, () => {
    const input = completeSyntheticHandoff();
    const envelope = JSON.parse(input.rowsBytes.toString('utf8'));
    const row = envelope.rows.find(
      (entry: { sourceKind: string }) => entry.sourceKind === sourceKind,
    );
    const field =
      sourceKind === 'quirk_targets'
        ? 'quirk_id'
        : sourceKind === 'key_monthly_usage'
          ? 'key_id'
          : 'model_db_id';
    row.metadata[field] = null;
    const { sourceRowDigest: _, credentialRef, ...original } = row;
    row.sourceRowDigest = byteDigest(
      Buffer.from(canonical({ ...original, secretRef: credentialRef })),
    );
    assert.throws(
      () =>
        captureProtectedHandoff(
          encodeHandoff(envelope, JSON.parse(input.valuesBytes.toString('utf8'))),
        ),
      /Protected import unavailable/u,
    );
  });
}
