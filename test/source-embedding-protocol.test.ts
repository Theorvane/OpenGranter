import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureSourceEmbeddingLedger,
  captureSourceEmbeddingRequest,
  decodeSourceEmbeddingResponse,
} from '../src/providers/source-embedding-protocol.ts';

const bytes = readFileSync(
  new URL('./fixtures/freellmapi-embedding/rows.sanitized.json.txt', import.meta.url),
);
const bounds = {
  maxInputBytes: 8192,
  maxWireBytes: 8192,
  maxResponseBytes: 262144,
  maxInputs: 8,
  maxVectorValues: 32768,
};
const profile = {
  version: 'source-embedding-protocol-v1',
  sourceId: '19',
  clientModelAlias: 'embedding-proposal-v1',
  bounds,
};
const input = { model: profile.clientModelAlias, input: ['Synthetic embedding input'] };

test('exact source37-row ledger preserves namespace crosswalk, dimensions, integer flags and NULL key selection without grants', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  assert.equal(ledger.rows.length, 37);
  assert.equal(new Set(ledger.rows.map((row) => row.sourceId)).size, 37);
  assert.equal(ledger.rows.filter((row) => row.enabled === 1).length, 36);
  assert.equal(
    ledger.rows.every((row) => row.keyRowRefOrNull === null && row.destinationRouteReady === false),
    true,
  );
  for (const row of ledger.rows) {
    assert.equal(row.rowRef, `embedding-row-${row.sourceId}`);
    assert.equal(row.matrixRowRef, `embedding_models-${row.sourceId}`);
  }
  assert.equal(Object.isFrozen(ledger.rows), true);
});

test('source NVIDIA query framing and2048-dimensional response roundtrip are runnable without transport', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  const capture = captureSourceEmbeddingRequest(ledger, profile, input);
  assert.deepEqual(JSON.parse(capture.wire), {
    model: 'nvidia/nemotron-3-embed-1b',
    input: input.input,
    input_type: 'query',
  });
  const response = {
    model: 'nvidia/nemotron-3-embed-1b',
    data: [{ index: 0, embedding: Array(2048).fill(0.25) }],
    usage: { prompt_tokens: 2 },
  };
  const result = decodeSourceEmbeddingResponse(capture, Buffer.from(JSON.stringify(response)));
  assert.equal(result.family, 'nemotron-3-embed-1b');
  assert.equal(result.dimensions, 2048);
  assert.equal(result.vectors[0]?.length, 2048);
  assert.deepEqual(result.usage, { inputTokens: 2, observation: 'openai-usage' });
  assert.equal(result.modelScopeEvidence, 'response-model-checked');
});

test('source native Cohere framing and384-dimensional response keep absent usage unknown and request-bound model evidence', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  const capture = captureSourceEmbeddingRequest(ledger, { ...profile, sourceId: '25' }, input);
  assert.deepEqual(JSON.parse(capture.wire), {
    model: 'embed-english-light-v3.0',
    texts: input.input,
    input_type: 'search_document',
    embedding_types: ['float'],
  });
  const result = decodeSourceEmbeddingResponse(
    capture,
    Buffer.from(JSON.stringify({ embeddings: { float: [Array(384).fill(0.25)] } })),
  );
  assert.equal(result.dimensions, 384);
  assert.equal(result.usage, undefined);
  assert.equal(result.modelScopeEvidence, 'request-bound-native-protocol');
});

test('source ledger corruption, fake handles, disabled rows and cross-space or arbitrary request overrides cannot produce protocol captures', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  assert.throws(() =>
    captureSourceEmbeddingLedger(Buffer.from(bytes.toString().replace('768', '769'))),
  );
  assert.throws(() =>
    captureSourceEmbeddingRequest(JSON.parse(JSON.stringify(ledger)), profile, input),
  );
  assert.throws(() => captureSourceEmbeddingRequest(ledger, { ...profile, sourceId: '12' }, input));
  assert.throws(() =>
    captureSourceEmbeddingRequest(ledger, { ...profile, sourceId: '9999' }, input),
  );
  for (const change of [
    { model: 'auto' },
    { dimensions: 1024 },
    { url: 'https://caller.example' },
    { encoding_format: 'base64' },
    { input: [1, 2] },
    { input: [] },
  ])
    assert.throws(() => captureSourceEmbeddingRequest(ledger, profile, { ...input, ...change }));
});

