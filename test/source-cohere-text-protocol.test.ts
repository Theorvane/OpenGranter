import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureCohereSourceEvidence,
  captureCohereTextRequest,
  decodeCohereTextResponse,
} from '../src/providers/source-cohere-text-protocol.ts';

const bytes = readFileSync(
  new URL('./fixtures/freellmapi-cohere/contract.sanitized.json.txt', import.meta.url),
);
const source = JSON.parse(bytes.toString('utf8'));
const profile = {
  version: 'source-cohere-text-v1',
  sourceModelRef: 'models-20',
  clientModelAlias: 'cohere-proposal-v1',
  bounds: {
    maxInputBytes: 8192,
    maxWireBytes: 8192,
    maxResponseBytes: 16384,
    maxProjectionBytes: 8192,
    maxMessages: 8,
    maxTextBytes: 4096,
    maxTextCharacters: 2048,
    maxOutputTokens: 128,
    maxReportedTokens: 8192,
  },
};
const body = {
  model: profile.clientModelAlias,
  messages: [{ role: 'user', content: 'Synthetic text' }],
  max_tokens: 64,
  temperature: 0,
  top_p: 1,
  stop: ['END'],
};
function response(model: string, usage?: unknown) {
  return Buffer.from(
    JSON.stringify({
      id: 'synthetic-completion',
      object: 'chat.completion',
      created: 1,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Synthetic answer' },
          finish_reason: 'stop',
        },
      ],
      ...(usage === undefined ? {} : { usage }),
    }),
  );
}

test('all26 source rows preserve namespace, NULL keys, disabled embedding and empty-versus-absent scopes', () => {
  const evidence = captureCohereSourceEvidence(bytes);
  assert.equal(evidence.models.length, 26);
  assert.equal(evidence.models.filter((row) => row.modality === 'chat').length, 17);
  assert.ok(evidence.models.every((row) => row.keyRow === null));
  assert.equal(
    evidence.models.find((row) => row.rowRef === 'embedding_models-12')?.sourceEnabled,
    false,
  );
  assert.equal(evidence.models.find((row) => row.rowRef === 'models-20')?.endpointScope, '');
  assert.equal(
    evidence.models.find((row) => row.rowRef === 'embedding_models-12')?.endpointScopeSource,
    'column-absent',
  );
  assert.equal(evidence.credential.destinationEnabled, false);
});

test('17 exact historical chat identities frame and decode native nonstream text without implicit alias/model substitution', () => {
  const evidence = captureCohereSourceEvidence(bytes);
  for (const row of source.models.filter((row: { modality: string }) => row.modality === 'chat')) {
    const capture = captureCohereTextRequest(
      evidence,
      { ...profile, sourceModelRef: row.rowRef },
      body,
    );
    assert.deepEqual(JSON.parse(capture.wire), { ...body, model: row.sourceModelId });
    assert.equal(capture.target.origin, 'https://api.cohere.ai');
    assert.equal(capture.target.path, '/compatibility/v1/chat/completions');
    const result = decodeCohereTextResponse(capture, response(row.sourceModelId));
    assert.equal(result.modelId, row.sourceModelId);
    assert.equal(result.clientModelAlias, body.model);
    assert.equal(result.content, 'Synthetic answer');
    assert.deepEqual(result.usage, { kind: 'unknown' });
  }
});

test('native missing, partial, and reported numeric zero counts remain distinct observations without money', () => {
  const capture = captureCohereTextRequest(captureCohereSourceEvidence(bytes), profile, body);
  assert.deepEqual(
    decodeCohereTextResponse(capture, response('command-r-plus-08-2024', { total_tokens: 4 }))
      .usage,
    { kind: 'observed', totalTokens: 4 },
  );
  assert.deepEqual(
    decodeCohereTextResponse(
      capture,
      response('command-r-plus-08-2024', {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      }),
    ).usage,
    { kind: 'observed', inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  );
});

const evidence = captureCohereSourceEvidence(bytes);
function invalid(operation: () => unknown) {
  assert.throws(operation, {
    name: 'InvalidCohereTextProtocol',
    message: 'Invalid Cohere text protocol',
  });
}
function bound(overrides = {}) {
  return captureCohereTextRequest(evidence, { ...profile, ...overrides }, body);
}
function native(overrides: Record<string, unknown>) {
  return Buffer.from(
    JSON.stringify({ ...JSON.parse(response('command-r-plus-08-2024').toString()), ...overrides }),
  );
}

test('source data never authorizes a cloned evidence context or nonchat/disabled row', () => {
  invalid(() => captureCohereTextRequest({ ...evidence }, profile, body));
  const mutated = Buffer.from(bytes);
  mutated[0] = 32;
  invalid(() => captureCohereSourceEvidence(mutated));
  for (const sourceModelRef of [
    'embedding_models-12',
    'embedding_models-24',
    'media_models-38',
    'models-999999',
  ])
    invalid(() => bound({ sourceModelRef }));
  assert.ok(Object.isFrozen(evidence.models[0]));
});

test('unsupported caller intent, absent output bound and routing overrides deny without dropping fields', () => {
  for (const extra of [
    { stream: true },
    { tools: [] },
    { tool_choice: 'none' },
    { top_k: 1 },
    { headers: { Authorization: 'synthetic' } },
    { base_url: 'https://example.invalid' },
    { max_tokens: 129 },
    { model: 'command-r-plus-08-2024' },
    {
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: 'https://example.invalid' } }],
        },
      ],
    },
  ])
    invalid(() => captureCohereTextRequest(evidence, profile, { ...body, ...extra }));
  const { max_tokens: _ignored, ...missing } = body;
  invalid(() => captureCohereTextRequest(evidence, profile, missing));
});

