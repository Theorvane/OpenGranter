import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function fixture(name: string, hash: string) {
  const bytes = readFileSync(
    new URL(`./fixtures/freellmapi-family/${name}.sanitized.json.txt`, import.meta.url),
  );
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  return JSON.parse(bytes.toString('utf8'));
}

test('pinned source-family evidence preserves all68 source identities and inactive flags independently of adapter compatibility', () => {
  const inventory = fixture(
    'family-inventory',
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  );
  assert.equal(inventory.rows.length, 68);
  assert.equal(new Set(inventory.rows.map((row: { rowRef: string }) => row.rowRef)).size, 68);
  assert.equal(new Set(inventory.rows.map((row: { sourceId: string }) => row.sourceId)).size, 68);
  assert.equal(new Set(inventory.rows.map((row: { platform: string }) => row.platform)).size, 63);
  assert.equal(
    inventory.rows.filter((row: { sourceEnabled: boolean }) => row.sourceEnabled).length,
    67,
  );
  assert.equal(
    inventory.rows.filter((row: { customIdentity: unknown }) => row.customIdentity !== null).length,
    6,
  );
  assert.equal(
    inventory.rows.every((row: { effectiveEnabled: boolean }) => row.effectiveEnabled === false),
    true,
  );
  assert.equal(
    inventory.rows.filter(
      (row: { sourceFamily: string }) => row.sourceFamily === 'openai-compatible',
    ).length,
    45,
  );
  assert.equal(
    new Set(inventory.rows.map((row: { sourceFamily: string }) => row.sourceFamily)).size,
    15,
  );
  assert.deepEqual(inventory.priorityEvidence, {
    fallbackRows: 691,
    profileModelRows: 691,
    sourceRequests: 5229,
    requestAttempts: 5234,
  });
  assert.equal(
    inventory.sourceRows.models +
      inventory.sourceRows.embedding_models +
      inventory.sourceRows.media_models,
    785,
  );
  assert.equal(inventory.runtimePublished, false);
  assert.equal(inventory.healthApproval, false);
  // Producer dispositions classify existing fixed adapter families, never actual grants or healthy credentials.
  assert.equal(inventory.effectiveEnabled, 0);
});

test('source manifest pins original/export differences and retained MIT license without executing source', () => {
  const manifest = fixture(
    'manifest',
    '8ba457373ab307368e035df68b7a542f570485361e327cd833243810096fdf5a',
  );
  assert.equal(manifest.sourceRevision, 'cd65d6485788dfc7828f06c1147cdea207b28322');
  assert.equal(manifest.files.length, 94);
  assert.equal(manifest.actualConfigExported, false);
  assert.equal(
    manifest.files.filter(
      (file: { privateExampleRedacted: boolean }) => file.privateExampleRedacted,
    ).length,
    3,
  );
  for (const file of manifest.files) {
    assert.match(file.exportSha256, /^[a-f0-9]{64}$/u);
    if (!file.privateExampleRedacted) assert.equal(file.exportSha256, file.sourceSha256);
  }
  const license = readFileSync(new URL('../licenses/FreeLLMAPI-MIT.txt', import.meta.url));
  const expected = manifest.files.find((file: { path: string }) => file.path === 'LICENSE');
  assert.equal(createHash('sha256').update(license).digest('hex'), expected.exportSha256);
});