test('model/index/count/dimension/finiteness failures and malformed errors never leak provider bodies', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  const capture = captureSourceEmbeddingRequest(ledger, profile, input);
  const vector = Array(2048).fill(0.25);
  for (const response of [
    { model: 'other', data: [{ index: 0, embedding: vector }] },
    { model: 'nvidia/nemotron-3-embed-1b', data: [] },
    { model: 'nvidia/nemotron-3-embed-1b', data: [{ index: 1, embedding: vector }] },
    { model: 'nvidia/nemotron-3-embed-1b', data: [{ index: 0, embedding: vector.slice(1) }] },
    {
      model: 'nvidia/nemotron-3-embed-1b',
      data: [{ index: 0, embedding: [null, ...vector.slice(1)] }],
    },
    {
      model: 'nvidia/nemotron-3-embed-1b',
      data: [{ index: 0, embedding: vector }],
      error: 'synthetic-private-provider-body',
    },
  ])
    assert.throws(
      () => decodeSourceEmbeddingResponse(capture, Buffer.from(JSON.stringify(response))),
      (error) => error instanceof Error && error.message === 'Invalid source embedding protocol',
    );
  assert.throws(() => decodeSourceEmbeddingResponse(capture, Buffer.from('{"synthetic-private":')));
  assert.throws(() => decodeSourceEmbeddingResponse({}, Buffer.from('{}')));
});

test('all37 source rows remain exact data while36 enabled historical framing fixtures run with distinct fixed spaces', () => {
  const original = JSON.parse(bytes.toString());
  const ledger = captureSourceEmbeddingLedger(bytes);
  for (const row of ledger.rows) {
    const source = original.rows.find(
      (value: { sourceId: string }) => value.sourceId === row.sourceId,
    );
    const { matrixRowRef: _, ...preserved } = row;
    assert.deepEqual(preserved, source);
    const proposal = { ...profile, sourceId: row.sourceId };
    if (row.enabled === 0) {
      assert.throws(() => captureSourceEmbeddingRequest(ledger, proposal, input));
      continue;
    }
    const capture = captureSourceEmbeddingRequest(ledger, proposal, input);
    const wire = JSON.parse(capture.wire);
    assert.equal(wire.model, row.model_id);
    assert.equal(capture.sourceMaxInputTokens, row.max_input_tokens);
    assert.equal(capture.inputTokenCompliance, 'not-measured');
    if (row.platform === 'cohere') {
      assert.deepEqual(wire.texts, input.input);
      assert.equal(wire.input_type, 'search_document');
      assert.deepEqual(wire.embedding_types, ['float']);
    } else {
      assert.deepEqual(wire.input, input.input);
      assert.equal(wire.input_type, row.platform === 'nvidia' ? 'query' : undefined);
      assert.equal(
        wire.encoding_format,
        ['electronhub', 'inferbase', 'jamai'].includes(row.platform) ? 'float' : undefined,
      );
      assert.equal(wire.type, row.platform === 'jamai' ? 'document' : undefined);
    }
    const vectors = [Array(row.dimensions).fill(0.125)];
    const response =
      row.platform === 'cohere'
        ? { embeddings: { float: vectors }, meta: { billed_units: { input_tokens: 0 } } }
        : {
            model: row.model_id,
            data: [{ index: 0, embedding: vectors[0] }],
            usage: { prompt_tokens: 0, total_tokens: 0 },
          };
    const result = decodeSourceEmbeddingResponse(capture, Buffer.from(JSON.stringify(response)));
    assert.equal(result.family, row.family);
    assert.equal(result.modelId, row.model_id);
    assert.equal(result.dimensions, row.dimensions);
    assert.equal(result.usage?.inputTokens, 0);
    assert.equal(result.vectors[0]?.length, row.dimensions);
    assert.equal(row.keyRowRefOrNull, null);
    assert.equal(row.destinationRouteReady, false);
  }
});