test('identity, tool completions, multiple choices, truncation, raw errors and malformed usage fail safely', () => {
  const captured = bound();
  for (const data of [
    { model: 'another-model' },
    { error: { message: 'synthetic private provider body' } },
    { choices: [] },
    {
      choices: [
        JSON.parse(response('command-r-plus-08-2024').toString()).choices[0],
        JSON.parse(response('command-r-plus-08-2024').toString()).choices[0],
      ],
    },
    {
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'x', tool_calls: [] },
          finish_reason: 'stop',
        },
      ],
    },
    { choices: [{ index: 0, message: { role: 'assistant', content: 'x' }, finish_reason: null }] },
  ])
    invalid(() => decodeCohereTextResponse(captured, native(data)));
  for (const usage of [
    { prompt_tokens: -1 },
    { completion_tokens: 65 },
    { total_tokens: '4' },
    { prompt_tokens: 5, completion_tokens: 3, total_tokens: 7 },
    { prompt_tokens: 8, total_tokens: 4 },
    { prompt_tokens: 8193 },
    { completion_tokens: 1.5 },
  ])
    invalid(() => decodeCohereTextResponse(captured, response('command-r-plus-08-2024', usage)));
  invalid(() => decodeCohereTextResponse(captured, Buffer.from([255])));
  invalid(() =>
    decodeCohereTextResponse(captured, response('command-r-plus-08-2024').subarray(0, 8)),
  );
});

test('request/response text and serialized byte caps enforce exact independent boundaries', () => {
  const valid = bound(),
    payload = response('command-r-plus-08-2024');
  for (const [field, limit] of [
    ['maxInputBytes', 1],
    ['maxWireBytes', Buffer.byteLength(valid.wire) - 1],
    ['maxTextBytes', 1],
    ['maxTextCharacters', 1],
  ] as const)
    invalid(() => bound({ bounds: { ...profile.bounds, [field]: limit } }));
  invalid(() =>
    captureCohereTextRequest(
      evidence,
      { ...profile, bounds: { ...profile.bounds, maxMessages: 1 } },
      { ...body, messages: [...body.messages, ...body.messages] },
    ),
  );
  for (const [field, limit] of [
    ['maxResponseBytes', payload.length - 1],
    ['maxProjectionBytes', 1],
  ] as const)
    invalid(() =>
      decodeCohereTextResponse(bound({ bounds: { ...profile.bounds, [field]: limit } }), payload),
    );
  invalid(() =>
    decodeCohereTextResponse(
      valid,
      native({
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'x'.repeat(2049) },
            finish_reason: 'stop',
          },
        ],
      }),
    ),
  );
});

test('full request/profile capture is immutable and cannot be deserialized into a parsing capability', () => {
  const proposal = structuredClone(profile),
    request = structuredClone(body);
  const captured = captureCohereTextRequest(evidence, proposal, request);
  proposal.bounds.maxOutputTokens = 1;
  const firstMessage = request.messages[0];
  assert.ok(firstMessage);
  firstMessage.content = 'Changed';
  assert.equal(captured.body.messages[0]?.content, 'Synthetic text');
  assert.ok(Object.isFrozen(captured.body.messages));
  assert.ok(Object.isFrozen(captured.target.headerNames));
  const payload = response('command-r-plus-08-2024');
  invalid(() => decodeCohereTextResponse({ ...captured }, payload));
  invalid(() => decodeCohereTextResponse(JSON.parse(JSON.stringify(captured)), payload));
  assert.ok(Object.isFrozen(decodeCohereTextResponse(captured, payload)));
});

test('UTF-8 bytes and UTF-16 units differ and invalid scalar strings never enter native messages or stops', () => {
  const request = { ...body, messages: [{ role: 'user', content: '😀' }] };
  for (const bounds of [
    { ...profile.bounds, maxTextBytes: 3 },
    { ...profile.bounds, maxTextCharacters: 1 },
  ])
    invalid(() => captureCohereTextRequest(evidence, { ...profile, bounds }, request));
  assert.equal(
    captureCohereTextRequest(
      evidence,
      { ...profile, bounds: { ...profile.bounds, maxTextBytes: 4, maxTextCharacters: 2 } },
      request,
    ).body.messages[0]?.content,
    '😀',
  );
  invalid(() => captureCohereTextRequest(evidence, profile, { ...body, stop: '\ud800' }));
  invalid(() =>
    captureCohereTextRequest(evidence, profile, {
      ...body,
      messages: [{ role: 'user', content: '\udfff' }],
    }),
  );
});

test('all normalized options and exact proposed bounds enter separate request and profile fingerprints', () => {
  const original = bound();
  const changed = captureCohereTextRequest(evidence, profile, { ...body, temperature: 1 });
  assert.notEqual(original.requestDigest, changed.requestDigest);
  assert.notEqual(original.wireDigest, changed.wireDigest);
  assert.notEqual(
    original.profileFingerprint,
    bound({ bounds: { ...profile.bounds, maxOutputTokens: 127 } }).profileFingerprint,
  );
});

test('caller accessors are rejected without invocation and unknown native usage details create no fabricated counts', () => {
  let accessed = 0;
  invalid(() =>
    captureCohereTextRequest(evidence, profile, {
      ...body,
      get privateOverride() {
        accessed++;
        return 'synthetic';
      },
    }),
  );
  assert.equal(accessed, 0);
  const captured = bound();
  assert.deepEqual(
    decodeCohereTextResponse(
      captured,
      response('command-r-plus-08-2024', { prompt_tokens_details: { cached_tokens: 10 } }),
    ).usage,
    { kind: 'unknown' },
  );
});
