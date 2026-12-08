import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureZhipuConsoleTextRequest,
  captureZhipuEvidence,
  decodeZhipuConsoleTextResponse,
  InvalidZhipuConsoleProtocol,
} from '../src/providers/source-zhipu-console-text.ts';

const raw = readFileSync(new URL('./fixtures/freellmapi-zhipu/evidence.json.txt', import.meta.url));
const evidence = captureZhipuEvidence(raw);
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
  maxOutputBytes: 4096,
  maxProjectionBytes: 8192,
};
function profile(sourceModelRef = 'models-23', choice = 'domestic') {
  return {
    version: 'source-zhipu-console-text-v1',
    sourceModelRef,
    console: choice,
    clientModelAlias: 'chosen-zhipu',
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-zhipu',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: 'Synthetic question' },
  ],
  maxTokens: 128,
  stream: false,
  stop: ' END ',
};
const rows = [
  ['models-23', 'glm-4.5-flash'],
  ['models-80', 'glm-4.7-flash'],
  ['models-149', 'glm-4.6v-flash'],
] as const;
test('both explicit console proposals serialize three exact source models without assigning the credential namespace', () => {
  assert.equal(evidence.modelCount, 3);
  assert.equal(evidence.credentialRowCount, 68);
  assert.equal(evidence.actualCredentialConsole, 'unknown');
  for (const [ref, model] of rows)
    for (const choice of ['domestic', 'global']) {
      const c = captureZhipuConsoleTextRequest(evidence, profile(ref, choice), input);
      assert.deepEqual(JSON.parse(c.wire), {
        model,
        messages: input.messages,
        max_tokens: 128,
        stop: ' END ',
        stream: false,
      });
      assert.equal(
        c.target.origin,
        choice === 'domestic' ? 'https://open.bigmodel.cn' : 'https://api.z.ai',
      );
      assert.equal(c.target.path, '/api/paas/v4/chat/completions');
      assert.equal(c.target.routable, false);
      assert.equal(c.target.credentialConsoleBinding, 'unknown');
      assert.equal(c.samePlatformCredentialRowRef, 'credential-row-55');
      assert.equal(c.keyBinding, 'unassigned-null-source-key');
      assert.equal(c.finalInferenceProvider, 'unknown-unapproved');
      assert.equal(c.processingRegion, 'unknown-unapproved');
    }
});
test('historical domestic default is evidence only, and key/probe/host-selection inputs are never accepted', () => {
  const p: Record<string, unknown> = { ...profile() };
  delete p.console;
  assert.equal(evidence.historicalDefaultConsole, 'domestic');
  assert.throws(
    () => captureZhipuConsoleTextRequest(evidence, p, input),
    InvalidZhipuConsoleProtocol,
  );
  for (const extra of [
    { apiKey: 'synthetic-not-a-key' },
    { secretRef: 'unassigned' },
    { origin: 'https://example.invalid' },
    { console: 'global' },
    { tools: [] },
    {
      messages: [
        { role: 'user', content: [{ type: 'image_url', image_url: 'https://example.invalid' }] },
      ],
    },
  ])
    assert.throws(
      () => captureZhipuConsoleTextRequest(evidence, profile(), { ...input, ...extra }),
      InvalidZhipuConsoleProtocol,
    );
  assert.throws(
    () => captureZhipuConsoleTextRequest(evidence, { ...profile(), console: 'auto' }, input),
    InvalidZhipuConsoleProtocol,
  );
});
test('supplied text and zero usage stay observations, and errors cannot choose the other console', () => {
  for (const choice of ['domestic', 'global']) {
    const c = captureZhipuConsoleTextRequest(evidence, profile('models-23', choice), input);
    const native = Buffer.from(
      JSON.stringify({
        model: c.sourceModelId,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'Synthetic answer' },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    );
    const r = decodeZhipuConsoleTextResponse(c, native);
    assert.equal(r.content, 'Synthetic answer');
    assert.equal(r.usage, 'unknown');
    assert.equal(r.nativeUsage.state, 'reported');
    assert.equal(r.routable, false);
    assert.equal(r.completion, 'not-established');
    const before = c.profileFingerprint;
    assert.throws(
      () =>
        decodeZhipuConsoleTextResponse(
          c,
          Buffer.from('{"error":{"code":401,"message":"Synthetic wrong-console response"}}'),
        ),
      InvalidZhipuConsoleProtocol,
    );
    assert.equal(c.target.console, choice);
    assert.equal(c.profileFingerprint, before);
  }
});

function native(model: string, extra: Record<string, unknown> = {}) {
  return Buffer.from(
    JSON.stringify({
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Synthetic answer' },
          finish_reason: 'stop',
        },
      ],
      ...extra,
    }),
  );
}
test('console namespaces enter proposal fingerprints even when native bodies are identical', () => {
  const a = captureZhipuConsoleTextRequest(evidence, profile('models-23', 'domestic'), input),
    b = captureZhipuConsoleTextRequest(evidence, profile('models-23', 'global'), input);
  assert.equal(a.wire, b.wire);
  assert.equal(a.wireDigest, b.wireDigest);
  assert.notEqual(a.profileFingerprint, b.profileFingerprint);
  for (const c of [a, b]) {
    assert.equal(c.target.credentialConsoleBinding, 'unknown');
    assert.equal(c.target.routable, false);
    assert.equal(c.sourceScopeForm, 'unrestricted-or-unspecified-source');
    assert.deepEqual(c.target.headerNames, ['Authorization', 'Content-Type']);
    assert.ok(Object.isFrozen(c.target));
  }
  for (const extra of [
    { origin: 'https://api.z.ai' },
    { credentialConsoleBinding: 'verified' },
    { secretRef: 'unassigned' },
    { namespace: 'global' },
    { processingRegion: 'global' },
    { approved: true },
    { timeoutMs: 200000 },
  ])
    assert.throws(
      () => captureZhipuConsoleTextRequest(evidence, { ...profile(), ...extra }, input),
      InvalidZhipuConsoleProtocol,
    );
});

