import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inspect } from 'node:util';
import {
  captureJamaiEvidence,
  captureJamaiTextRequest,
  decodeJamaiTextResponse,
  formatJamaiSourceAuth,
  InvalidJamaiProtocol,
} from '../src/providers/source-jamai-text-format.ts';

const evidence = captureJamaiEvidence(
  readFileSync(new URL('./fixtures/freellmapi-jamai/evidence.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 8192,
  maxWireBytes: 8192,
  maxHistoryBytes: 4096,
  maxMessages: 8,
  maxBlocksPerMessage: 8,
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
function profile(sourceModelRef = 'models-840') {
  return {
    version: 'source-jamai-text-v1',
    sourceModelRef,
    clientModelAlias: 'chosen-jamai',
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-jamai',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: ['Synthetic first', { type: 'text', text: 'Synthetic second' }] },
  ],
  maxTokens: 128,
  stream: false,
  stop: 'END',
};
const authLimits = {
  maxCompoundBytes: 1024,
  maxProjectBytes: 256,
  maxPatBytes: 512,
  maxFormattedHeaderBytes: 2048,
};
// Disposable MOCK components exist only inside tests, never as literal/persisted keys.
function disposableMock() {
  const project = `proj_${randomBytes(8).toString('hex')}`;
  const pat = `jamai_pat_${randomBytes(16).toString('hex')}`;
  return { project, pat, compound: `${project}:${pat}` };
}
const native = (model: string) =>
  Buffer.from(
    JSON.stringify({
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Synthetic supplied text' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    }),
  );

test('four exact source model bodies keep credential namespaces and prior embedding ownership separate', () => {
  assert.equal(evidence.chatModelCount, 4);
  assert.equal(evidence.credentialRowCount, 68);
  assert.deepEqual(evidence.otherModalityReferences, ['embedding_models-47']);
  for (const [ref, model] of [
    ['models-840', 'ellm/Qwen/Qwen3.6-35B-A3B'],
    ['models-841', 'ellm/google/gemma-4-26B-A4B-it'],
    ['models-842', 'ellm/Qwen/Qwen-2-Audio-7B'],
    ['models-843', 'ellm/tencent/hunyuan-ocr'],
  ] as const) {
    const c = captureJamaiTextRequest(evidence, profile(ref), input);
    assert.equal(c.sourceModelRef, ref);
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-36');
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(c.finalInferenceProvider, 'unknown-unapproved');
    assert.equal(c.target.origin, 'https://api.jamaibase.com');
    assert.equal(c.target.path, '/api/v1/chat/completions');
    assert.deepEqual(c.target.headerNames, ['Authorization', 'X-PROJECT-ID', 'Content-Type']);
    assert.deepEqual(JSON.parse(c.wire), {
      model,
      messages: [
        input.messages[0],
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Synthetic first' },
            { type: 'text', text: 'Synthetic second' },
          ],
        },
      ],
      stream: false,
      max_tokens: 128,
      stop: ['END'],
    });
  }
});
test('pure formatter separates two disposable MOCK compounds without lookup or authenticating anything', () => {
  const a = disposableMock(),
    b = disposableMock();
  const headersA = formatJamaiSourceAuth(a.compound, authLimits);
  const headersB = formatJamaiSourceAuth(b.compound, authLimits);
  // Boolean assertions prevent values appearing in assertion diagnostics.
  assert.ok(headersA.Authorization === `Bearer ${a.pat}`, 'first MOCK PAT format');
  assert.ok(headersA['X-PROJECT-ID'] === a.project, 'first MOCK project format');
  assert.ok(headersB.Authorization === `Bearer ${b.pat}`, 'second MOCK PAT format');
  assert.ok(headersB['X-PROJECT-ID'] === b.project, 'second MOCK project format');
  assert.ok(headersA.Authorization !== headersB.Authorization, 'no cross-component cache');
  assert.equal(headersA['Content-Type'], 'application/json');
  const c = captureJamaiTextRequest(evidence, profile(), input);
  const publicCapture = JSON.stringify(c);
  assert.ok(
    !publicCapture.includes(a.project) && !publicCapture.includes(a.pat),
    'public capture has names only',
  );
});
test('malformed MOCK format errors and deliberately caught assertion failures never render components', () => {
  const mock = disposableMock();
  let caught: unknown;
  try {
    formatJamaiSourceAuth(`${mock.compound}:extra`, authLimits);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof InvalidJamaiProtocol, 'constant source-format failure type');
  const rendered = inspect(caught) + JSON.stringify(caught);
  assert.ok(
    !rendered.includes(mock.project) && !rendered.includes(mock.pat),
    'sanitized format error',
  );
  let assertion: unknown;
  try {
    assert.ok(
      formatJamaiSourceAuth(mock.compound, authLimits).Authorization === `Bearer ${mock.pat}X`,
      'MOCK-only Boolean assertion privacy control',
    );
  } catch (error) {
    assertion = error;
  }
  const failure = inspect(assertion) + JSON.stringify(assertion);
  assert.ok(
    !failure.includes(mock.project) && !failure.includes(mock.pat),
    'assertion rendering excludes components',
  );
});
test('supplied native text/reported zero is not a bill, actual model use or credential validity proof', () => {
  const c = captureJamaiTextRequest(evidence, profile(), input),
    r = decodeJamaiTextResponse(c, native(c.sourceModelId));
  assert.equal(r.content, 'Synthetic supplied text');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.nativeUsage.state, 'reported');
  assert.equal(r.completion, 'not-established');
  assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  assert.throws(() => decodeJamaiTextResponse(c, native('different-model')), InvalidJamaiProtocol);
  assert.throws(
    () => decodeJamaiTextResponse({ ...c }, native(c.sourceModelId)),
    InvalidJamaiProtocol,
  );
});

test('MOCK-only lexical ambiguity and component/header byte caps fail without retained material', () => {
  const m = disposableMock();
  for (const bad of [
    '',
    null,
    {},
    `${m.compound}:extra`,
    `${m.compound}\r\n`,
    `${m.compound}\t`,
    `é${m.compound}`,
    `${m.project}:`,
    `:${m.pat}`,
  ]) {
    assert.throws(() => formatJamaiSourceAuth(bad, authLimits), InvalidJamaiProtocol);
  }
  const h = formatJamaiSourceAuth(m.compound, authLimits);
  const exact = Object.entries(h).reduce((n, [k, v]) => n + Buffer.byteLength(`${k}: ${v}\r\n`), 0);
  for (const [key, size] of [
    ['maxCompoundBytes', Buffer.byteLength(m.compound)],
    ['maxProjectBytes', Buffer.byteLength(m.project)],
    ['maxPatBytes', Buffer.byteLength(m.pat)],
    ['maxFormattedHeaderBytes', exact],
  ] as const) {
    assert.ok(
      Boolean(formatJamaiSourceAuth(m.compound, { ...authLimits, [key]: size })),
      'exact MOCK byte boundary',
    );
    assert.throws(
      () => formatJamaiSourceAuth(m.compound, { ...authLimits, [key]: size - 1 }),
      InvalidJamaiProtocol,
    );
  }
  assert.ok(Object.isFrozen(h), 'transient output immutable');
  assert.ok(
    formatJamaiSourceAuth(` ${m.compound} `, authLimits).Authorization === h.Authorization,
    'ordinary outer ASCII spaces',
  );
});

test('unsupported request intent and serialized resource limits deny instead of disappearing', () => {
  for (const extra of [
    { tools: [] },
    { temperature: 0 },
    { stream: true },
    { headers: {} },
    { credentialRef: 'not-a-binding' },
    { model: 'auto' },
    { maxTokens: 129 },
  ]) {
    assert.throws(
      () => captureJamaiTextRequest(evidence, profile(), { ...input, ...extra }),
      InvalidJamaiProtocol,
    );
  }
  for (const key of [
    'maxInputBytes',
    'maxWireBytes',
    'maxHistoryBytes',
    'maxMessages',
    'maxBlocksPerMessage',
    'maxTextBytes',
    'maxTextCharacters',
    'maxStopBytes',
  ] as const) {
    assert.throws(
      () =>
        captureJamaiTextRequest(evidence, { ...profile(), bounds: { ...bounds, [key]: 1 } }, input),
      InvalidJamaiProtocol,
    );
  }
  for (const content of ['\ud800', [{ type: 'image_url', image_url: 'https://example.invalid' }]]) {
    assert.throws(
      () =>
        captureJamaiTextRequest(evidence, profile(), {
          ...input,
          messages: [{ role: 'user', content }],
        }),
      InvalidJamaiProtocol,
    );
  }
  assert.throws(
    () => captureJamaiTextRequest(evidence, profile('embedding_models-47'), input),
    InvalidJamaiProtocol,
  );
});

test('native selected model, choice, finish and content are strict supplied observations', () => {
  const c = captureJamaiTextRequest(evidence, profile(), input);
  const good = JSON.parse(native(c.sourceModelId).toString()) as {
    model: string;
    choices: { index: number | string; message: Record<string, unknown>; finish_reason: unknown }[];
  };
  const mutations = [
    { ...good, model: 'different' },
    { ...good, choices: [] },
    { ...good, choices: [...good.choices, ...good.choices] },
    { ...good, choices: [{ ...good.choices[0], index: '0' }] },
    { ...good, choices: [{ ...good.choices[0], finish_reason: ['stop'] }] },
    {
      ...good,
      choices: [
        { ...good.choices[0], message: { role: 'assistant', content: '', tool_calls: [] } },
      ],
    },
    { ...good, error: { message: 'Synthetic upstream body must not escape' } },
  ];
  for (const body of mutations) {
    assert.throws(() => decodeJamaiTextResponse(c, Buffer.from(JSON.stringify(body))), {
      name: 'InvalidJamaiProtocol',
      message: 'Invalid JamAI source protocol',
    });
  }
  const truncated = { ...good, choices: [{ ...good.choices[0], finish_reason: 'length' }] };
  assert.equal(decodeJamaiTextResponse(c, Buffer.from(JSON.stringify(truncated))).truncated, true);
});

test('missing, null, empty, partial and reported zero usage remain distinct from billed settlement', () => {
  const c = captureJamaiTextRequest(evidence, profile(), input);
  const body = JSON.parse(native(c.sourceModelId).toString()) as Record<string, unknown>;
  delete body.usage;
  for (const [state, observation] of [
    ['absent', undefined],
    ['null', null],
    ['empty', {}],
    ['partial', { prompt_tokens: 0 }],
    ['reported', { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }],
  ] as const) {
    const r = decodeJamaiTextResponse(
      c,
      Buffer.from(
        JSON.stringify({ ...body, ...(observation === undefined ? {} : { usage: observation }) }),
      ),
    );
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.usage, 'unknown');
  }
  for (const value of [-1, 0.5, '0', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () =>
        decodeJamaiTextResponse(
          c,
          Buffer.from(JSON.stringify({ ...body, usage: { prompt_tokens: value } })),
        ),
      InvalidJamaiProtocol,
    );
  }
});

test('raw duplicate JSON, malformed UTF8, response and projection limits reject before success', () => {
  const c = captureJamaiTextRequest(evidence, profile(), input);
  const raw = native(c.sourceModelId).toString();
  const duplicate = raw.replace('"model":', '"model":"different","mo\\u0064el":');
  assert.equal(
    JSON.parse(duplicate).model,
    c.sourceModelId,
    'last-value JSON control would hide duplicate',
  );
  assert.throws(() => decodeJamaiTextResponse(c, Buffer.from(duplicate)), InvalidJamaiProtocol);
  assert.throws(() => decodeJamaiTextResponse(c, Buffer.from([0xc0, 0xaf])), InvalidJamaiProtocol);
  for (const key of [
    'maxResponseBytes',
    'maxJsonDepth',
    'maxJsonNodes',
    'maxOutputBytes',
    'maxProjectionBytes',
  ] as const) {
    const bounded = captureJamaiTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: 1 } },
      input,
    );
    assert.throws(
      () => decodeJamaiTextResponse(bounded, native(c.sourceModelId)),
      InvalidJamaiProtocol,
    );
  }
});

