import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  capturePuterEvidence,
  capturePuterTextRequest,
  decodePuterTextResponse,
  InvalidPuterProtocol,
} from '../src/providers/source-puter-driver-text.ts';

const raw = readFileSync(new URL('./fixtures/freellmapi-puter/evidence.json.txt', import.meta.url));
const fixture = JSON.parse(raw.toString()) as { staticWireMap: Record<string, string> };
const evidence = capturePuterEvidence(raw);
const bounds = {
  maxInputBytes: 8192,
  maxWireBytes: 8192,
  maxHistoryBytes: 4096,
  maxMessages: 8,
  maxTextBytes: 1024,
  maxTextCharacters: 512,
  maxOutputTokens: 128,
  maxStopSequences: 4,
  maxStopBytes: 128,
  maxResponseBytes: 8192,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxContentBlocks: 8,
  maxOutputBytes: 4096,
  maxProjectionBytes: 8192,
};
function profile(staticSourceAlias = 'qwen4-max') {
  return {
    version: 'source-puter-driver-text-v1',
    staticSourceAlias,
    clientModelAlias: 'chosen-puter',
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-puter',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: 'Synthetic question' },
  ],
  maxTokens: 128,
  stream: false,
  stop: 'END',
};
test('all41 static wire aliases serialize exact proposals while source catalog remains empty', () => {
  assert.equal(evidence.staticWireAliasCount, 41);
  assert.equal(evidence.sourceCatalogModelCount, 0);
  for (const [alias, wire] of Object.entries(fixture.staticWireMap)) {
    const c = capturePuterTextRequest(evidence, profile(alias), input);
    assert.deepEqual(JSON.parse(c.wire), {
      interface: 'puter-chat-completion',
      driver: 'ai-chat',
      method: 'complete',
      args: {
        model: wire,
        messages: input.messages,
        stream: false,
        normalize: true,
        refusalFallback: false,
        max_tokens: 128,
        stop: 'END',
      },
    });
    assert.equal(c.sourceCatalogBinding, 'absent-in-snapshot');
    assert.equal(c.keyBinding, 'unassigned-no-source-model-row');
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-62');
    assert.equal(c.finalInferenceProvider, 'unknown-unapproved');
    assert.equal(c.target.origin, 'https://api.puter.com');
    assert.equal(c.target.path, '/drivers/call');
  }
});
test('root and wrapped supplied text preserve missing finish and native usage uncertainty', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  const root = decodePuterTextResponse(
    c,
    Buffer.from('{"message":{"content":"Synthetic answer"}}'),
  );
  assert.equal(root.content, 'Synthetic answer');
  assert.equal(root.finishReason, 'unknown');
  assert.equal(root.nativeUsage.state, 'absent');
  assert.equal(root.modelIdentity, 'request-bound-not-returned');
  const wrapped = decodePuterTextResponse(
    c,
    Buffer.from(
      '{"result":{"message":{"content":[{"text":"Synthetic "},{"text":"answer"}]},"finish_reason":"stop","usage":{"prompt_tokens":0,"completion_tokens":0}}}',
    ),
  );
  assert.equal(wrapped.content, 'Synthetic answer');
  assert.equal(wrapped.nativeUsage.state, 'reported');
  assert.equal(wrapped.usage, 'unknown');
  assert.equal(wrapped.completion, 'not-established');
});
test('fallback substitution, ambiguous envelopes and mixed native content cannot be rescued', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  for (const value of [
    { message: { content: 'Synthetic' }, usageDetails: { fallbackModel: 'different' } },
    { message: { content: 'Synthetic' }, result: { message: { content: 'Other' } } },
    { message: { content: [{ text: 'Synthetic' }, { image: 'Unsupported' }] } },
    {
      result: { message: { content: 'Synthetic' } },
      error: { message: 'Synthetic raw provider body' },
    },
  ])
    assert.throws(() => decodePuterTextResponse(c, Buffer.from(JSON.stringify(value))), {
      name: 'InvalidPuterProtocol',
      message: 'Invalid Puter source protocol',
    });
  assert.throws(
    () => capturePuterTextRequest(evidence, profile(), { ...input, tools: [] }),
    InvalidPuterProtocol,
  );
});

test('full caller intent and source alias proposals deny unsupported modes before serialization', () => {
  for (const extra of [
    { stream: true },
    { tools: [] },
    { temperature: 0 },
    { top_p: 1 },
    { response_format: {} },
    { headers: {} },
    { provider: 'different' },
    { model: 'auto' },
    { maxTokens: 0 },
    { messages: [{ role: 'tool', content: 'Synthetic' }] },
    { messages: [{ role: 'user', content: [{ type: 'text', text: 'Synthetic' }] }] },
  ]) {
    assert.throws(
      () => capturePuterTextRequest(evidence, profile(), { ...input, ...extra }),
      InvalidPuterProtocol,
    );
  }
  for (const alias of ['__proto__', 'constructor', 'unknown', 'alibaba:qwen/qwen4-max'])
    assert.throws(
      () => capturePuterTextRequest(evidence, profile(alias), input),
      InvalidPuterProtocol,
    );
});