test('string-only source subset rejects source richer and partial history rather than flattening or stripping it', () => {
  for (const message of [
    { role: 'user', content: [{ type: 'text', text: 'Synthetic' }] },
    { role: 'user', content: 'Synthetic', name: 'extra' },
    { role: 'assistant', content: 'Synthetic', partial: true },
    { role: 'tool', content: 'Synthetic' },
    { role: 'assistant', content: null, tool_calls: [] },
  ])
    assert.throws(
      () => captureZhipuConsoleTextRequest(evidence, profile(), { ...input, messages: [message] }),
      InvalidZhipuConsoleProtocol,
    );
  for (const extra of [
    { temperature: 0 },
    { top_p: 1 },
    { reasoning_effort: 'none' },
    { parallel_tool_calls: false },
    { response_format: { type: 'text' } },
    { stream: true },
  ])
    assert.throws(
      () => captureZhipuConsoleTextRequest(evidence, profile(), { ...input, ...extra }),
      InvalidZhipuConsoleProtocol,
    );
});

test('whole input, history, model, output and exact stop intent are bounded without defaults', () => {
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
        captureZhipuConsoleTextRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: 1 } },
          input,
        ),
      InvalidZhipuConsoleProtocol,
    );
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxOutputTokens: 127 } },
        input,
      ),
    InvalidZhipuConsoleProtocol,
  );
  const list = { ...input, stop: ['END', ' END '] },
    c = captureZhipuConsoleTextRequest(evidence, profile(), list);
  assert.deepEqual(JSON.parse(c.wire).stop, list.stop);
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxStopSequences: 1 } },
        list,
      ),
    InvalidZhipuConsoleProtocol,
  );
  for (const ref of ['models-21', 'models-2', 'credential-row-55', 'models-999'])
    assert.throws(
      () => captureZhipuConsoleTextRequest(evidence, profile(ref), input),
      InvalidZhipuConsoleProtocol,
    );
  assert.throws(
    () => captureZhipuConsoleTextRequest(evidence, profile(), { ...input, model: 'different' }),
    InvalidZhipuConsoleProtocol,
  );
  const n = Buffer.byteLength(c.wire);
  assert.doesNotThrow(() =>
    captureZhipuConsoleTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxWireBytes: n } },
      list,
    ),
  );
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: n - 1 } },
        list,
      ),
    InvalidZhipuConsoleProtocol,
  );
});

