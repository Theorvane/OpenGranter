import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureAIHordeEvidence,
  captureAIHordeTextRequest,
  decodeAIHordeTextResponse,
  InvalidAIHordeTextProtocol,
} from '../src/providers/source-aihorde-text.ts';

const fixture = readFileSync(
  new URL('./fixtures/freellmapi-aihorde/evidence.json.txt', import.meta.url),
);
const evidence = captureAIHordeEvidence(fixture);
const rows = (
  JSON.parse(fixture.toString()) as {
    models: Array<{ rowRef: string; sourceModelId: string | null }>;
  }
).models;
const bounds = {
  maxInputBytes: 8192,
  maxWireBytes: 8192,
  maxResponseBytes: 8192,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxMessages: 8,
  maxMessageBytes: 1024,
  maxHistoryBytes: 4096,
  maxOutputTokens: 128,
  maxStopSequences: 4,
  maxStopBytes: 128,
  maxOutputBytes: 4096,
  maxProjectionBytes: 8192,
};
function profile(sourceModelRef = 'models-161') {
  return {
    version: 'source-aihorde-text-v1',
    sourceModelRef,
    clientModelAlias: 'chosen-horde',
    authProfile: 'registered-bearer-header-names-only',
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-horde',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: 'Synthetic request' },
  ],
  stream: false,
  maxTokens: 16,
  stop: 'END',
};
function native(model: string, usage: unknown = { kudos: 1.25 }) {
  return Buffer.from(
    JSON.stringify({
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Synthetic output' },
          finish_reason: 'stop',
        },
      ],
      usage,
    }),
  );
}
test('31 original rows remain preserved; only30 literal models capture exact proxy request data', () => {
  assert.equal(evidence.rowCount, 31);
  assert.equal(evidence.knownModelCount, 30);
  assert.equal(evidence.credentialRowCount, 68);
  assert.deepEqual(evidence.unknownModelRefs, ['models-363']);
  for (const row of rows) {
    if (row.sourceModelId === null) {
      assert.throws(
        () => captureAIHordeTextRequest(evidence, profile(row.rowRef), input),
        InvalidAIHordeTextProtocol,
      );
      continue;
    }
    const c = captureAIHordeTextRequest(evidence, profile(row.rowRef), input);
    assert.equal(c.sourceModelRef, row.rowRef);
    assert.equal(c.sourceModelId, row.sourceModelId);
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-1');
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(c.finalInferenceProvider, 'unknown-unapproved');
    assert.equal(c.target.origin, 'https://oai.aihorde.net');
    assert.equal(c.target.path, '/v1/chat/completions');
    assert.deepEqual(JSON.parse(c.wire), {
      model: row.sourceModelId,
      messages: input.messages,
      max_tokens: 16,
      stop: ['END'],
    });
  }
});
test('output floor/default and tools/stream intent deny instead of silent source rescues', () => {
  for (const change of [
    { maxTokens: 15 },
    { maxTokens: 0 },
    { maxTokens: 129 },
    { stream: true },
    { tools: [] },
    { tool_choice: 'none' },
    { temperature: 1 },
    { model: 'auto' },
  ]) {
    assert.throws(
      () => captureAIHordeTextRequest(evidence, profile(), { ...input, ...change }),
      InvalidAIHordeTextProtocol,
    );
  }
  const withoutLimit: Record<string, unknown> = { ...input };
  delete withoutLimit.maxTokens;
  assert.throws(
    () => captureAIHordeTextRequest(evidence, profile(), withoutLimit),
    InvalidAIHordeTextProtocol,
  );
  const c = captureAIHordeTextRequest(evidence, profile(), { ...input, stop: [' ', 'END', 'END'] });
  assert.deepEqual(JSON.parse(c.wire).stop, [' ', 'END', 'END']);
});
test('supplied exact-model text and native kudos remain observations, never synthesized tokens or money', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input);
  const r = decodeAIHordeTextResponse(c, native(c.sourceModelId));
  assert.equal(r.content, 'Synthetic output');
  assert.equal(r.nativeUsage.kudos, 1.25);
  assert.equal(r.usage, 'unknown');
  assert.equal(r.tokenCompliance, 'not-measured');
  assert.equal(r.completion, 'not-established');
  assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  assert.throws(
    () => decodeAIHordeTextResponse(c, native('different-model')),
    InvalidAIHordeTextProtocol,
  );
  assert.throws(
    () => decodeAIHordeTextResponse({ ...c }, native(c.sourceModelId)),
    InvalidAIHordeTextProtocol,
  );
});