test('source evidence preservation and private capture identity do not establish authority or transport', () => {
  const raw = readFileSync(
    new URL('./fixtures/freellmapi-jamai/evidence.json.txt', import.meta.url),
  );
  const source = JSON.parse(raw.toString()) as {
    credentialRows: {
      platform: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: string | null;
    }[];
    models: { keyRow: unknown; endpointScope: unknown }[];
  };
  assert.equal(source.credentialRows.length, 68);
  assert.equal(new Set(source.credentialRows.map((r) => r.platform)).size, 63);
  assert.equal(source.credentialRows.filter((r) => r.sourceEnabled).length, 67);
  assert.equal(source.credentialRows.filter((r) => r.customIdentity !== null).length, 6);
  assert.ok(source.credentialRows.every((r) => !r.effectiveEnabled));
  assert.ok(source.models.every((r) => r.keyRow === null && r.endpointScope === ''));
  assert.throws(
    () => captureJamaiEvidence(Buffer.concat([raw, Buffer.from(' ')])),
    InvalidJamaiProtocol,
  );
  assert.throws(
    () => captureJamaiTextRequest({ ...evidence }, profile(), input),
    InvalidJamaiProtocol,
  );
  const prior = globalThis.fetch;
  let contacts = 0;
  globalThis.fetch = async () => {
    contacts++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const ref of ['models-840', 'models-841', 'models-842', 'models-843']) {
      const c = captureJamaiTextRequest(evidence, profile(ref), input);
      decodeJamaiTextResponse(c, native(c.sourceModelId));
      assert.ok(Object.isFrozen(c.body.messages));
    }
  } finally {
    globalThis.fetch = prior;
  }
  assert.equal(contacts, 0);
});