test('UTF8 bytes and UTF16 units, surrogate and stop boundaries preserve all supported text', () => {
  const emoji = { ...input, messages: [{ role: 'user', content: '😀' }] };
  assert.doesNotThrow(() =>
    captureZhipuConsoleTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxTextBytes: 4, maxTextCharacters: 2 } },
      emoji,
    ),
  );
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextBytes: 3 } },
        emoji,
      ),
    InvalidZhipuConsoleProtocol,
  );
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextCharacters: 1 } },
        emoji,
      ),
    InvalidZhipuConsoleProtocol,
  );
  assert.throws(
    () =>
      captureZhipuConsoleTextRequest(evidence, profile(), {
        ...input,
        messages: [{ role: 'user', content: '\ud800' }],
      }),
    InvalidZhipuConsoleProtocol,
  );
  assert.throws(
    () => captureZhipuConsoleTextRequest(evidence, profile(), { ...input, stop: '\ud800' }),
    InvalidZhipuConsoleProtocol,
  );
});

test('strict native model, choice, finish, partial and richer reasoning failures never rescue a response', () => {
  const c = captureZhipuConsoleTextRequest(evidence, profile(), input),
    good = JSON.parse(native(c.sourceModelId).toString()) as {
      choices: { index: unknown; message: Record<string, unknown>; finish_reason: unknown }[];
    };
  const choice = good.choices[0];
  assert.ok(choice);
  for (const extra of [
    { model: 'different' },
    { model: null },
    { choices: [] },
    { choices: [choice, choice] },
    { choices: [{ ...choice, index: '0' }] },
    { choices: [{ ...choice, finish_reason: ['stop'] }] },
    { choices: [{ ...choice, finish_reason: 'tool_calls' }] },
    {
      choices: [
        { ...choice, message: { role: 'assistant', content: 'Synthetic', reasoning_content: '' } },
      ],
    },
    { choices: [{ ...choice, message: { role: 'assistant', content: '' } }] },
    { partial: false },
    { status: 'completed' },
    { error: { code: 403, message: 'Synthetic provider echo' } },
  ])
    assert.throws(() => decodeZhipuConsoleTextResponse(c, native(c.sourceModelId, extra)), {
      name: 'InvalidZhipuConsoleProtocol',
      message: 'Invalid Zhipu console source protocol',
    });
  const absent = JSON.parse(native(c.sourceModelId).toString()) as Record<string, unknown>;
  delete absent.model;
  assert.equal(
    decodeZhipuConsoleTextResponse(c, Buffer.from(JSON.stringify(absent))).modelIdentity,
    'request-bound-not-returned',
  );
  assert.equal(
    decodeZhipuConsoleTextResponse(
      c,
      native(c.sourceModelId, { choices: [{ ...choice, finish_reason: 'length' }] }),
    ).truncated,
    true,
  );
});

test('leading reasoning denies while ordinary quoted source text is preserved, with no hidden-thinking claims', () => {
  const c = captureZhipuConsoleTextRequest(evidence, profile(), input),
    response = (content: string) =>
      native(c.sourceModelId, {
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      });
  for (const content of [
    '<think>Synthetic</think>answer',
    ' \n<think>unclosed',
    '<think></think>answer',
  ])
    assert.throws(
      () => decodeZhipuConsoleTextResponse(c, response(content)),
      InvalidZhipuConsoleProtocol,
    );
  const quote = 'Synthetic literal <think> inside answer';
  assert.equal(decodeZhipuConsoleTextResponse(c, response(quote)).content, quote);
});

test('native missing partial and zero counts are not a default bill, key verdict or console validation', () => {
  const c = captureZhipuConsoleTextRequest(evidence, profile(), input);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ prompt_tokens: 0 }, 'partial'],
    [{ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, 'reported'],
  ] as const) {
    const r = decodeZhipuConsoleTextResponse(
      c,
      native(c.sourceModelId, value === undefined ? {} : { usage: value }),
    );
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.usage, 'unknown');
    assert.equal(r.credentialConsoleBinding, 'unknown');
    assert.equal(r.processingRegion, 'unknown-unapproved');
    assert.equal(r.completion, 'not-established');
  }
  for (const x of [-1, 0.5, '0', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        decodeZhipuConsoleTextResponse(
          c,
          native(c.sourceModelId, { usage: { completion_tokens: x } }),
        ),
      InvalidZhipuConsoleProtocol,
    );
});