test('all serialized caps and required tight proposal bounds deny without parser maxima becoming defaults', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  for (const field of ['maxInputBytes', 'maxWireBytes', 'maxVectorValues'] as const)
    assert.throws(() =>
      captureSourceEmbeddingRequest(
        ledger,
        { ...profile, bounds: { ...bounds, [field]: 1 } },
        input,
      ),
    );
  assert.throws(() => captureSourceEmbeddingRequest(ledger, { ...profile, bounds: {} }, input));
  assert.throws(() =>
    captureSourceEmbeddingRequest(
      ledger,
      { ...profile, bounds: { ...bounds, maxInputs: 1 } },
      { ...input, input: ['Synthetic one', 'Synthetic two'] },
    ),
  );
  const capture = captureSourceEmbeddingRequest(
    ledger,
    { ...profile, bounds: { ...bounds, maxResponseBytes: 1 } },
    input,
  );
  assert.throws(() => decodeSourceEmbeddingResponse(capture, Buffer.from('{}')));
});

test('vector indexes order inputs exactly, duplicate/missing IDs fail, and total usage never fabricates input tokens', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  const capture = captureSourceEmbeddingRequest(ledger, profile, {
    ...input,
    input: ['Synthetic one', 'Synthetic two'],
  });
  const first = Array(2048).fill(0.125),
    second = Array(2048).fill(0.25);
  const response = {
    model: 'nvidia/nemotron-3-embed-1b',
    data: [
      { index: 1, embedding: second },
      { index: 0, embedding: first },
    ],
    usage: { total_tokens: 3 },
  };
  const result = decodeSourceEmbeddingResponse(capture, Buffer.from(JSON.stringify(response)));
  assert.deepEqual(result.vectors, [first, second]);
  assert.deepEqual(result.usage, { totalTokens: 3, observation: 'openai-usage' });
  assert.equal(result.usage?.inputTokens, undefined);
  assert.throws(() =>
    decodeSourceEmbeddingResponse(
      capture,
      Buffer.from(JSON.stringify({ ...response, data: [response.data[0], response.data[0]] })),
    ),
  );
  assert.throws(() =>
    decodeSourceEmbeddingResponse(
      capture,
      Buffer.from(JSON.stringify({ ...response, usage: { prompt_tokens: -1 } })),
    ),
  );
  assert.throws(() => decodeSourceEmbeddingResponse(capture, new Uint8Array([255, 254])));
});

test('withheld default-family evidence cannot be replaced by minting an auto alias proposal', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  assert.throws(() =>
    captureSourceEmbeddingRequest(
      ledger,
      { ...profile, clientModelAlias: 'auto' },
      { ...input, model: 'auto' },
    ),
  );
});

test('captured source/body/profile ownership stays immutable after external mutation and parser context cannot be deserialized', () => {
  const mutableBytes = Buffer.from(bytes),
    ledger = captureSourceEmbeddingLedger(mutableBytes);
  mutableBytes.fill(0);
  assert.equal(ledger.rows.length, 37);
  const mutableInput = structuredClone(input),
    mutableProfile = structuredClone(profile);
  const capture = captureSourceEmbeddingRequest(ledger, mutableProfile, mutableInput);
  const digest = capture.requestDigest,
    fingerprint = capture.profileFingerprint;
  mutableInput.input[0] = 'Changed';
  mutableProfile.bounds.maxResponseBytes = 1;
  assert.deepEqual(JSON.parse(capture.wire).input, input.input);
  assert.equal(capture.requestDigest, digest);
  assert.equal(capture.profileFingerprint, fingerprint);
  assert.equal(Object.isFrozen(capture.body.input), true);
  const row = ledger.rows[0];
  assert.ok(row);
  assert.equal(Object.isFrozen(row.auth.headerNames), true);
  assert.notEqual(
    captureSourceEmbeddingRequest(
      ledger,
      { ...profile, bounds: { ...bounds, maxResponseBytes: 262143 } },
      input,
    ).profileFingerprint,
    fingerprint,
  );
  assert.notEqual(
    captureSourceEmbeddingRequest(ledger, profile, { ...input, input: ['Changed'] }).requestDigest,
    digest,
  );
  assert.throws(() =>
    decodeSourceEmbeddingResponse(JSON.parse(JSON.stringify(capture)), Buffer.from('{}')),
  );
});