test('native finish reason arrays are rejected rather than coerced into successful text', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input),
    body = JSON.parse(native(c.sourceModelId).toString());
  body.choices[0].finish_reason = ['stop'];
  assert.throws(
    () => decodeAIHordeTextResponse(c, Buffer.from(JSON.stringify(body))),
    InvalidAIHordeTextProtocol,
  );
});

type NativeChoice = {
  index: unknown;
  message: { role: unknown; content: unknown; [key: string]: unknown };
  finish_reason: unknown;
  [key: string]: unknown;
};
type NativeBody = {
  model?: unknown;
  choices: [NativeChoice, ...NativeChoice[]];
  usage?: unknown;
  [key: string]: unknown;
};
function changed(
  c: ReturnType<typeof captureAIHordeTextRequest>,
  change: (body: NativeBody) => void,
) {
  const body = JSON.parse(native(c.sourceModelId).toString()) as NativeBody;
  change(body);
  return Buffer.from(JSON.stringify(body));
}
test('source namespace evidence is immutable, hash exact and never an approval or anonymous selection', () => {
  assert.throws(
    () => captureAIHordeEvidence(Buffer.concat([fixture, Buffer.from(' ')])),
    InvalidAIHordeTextProtocol,
  );
  assert.throws(
    () => captureAIHordeTextRequest({ ...evidence }, profile(), input),
    InvalidAIHordeTextProtocol,
  );
  assert.throws(
    () => captureAIHordeTextRequest(evidence, profile('credential-row-1'), input),
    InvalidAIHordeTextProtocol,
  );
  assert.throws(
    () => captureAIHordeTextRequest(evidence, { ...profile(), authProfile: 'anonymous' }, input),
    InvalidAIHordeTextProtocol,
  );
  const d = JSON.parse(fixture.toString()) as {
    credentialRows: Array<{
      rowRef: string;
      sourceId: string;
      platform: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: string | null;
    }>;
    models: Array<{
      rowRef: string;
      sourceModelId: string | null;
      keyRow: null;
      sourceEnabled: boolean;
    }>;
  };
  assert.equal(d.credentialRows.length, 68);
  assert.equal(d.credentialRows.filter((x) => x.customIdentity !== null).length, 6);
  assert.equal(d.credentialRows.filter((x) => x.sourceEnabled).length, 67);
  assert.ok(d.credentialRows.every((x) => !x.effectiveEnabled));
  assert.equal(d.credentialRows.find((x) => x.platform === 'aihorde')?.rowRef, 'credential-row-1');
  assert.equal(d.credentialRows.find((x) => x.platform === 'kilo')?.rowRef, 'credential-row-2');
  assert.equal(d.credentialRows.find((x) => x.platform === 'google')?.rowRef, 'credential-row-7');
  assert.ok(d.models.every((x) => x.keyRow === null));
  assert.equal(d.models.find((x) => x.rowRef === 'models-363')?.sourceModelId, null);
});
test('complete history, UTF8 bytes, role and richer option intent are bounded before any wire output', () => {
  for (const change of [
    { model: 'different' },
    { messages: [] },
    { messages: [{ role: 'developer', content: 'text' }] },
    { messages: [{ role: 'user', content: [{ type: 'text', text: 'text' }] }] },
    { messages: [{ role: 'user', content: 'text', name: 'other' }] },
    { messages: [{ role: 'user', content: ' ' }] },
    { messages: [{ role: 'user', content: '\ud800' }] },
    { stop: '' },
    { stop: [] },
    { stop: [1] },
    { parallel_tool_calls: false },
    { headers: { headerNames: ['Authorization'] } },
    { url: 'https://caller.invalid' },
    { response_format: { type: 'json_object' } },
  ])
    assert.throws(
      () => captureAIHordeTextRequest(evidence, profile(), { ...input, ...change }),
      InvalidAIHordeTextProtocol,
    );
  for (const key of ['model', 'messages', 'maxTokens', 'stream']) {
    const body: Record<string, unknown> = { ...input };
    delete body[key];
    assert.throws(
      () => captureAIHordeTextRequest(evidence, profile(), body),
      InvalidAIHordeTextProtocol,
    );
  }
  for (const [key, value] of [
    ['maxInputBytes', 1],
    ['maxWireBytes', 1],
    ['maxMessages', 1],
    ['maxMessageBytes', 1],
    ['maxHistoryBytes', 1],
    ['maxStopBytes', 1],
  ] as const) {
    const p = profile();
    p.bounds[key] = value;
    assert.throws(() => captureAIHordeTextRequest(evidence, p, input), InvalidAIHordeTextProtocol);
  }
  const p = profile();
  p.bounds.maxStopSequences = 1;
  assert.throws(
    () => captureAIHordeTextRequest(evidence, p, { ...input, stop: ['a', 'b'] }),
    InvalidAIHordeTextProtocol,
  );
  p.bounds.maxStopBytes = 2;
  assert.throws(
    () => captureAIHordeTextRequest(evidence, p, { ...input, stop: '한' }),
    InvalidAIHordeTextProtocol,
  );
  p.bounds.maxStopBytes = 3;
  assert.deepEqual(
    JSON.parse(captureAIHordeTextRequest(evidence, p, { ...input, stop: '한' }).wire).stop,
    ['한'],
  );
});
test('no native model, choices, roles, tools, partials or finish states are rescued into a success', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input);
  for (const change of [
    (b: NativeBody) => delete b.model,
    (b: NativeBody) => (b.model = 'wrong'),
    (b: NativeBody) => b.choices.push(b.choices[0]),
    (b: NativeBody) => (b.choices[0].index = '0'),
    (b: NativeBody) => (b.choices[0].message.role = 'user'),
    (b: NativeBody) => (b.choices[0].message.content = null),
    (b: NativeBody) => (b.choices[0].message.content = ['text']),
    (b: NativeBody) => (b.choices[0].message.tool_calls = []),
    (b: NativeBody) => (b.choices[0].partial = true),
    (b: NativeBody) => (b.choices[0].message.error = true),
    (b: NativeBody) => (b.choices[0].finish_reason = 'tool_calls'),
    (b: NativeBody) => (b.choices[0].finish_reason = null),
    (b: NativeBody) => (b.error = { message: 'raw-private-upstream' }),
    (b: NativeBody) => (b.detail = 'raw-private-upstream'),
    (b: NativeBody) => (b.partial = true),
  ])
    assert.throws(
      () => decodeAIHordeTextResponse(c, changed(c, change)),
      InvalidAIHordeTextProtocol,
    );
});
test('length and worker-template content remain literal observations, not synthesized SSE or worker identity', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input),
    text = '  Synthetic output\nWorker template suffix  ';
  const r = decodeAIHordeTextResponse(
    c,
    changed(c, (b) => {
      b.choices[0].message.content = text;
      b.choices[0].finish_reason = 'length';
      b._routed_via = { platform: 'not-authority' };
    }),
  );
  assert.equal(r.content, text);
  assert.equal(r.finishReason, 'length');
  assert.equal(r.truncated, true);
  assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  assert.equal(r.tokenCompliance, 'not-measured');
});
test('native kudos and token observations never become estimated/billed/free usage', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input);
  for (const [value, expected] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ prompt_tokens: 0 }, 'partial'],
    [{ kudos: 0 }, 'reported'],
    [{ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, 'reported'],
    [{ unknown_units: 123 }, 'partial'],
  ] as const) {
    const r = decodeAIHordeTextResponse(
      c,
      changed(c, (b) => {
        if (value === undefined) delete b.usage;
        else b.usage = value;
      }),
    );
    assert.equal(r.usage, 'unknown');
    assert.equal(r.nativeUsage.state, expected);
    assert.equal(r.tokenCompliance, 'not-measured');
    assert.equal('estimated_tokens' in r, false);
  }
  for (const value of [-1, Number.MAX_SAFE_INTEGER + 1, null, '0']) {
    assert.throws(
      () =>
        decodeAIHordeTextResponse(
          c,
          changed(c, (b) => (b.usage = { kudos: value })),
        ),
      InvalidAIHordeTextProtocol,
    );
  }
  for (const value of [-1, 0.5, null, '0', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        decodeAIHordeTextResponse(
          c,
          changed(c, (b) => (b.usage = { prompt_tokens: value })),
        ),
      InvalidAIHordeTextProtocol,
    );
});
test('full response/output/projection/depth/node limits deny without raw error leakage', () => {
  for (const [key, value] of [
    ['maxResponseBytes', 1],
    ['maxJsonDepth', 1],
    ['maxJsonNodes', 1],
    ['maxOutputBytes', 1],
    ['maxProjectionBytes', 1],
  ] as const) {
    const p = profile();
    p.bounds[key] = value;
    const c = captureAIHordeTextRequest(evidence, p, input);
    assert.throws(
      () => decodeAIHordeTextResponse(c, native(c.sourceModelId)),
      (e: unknown) =>
        e instanceof InvalidAIHordeTextProtocol && e.message === 'Invalid AI Horde text protocol',
    );
  }
  const c = captureAIHordeTextRequest(evidence, profile(), input);
  for (const raw of [
    Buffer.from([255]),
    Buffer.from('{broken'),
    Buffer.concat([native(c.sourceModelId), Buffer.from('x')]),
  ])
    assert.throws(() => decodeAIHordeTextResponse(c, raw), InvalidAIHordeTextProtocol);
});
test('decoded duplicate model/content keys deny despite ordinary JSON last-value normalization', () => {
  const c = captureAIHordeTextRequest(evidence, profile(), input),
    valid = native(c.sourceModelId).toString();
  for (const key of ['model', `m${String.fromCharCode(92)}u006fdel`]) {
    const raw = Buffer.from(`{"${key}":"wrong",${valid.slice(1)}`);
    assert.deepEqual(JSON.parse(raw.toString()), JSON.parse(valid));
    assert.throws(() => decodeAIHordeTextResponse(c, raw), InvalidAIHordeTextProtocol);
  }
  const duplicate = Buffer.from(valid.replace('"content":', '"content":"wrong","content":'));
  assert.deepEqual(JSON.parse(duplicate.toString()), JSON.parse(valid));
  assert.throws(() => decodeAIHordeTextResponse(c, duplicate), InvalidAIHordeTextProtocol);
});
test('BOM policy counts all physical bytes and immutable private captures cannot widen limits', () => {
  const p = profile(),
    c = captureAIHordeTextRequest(evidence, p, input),
    valid = native(c.sourceModelId);
  assert.equal(
    decodeAIHordeTextResponse(c, Buffer.concat([Buffer.from([239, 187, 191]), valid])).content,
    'Synthetic output',
  );
  p.bounds.maxOutputBytes = 1;
  assert.equal(decodeAIHordeTextResponse(c, valid).content, 'Synthetic output');
  assert.throws(() => Object.assign(c.target, { origin: 'https://caller.invalid' }), TypeError);
  const r = decodeAIHordeTextResponse(c, valid);
  assert.throws(() => Object.assign(r, { usage: 'zero' }), TypeError);
  const limited = profile();
  limited.bounds.maxResponseBytes = valid.length;
  assert.throws(
    () =>
      decodeAIHordeTextResponse(
        captureAIHordeTextRequest(evidence, limited, input),
        Buffer.concat([Buffer.from([239, 187, 191]), valid]),
      ),
    InvalidAIHordeTextProtocol,
  );
  assert.throws(
    () => decodeAIHordeTextResponse(JSON.parse(JSON.stringify(c)), valid),
    InvalidAIHordeTextProtocol,
  );
});
test('all known source frames and native observations use zero fetches or key resolution', () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    throw Error('forbidden');
  };
  try {
    for (const row of rows) {
      if (row.sourceModelId === null) continue;
      const c = captureAIHordeTextRequest(evidence, profile(row.rowRef), input);
      assert.equal(decodeAIHordeTextResponse(c, native(row.sourceModelId)).usage, 'unknown');
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('verbatim dependency/evidence hashes and accessor-safe capture are distinct from authority', () => {
  for (const [path, expected] of [
    [
      '../src/providers/source-decision-choice-noul.ts',
      '2e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13',
    ],
    [
      '../src/providers/source-media-evidence.ts',
      '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
    ],
    [
      './fixtures/freellmapi-aihorde/evidence.json.txt',
      '7a26cea32215f34864f8d8f31a707a946a1ba7fbc2ef02a55b5c5bc0f1e966c7',
    ],
  ] as const)
    assert.equal(
      createHash('sha256')
        .update(readFileSync(new URL(path, import.meta.url)))
        .digest('hex'),
      expected,
    );
  let getterCalls = 0;
  const untrusted = { ...input };
  Object.defineProperty(untrusted, 'messages', {
    get() {
      getterCalls++;
      throw Error('private getter');
    },
    enumerable: true,
  });
  assert.throws(
    () => captureAIHordeTextRequest(evidence, profile(), untrusted),
    InvalidAIHordeTextProtocol,
  );
  assert.equal(getterCalls, 0);
});