test('stop string versus array intent stays exact with complete wire and UTF8 bounds', () => {
  const list = { ...input, stop: ['END', ' END '] };
  const c = capturePuterTextRequest(evidence, profile(), list);
  assert.deepEqual(JSON.parse(c.wire).args.stop, list.stop);
  for (const key of [
    'maxInputBytes',
    'maxWireBytes',
    'maxHistoryBytes',
    'maxMessages',
    'maxTextBytes',
    'maxTextCharacters',
    'maxStopBytes',
  ] as const)
    assert.throws(
      () =>
        capturePuterTextRequest(evidence, { ...profile(), bounds: { ...bounds, [key]: 1 } }, input),
      InvalidPuterProtocol,
    );
  assert.throws(
    () =>
      capturePuterTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxOutputTokens: 127 } },
        input,
      ),
    InvalidPuterProtocol,
  );
  assert.throws(
    () =>
      capturePuterTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxStopSequences: 1 } },
        list,
      ),
    InvalidPuterProtocol,
  );
  assert.throws(
    () =>
      capturePuterTextRequest(evidence, profile(), {
        ...input,
        messages: [{ role: 'user', content: '\ud800' }],
      }),
    InvalidPuterProtocol,
  );
  const count = Buffer.byteLength(c.wire);
  assert.doesNotThrow(() =>
    capturePuterTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxWireBytes: count } },
      list,
    ),
  );
  assert.throws(
    () =>
      capturePuterTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: count - 1 } },
        list,
      ),
    InvalidPuterProtocol,
  );
});

test('native fallback, selected error and partial signals never become requested-model success', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  for (const extra of [
    { usageDetails: { fallbackModel: '' } },
    { usageDetails: { fallbackModel: 'different' } },
    { usageDetails: [] },
    { fallbackModel: 'different' },
    { refusal_fallback: true },
    { partial: false },
    { status: 'complete' },
    { error: { message: 'Synthetic private echo must not escape' } },
    { errors: [] },
    { detail: 'Synthetic upstream detail' },
  ]) {
    for (const data of [
      { message: { content: 'Synthetic' }, ...extra },
      { result: { message: { content: 'Synthetic' }, ...extra } },
    ])
      assert.throws(() => decodePuterTextResponse(c, Buffer.from(JSON.stringify(data))), {
        name: 'InvalidPuterProtocol',
        message: 'Invalid Puter source protocol',
      });
  }
  assert.doesNotThrow(() =>
    decodePuterTextResponse(
      c,
      Buffer.from('{"message":{"content":"Synthetic"},"usageDetails":{"fallbackModel":null}}'),
    ),
  );
});

test('root result ambiguity and malformed selected content cannot disappear during concatenation', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  for (const message of [
    { content: '' },
    { content: '   ' },
    { content: [] },
    { content: [{ text: 'Synthetic' }, {}] },
    { content: [{ text: 'Synthetic' }, 'Other'] },
    { content: [{ text: 'Synthetic', image: 'unsupported' }] },
    { content: [{ text: '' }] },
    { content: null },
    { content: 'Synthetic', reasoning_content: 'unsupported' },
    { content: '\ud800' },
  ])
    assert.throws(
      () => decodePuterTextResponse(c, Buffer.from(JSON.stringify({ message }))),
      InvalidPuterProtocol,
    );
  for (const result of [null, [], 1, 'Synthetic'])
    assert.throws(
      () => decodePuterTextResponse(c, Buffer.from(JSON.stringify({ result }))),
      InvalidPuterProtocol,
    );
  assert.throws(
    () =>
      decodePuterTextResponse(
        c,
        Buffer.from('{"result":{"message":{"content":"Synthetic"}},"usage":{}}'),
      ),
    InvalidPuterProtocol,
  );
});

test('finish absence and null remain unknown, strict returned wire identity is not final-provider authority', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  for (const [value, state, finish] of [
    [undefined, 'absent', 'unknown'],
    [null, 'null', 'unknown'],
    ['stop', 'reported', 'stop'],
    ['length', 'reported', 'length'],
  ] as const) {
    const r = decodePuterTextResponse(
      c,
      Buffer.from(
        JSON.stringify({
          message: { content: ' Synthetic ' },
          ...(value === undefined ? {} : { finish_reason: value }),
          model: c.sourceWireModel,
        }),
      ),
    );
    assert.equal(r.content, ' Synthetic ');
    assert.equal(r.nativeFinishState, state);
    assert.equal(r.finishReason, finish);
    assert.equal(r.modelIdentity, 'returned-wire-match');
    assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  }
  for (const finish_reason of [['stop'], 1, 'tool_calls', 'STOP', ''])
    assert.throws(
      () =>
        decodePuterTextResponse(
          c,
          Buffer.from(JSON.stringify({ message: { content: 'Synthetic' }, finish_reason })),
        ),
      InvalidPuterProtocol,
    );
  assert.throws(
    () =>
      decodePuterTextResponse(
        c,
        Buffer.from('{"message":{"content":"Synthetic"},"model":"qwen4-max"}'),
      ),
    InvalidPuterProtocol,
  );
});