test('missing/partial/zero usage and native model evidence stay explicit; malformed native vectors and token observations fail safely', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  const common = captureSourceEmbeddingRequest(ledger, profile, input);
  const data = [{ index: 0, embedding: Array(2048).fill(0.25) }];
  for (const usage of [undefined, null, {}]) {
    const response = {
      model: 'nvidia/nemotron-3-embed-1b',
      data,
      ...(usage === undefined ? {} : { usage }),
    };
    assert.equal(
      decodeSourceEmbeddingResponse(common, Buffer.from(JSON.stringify(response))).usage,
      undefined,
    );
  }
  assert.throws(() => decodeSourceEmbeddingResponse(common, Buffer.from(JSON.stringify({ data }))));
  const overflow = `{"model":"nvidia/nemotron-3-embed-1b","data":[{"index":0,"embedding":[1e309,${Array(2047).fill('0.25').join(',')}]}]}`;
  assert.throws(() => decodeSourceEmbeddingResponse(common, Buffer.from(overflow)));
  const native = captureSourceEmbeddingRequest(ledger, { ...profile, sourceId: '25' }, input);
  const vector = Array(384).fill(0.25);
  for (const response of [
    { model: 'other', embeddings: { float: [vector] } },
    { embeddings: { float: [] } },
    { embeddings: { float: [vector.slice(1)] } },
    { embeddings: { float: [vector] }, meta: { billed_units: { input_tokens: -1 } } },
  ])
    assert.throws(() =>
      decodeSourceEmbeddingResponse(native, Buffer.from(JSON.stringify(response))),
    );
  const result = decodeSourceEmbeddingResponse(
    native,
    Buffer.from(
      JSON.stringify({
        embeddings: { float: [vector] },
        meta: { billed_units: { input_tokens: 0 } },
      }),
    ),
  );
  assert.deepEqual(result.usage, { inputTokens: 0, observation: 'cohere-meta-billed-units' });
  assert.equal(result.modelScopeEvidence, 'request-bound-native-protocol');
  assert.equal(Object.isFrozen(result.vectors[0]), true);
});

test('explicit matching dimensions retain full caller intent while following only exact source forwarding rules', () => {
  const ledger = captureSourceEmbeddingLedger(bytes);
  for (const row of ledger.rows.filter((value) => value.enabled === 1)) {
    const capture = captureSourceEmbeddingRequest(
      ledger,
      { ...profile, sourceId: row.sourceId },
      { ...input, dimensions: row.dimensions },
    );
    assert.equal(capture.body.dimensions, row.dimensions);
    assert.equal(
      JSON.parse(capture.wire).dimensions,
      ['cloudflare', 'cohere', 'jamai'].includes(row.platform) ? undefined : row.dimensions,
    );
    const without = captureSourceEmbeddingRequest(
      ledger,
      { ...profile, sourceId: row.sourceId },
      input,
    );
    assert.notEqual(capture.requestDigest, without.requestDigest);
  }
});

test('receipt pins exact source module provenance without implying private credential scan access', () => {
  const receipt = JSON.parse(
    readFileSync(
      new URL('./fixtures/freellmapi-embedding/receipt.sanitized.json.txt', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(receipt.rows, 37);
  assert.equal(receipt.sha256, '054770a8c0b72130a0dc143c52f49e3f4e3e1d6f688f965c374b90420f5a8e08');
  assert.equal(receipt.sourceRevision, 'cd65d6485788dfc7828f06c1147cdea207b28322');
  assert.equal(receipt.sourceFiles.length, 6);
  assert.equal(
    receipt.sourceFiles.find(
      (value: { path: string }) => value.path === 'server/src/services/embeddings.ts',
    )?.sha256,
    'ef14c99c4b1491b3561e85c08d54ffc1a41059ee67f498fa42dc37a6f44959fe',
  );
  assert.equal(receipt.databaseReadOnly, true);
  // Producer scan receipt only. This test never reads the protected source or credentials.
  assert.equal(receipt.scan.credentialMatches, 0);
});