test('raw duplicate JSON, malformed UTF8 and complete response depth-node-output-projection bounds deny', () => {
  const c = captureZhipuConsoleTextRequest(evidence, profile(), input),
    raw = native(c.sourceModelId),
    duplicate = raw.toString().replace('"model":', '"model":"different","mo\\u0064el":');
  assert.equal(JSON.parse(duplicate).model, c.sourceModelId);
  assert.throws(
    () => decodeZhipuConsoleTextResponse(c, Buffer.from(duplicate)),
    InvalidZhipuConsoleProtocol,
  );
  assert.throws(
    () => decodeZhipuConsoleTextResponse(c, Buffer.from([0xc0, 0xaf])),
    InvalidZhipuConsoleProtocol,
  );
  for (const key of [
    'maxResponseBytes',
    'maxJsonDepth',
    'maxJsonNodes',
    'maxOutputBytes',
    'maxProjectionBytes',
  ] as const) {
    const bounded = captureZhipuConsoleTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: 1 } },
      input,
    );
    assert.throws(() => decodeZhipuConsoleTextResponse(bounded, raw), InvalidZhipuConsoleProtocol);
  }
});

test('source scopes, runtime-cache unknown and all68 inactive identities preserve source namespace facts', () => {
  const data = JSON.parse(raw.toString()) as {
    models: {
      rowRef: string;
      keyRow: unknown;
      endpointScope: unknown;
      profileOrder: { priority: number }[];
    }[];
    sourceCredentialRecord: { sourceScope: unknown; staticEndpointEvidence: { origin: string }[] };
    credentialRows: {
      platform: string;
      rowRef: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: unknown;
    }[];
    consoleEvidence: Record<string, string>;
  };
  assert.deepEqual(
    data.models.map((r) => r.rowRef),
    ['models-23', 'models-80', 'models-149'],
  );
  assert.deepEqual(
    data.models.map((r) => r.profileOrder[0]?.priority),
    [14, 62, 132],
  );
  assert.ok(data.models.every((r) => r.keyRow === null && r.endpointScope === ''));
  assert.deepEqual(data.sourceCredentialRecord.sourceScope, {
    form: 'unrestricted-or-unspecified-source',
  });
  assert.deepEqual(
    data.sourceCredentialRecord.staticEndpointEvidence.map((r) => r.origin),
    ['https://open.bigmodel.cn', 'https://api.z.ai'],
  );
  assert.equal(data.consoleEvidence.validationCache, 'not-exported-unknown');
  assert.equal(data.consoleEvidence.actualCredentialConsole, 'unknown');
  assert.equal(data.credentialRows.length, 68);
  assert.equal(new Set(data.credentialRows.map((r) => r.platform)).size, 63);
  assert.equal(data.credentialRows.filter((r) => r.customIdentity !== null).length, 6);
  assert.equal(data.credentialRows.filter((r) => r.sourceEnabled).length, 67);
  assert.ok(data.credentialRows.every((r) => !r.effectiveEnabled));
  assert.equal(
    data.credentialRows.find((r) => r.platform === 'zhipu')?.rowRef,
    'credential-row-55',
  );
});

test('source and request data contexts reject forgery and getters without turning hashes into admission', () => {
  const p = profile(),
    body = { ...input },
    c = captureZhipuConsoleTextRequest(evidence, p, body);
  p.console = 'global';
  p.bounds.maxOutputBytes = 1;
  body.model = 'changed';
  assert.equal(c.target.console, 'domestic');
  assert.equal(
    decodeZhipuConsoleTextResponse(c, native(c.sourceModelId)).content,
    'Synthetic answer',
  );
  assert.ok(Object.isFrozen(c.body.messages));
  assert.throws(
    () => captureZhipuEvidence(Buffer.concat([raw, Buffer.from(' ')])),
    InvalidZhipuConsoleProtocol,
  );
  assert.throws(
    () => captureZhipuConsoleTextRequest({ ...evidence }, profile(), input),
    InvalidZhipuConsoleProtocol,
  );
  for (const forged of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeZhipuConsoleTextResponse(forged, native(c.sourceModelId)),
      InvalidZhipuConsoleProtocol,
    );
  let touched = 0;
  const bad = {
    ...profile(),
    get console() {
      touched++;
      return 'global';
    },
  };
  assert.throws(
    () => captureZhipuConsoleTextRequest(evidence, bad, input),
    InvalidZhipuConsoleProtocol,
  );
  assert.equal(touched, 0);
});

test('six console/model proposals make zero transport, key-validation or metering calls', () => {
  const prior = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const [ref] of rows)
      for (const choice of ['domestic', 'global']) {
        const c = captureZhipuConsoleTextRequest(evidence, profile(ref, choice), input);
        decodeZhipuConsoleTextResponse(c, native(c.sourceModelId));
        assert.equal(c.target.routable, false);
      }
  } finally {
    globalThis.fetch = prior;
  }
  assert.equal(calls, 0);
});