test('partial, missing and reported-zero usage never copy source zero defaults or compute a bill', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ prompt_tokens: 0 }, 'partial'],
    [{ prompt_tokens: 0, completion_tokens: 0 }, 'reported'],
  ] as const) {
    const r = decodePuterTextResponse(
      c,
      Buffer.from(
        JSON.stringify({
          message: { content: 'Synthetic' },
          ...(value === undefined ? {} : { usage: value }),
        }),
      ),
    );
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.usage, 'unknown');
    assert.equal(r.completion, 'not-established');
    if (value === undefined) assert.equal(r.nativeUsage.tokenCounts, undefined);
  }
  for (const value of [-1, 0.5, '0', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        decodePuterTextResponse(
          c,
          Buffer.from(
            JSON.stringify({
              message: { content: 'Synthetic' },
              usage: { completion_tokens: value },
            }),
          ),
        ),
      InvalidPuterProtocol,
    );
});

test('decoded duplicate keys, malformed UTF8 and complete response/depth/node/byte limits deny', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  const duplicate = '{"message":{"content":"first","co\\u006etent":"second"}}';
  assert.equal(JSON.parse(duplicate).message.content, 'second');
  assert.throws(() => decodePuterTextResponse(c, Buffer.from(duplicate)), InvalidPuterProtocol);
  assert.throws(() => decodePuterTextResponse(c, Buffer.from([0xc0, 0xaf])), InvalidPuterProtocol);
  const raw = Buffer.from('{"message":{"content":"Synthetic answer"}}');
  for (const key of [
    'maxResponseBytes',
    'maxJsonDepth',
    'maxJsonNodes',
    'maxOutputBytes',
    'maxProjectionBytes',
  ] as const) {
    const bounded = capturePuterTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: 1 } },
      input,
    );
    assert.throws(() => decodePuterTextResponse(bounded, raw), InvalidPuterProtocol);
  }
  const blocks = capturePuterTextRequest(
    evidence,
    { ...profile(), bounds: { ...bounds, maxContentBlocks: 1 } },
    input,
  );
  assert.throws(
    () =>
      decodePuterTextResponse(
        blocks,
        Buffer.from('{"message":{"content":[{"text":"a"},{"text":"b"}]}}'),
      ),
    InvalidPuterProtocol,
  );
});

test('source evidence and private immutable contexts never mint approval or catalog bindings', () => {
  const c = capturePuterTextRequest(evidence, profile(), input);
  assert.ok(Object.isFrozen(c.body.messages));
  assert.ok(Object.isFrozen(c.target.headerNames));
  assert.throws(
    () => capturePuterEvidence(Buffer.concat([raw, Buffer.from(' ')])),
    InvalidPuterProtocol,
  );
  assert.throws(
    () => capturePuterTextRequest({ ...evidence }, profile(), input),
    InvalidPuterProtocol,
  );
  assert.throws(
    () => decodePuterTextResponse({ ...c }, Buffer.from('{"message":{"content":"Synthetic"}}')),
    InvalidPuterProtocol,
  );
  assert.throws(
    () =>
      decodePuterTextResponse(
        JSON.parse(JSON.stringify(c)),
        Buffer.from('{"message":{"content":"Synthetic"}}'),
      ),
    InvalidPuterProtocol,
  );
  const data = JSON.parse(raw.toString()) as {
    sourceCatalogModelRefs: unknown[];
    credentialRows: {
      rowRef: string;
      platform: string;
      effectiveEnabled: boolean;
      sourceEnabled: boolean;
      customIdentity: unknown;
    }[];
  };
  assert.deepEqual(data.sourceCatalogModelRefs, []);
  assert.equal(data.credentialRows.length, 68);
  assert.equal(new Set(data.credentialRows.map((r) => r.platform)).size, 63);
  assert.equal(data.credentialRows.filter((r) => r.customIdentity !== null).length, 6);
  assert.equal(data.credentialRows.filter((r) => r.sourceEnabled).length, 67);
  assert.ok(data.credentialRows.every((r) => !r.effectiveEnabled));
  assert.equal(
    data.credentialRows.find((r) => r.platform === 'puter')?.rowRef,
    'credential-row-62',
  );
});

test('all41 proposals and supplied native envelopes make zero transport or credential contacts', () => {
  const prior = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const alias of Object.keys(fixture.staticWireMap)) {
      const c = capturePuterTextRequest(evidence, profile(alias), input);
      decodePuterTextResponse(c, Buffer.from('{"result":{"message":{"content":"Synthetic"}}}'));
    }
  } finally {
    globalThis.fetch = prior;
  }
  assert.equal(calls, 0);
});
