import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureCloudflareEvidence,
  captureCloudflareNonroutableTextRequest,
  decodeCloudflareTextResponse,
  InvalidCloudflareProtocol,
} from '../src/providers/source-cloudflare-chat.ts';

const bytes = readFileSync(
  new URL('./fixtures/freellmapi-cloudflare/evidence.json.txt', import.meta.url),
);
const fixture = JSON.parse(bytes.toString()) as {
  cloudflareModelRows: { rowRef: string; modality: string; sourceModelId: string }[];
};
const evidence = captureCloudflareEvidence(bytes);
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
function profile(sourceModelRef = 'models-21') {
  return {
    version: 'source-cloudflare-nonroutable-text-v1',
    sourceModelRef,
    clientModelAlias: 'chosen-cloudflare',
    bounds: { ...bounds },
  };
}
const body = {
  model: 'chosen-cloudflare',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: ['Synthetic ', { type: 'text', text: 'two ' }, { text: 'three' }] },
  ],
  maxTokens: 128,
  stream: false,
  stop: ['END', ' END '],
};
test('18 exact native model bodies normalize every supported block without delimiters or invented stream field', () => {
  assert.equal(evidence.cloudflareChatModelCount, 18);
  assert.equal(evidence.cloudflareModelRowCount, 41);
  assert.equal(evidence.cloudflareCredentialRowCount, 0);
  assert.equal(evidence.credentialRowCount, 68);
  for (const row of fixture.cloudflareModelRows.filter((r) => r.modality === 'chat')) {
    const c = captureCloudflareNonroutableTextRequest(evidence, profile(row.rowRef), body);
    assert.deepEqual(JSON.parse(c.wire), {
      model: row.sourceModelId,
      messages: [body.messages[0], { role: 'user', content: 'Synthetic two three' }],
      max_tokens: 128,
      stop: body.stop,
    });
    assert.equal(c.sourceModelRef, row.rowRef);
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.deepEqual(c.credentialRowRefs, []);
    assert.equal(c.sourceCredentialRelation, 'absent-in-snapshot');
    assert.equal(c.target.routable, false);
    assert.equal(c.target.authScheme, 'bearer');
    assert.equal(c.target.accountSegmentState, 'unknown-not-exported');
    assert.equal(c.target.pathTemplate, '/client/v4/accounts/{UNKNOWN}/ai/v1/chat/completions');
    assert.equal('url' in c.target, false);
    assert.equal('path' in c.target, false);
  }
});
test('caller account/key/route and unsupported content modes cannot materialize a concrete destination', () => {
  for (const extra of [
    { accountId: 'synthetic-account' },
    { credentialRowRef: 'credential-row-7' },
    { origin: 'https://example.invalid' },
    { tools: [] },
    { stream: true },
    { temperature: 0 },
    {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Synthetic' },
            { type: 'image_url', image_url: 'https://example.invalid' },
          ],
        },
      ],
    },
  ])
    assert.throws(
      () => captureCloudflareNonroutableTextRequest(evidence, profile(), { ...body, ...extra }),
      InvalidCloudflareProtocol,
    );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), accountId: 'synthetic-account' },
        body,
      ),
    InvalidCloudflareProtocol,
  );
});
test('native text is a nonroutable observation; leading source reasoning is rejected instead of stripped', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body);
  const native = (content: string) =>
    Buffer.from(
      JSON.stringify({
        model: c.sourceModelId,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    );
  const r = decodeCloudflareTextResponse(c, native('Synthetic answer quotes <think> mid-answer'));
  assert.equal(r.content, 'Synthetic answer quotes <think> mid-answer');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.nativeUsage.state, 'reported');
  assert.equal(r.completion, 'not-established');
  assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  for (const content of [
    '<think>Synthetic thought</think>answer',
    ' \n<think>Synthetic unclosed thought',
    '<think></think>answer',
  ])
    assert.throws(
      () => decodeCloudflareTextResponse(c, native(content)),
      InvalidCloudflareProtocol,
    );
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
test('target metadata has only a public template and header names, never concrete account or secret values', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body);
  assert.deepEqual(Object.keys(c.target), [
    'origin',
    'pathTemplate',
    'accountSegmentState',
    'authScheme',
    'routable',
    'method',
    'headerNames',
  ]);
  assert.deepEqual(c.target.headerNames, ['Authorization', 'Content-Type']);
  assert.equal(c.target.authScheme, 'bearer');
  assert.ok(Object.isFrozen(c.target));
  assert.ok(Object.isFrozen(c.target.headerNames));
  assert.ok(Object.isFrozen(c.credentialRowRefs));
  for (const extra of [
    { accountSegment: 'synthetic' },
    { url: 'https://example.invalid' },
    { path: '/different' },
    { headers: {} },
    { secretRef: 'unassigned' },
    { timeoutMs: 200000 },
  ])
    assert.throws(
      () => captureCloudflareNonroutableTextRequest(evidence, { ...profile(), ...extra }, body),
      InvalidCloudflareProtocol,
    );
});

test('unsupported null, nontext, tool and extra block intent never disappears during normalization', () => {
  for (const content of [
    null,
    [],
    [{ text: 'Synthetic', extra: 'not-supported' }],
    [{ type: 'audio', text: 'Synthetic' }],
    [{ type: 'text', text: 'Synthetic' }, { image_url: 'https://example.invalid' }],
  ])
    assert.throws(
      () =>
        captureCloudflareNonroutableTextRequest(evidence, profile(), {
          ...body,
          messages: [{ role: 'user', content }],
        }),
      InvalidCloudflareProtocol,
    );
  for (const message of [
    { role: 'tool', content: 'Synthetic' },
    { role: 'assistant', content: null, tool_calls: [] },
    { role: 'user', name: 'extra', content: 'Synthetic' },
  ])
    assert.throws(
      () =>
        captureCloudflareNonroutableTextRequest(evidence, profile(), {
          ...body,
          messages: [message],
        }),
      InvalidCloudflareProtocol,
    );
  for (const extra of [
    { top_p: 1 },
    { response_format: { type: 'text' } },
    { reasoning_effort: 'none' },
    { parallel_tool_calls: false },
    { maxTokens: 0 },
  ])
    assert.throws(
      () => captureCloudflareNonroutableTextRequest(evidence, profile(), { ...body, ...extra }),
      InvalidCloudflareProtocol,
    );
});

test('full history, per-block and concatenated UTF8 versus UTF16 resource limits apply without clipping', () => {
  for (const key of [
    'maxInputBytes',
    'maxWireBytes',
    'maxHistoryBytes',
    'maxMessages',
    'maxBlocksPerMessage',
    'maxTextBytes',
    'maxTextCharacters',
    'maxStopBytes',
    'maxStopSequences',
  ] as const)
    assert.throws(
      () =>
        captureCloudflareNonroutableTextRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: 1 } },
          body,
        ),
      InvalidCloudflareProtocol,
    );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxOutputTokens: 127 } },
        body,
      ),
    InvalidCloudflareProtocol,
  );
  const joined = { ...body, messages: [{ role: 'user', content: ['abc', { text: 'def' }] }] };
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextBytes: 5 } },
        joined,
      ),
    InvalidCloudflareProtocol,
  );
  const emoji = { ...body, messages: [{ role: 'user', content: ['😀'] }] };
  assert.doesNotThrow(() =>
    captureCloudflareNonroutableTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxTextBytes: 4, maxTextCharacters: 2 } },
      emoji,
    ),
  );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextBytes: 3 } },
        emoji,
      ),
    InvalidCloudflareProtocol,
  );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextCharacters: 1 } },
        emoji,
      ),
    InvalidCloudflareProtocol,
  );
  assert.throws(
    () => captureCloudflareNonroutableTextRequest(evidence, profile(), { ...body, stop: '\ud800' }),
    InvalidCloudflareProtocol,
  );
});

test('exact model, alias and string-versus-array stop shapes do not create fallback or implicit defaults', () => {
  const stringStop = { ...body, stop: ' END ' },
    c = captureCloudflareNonroutableTextRequest(evidence, profile(), stringStop);
  assert.equal(JSON.parse(c.wire).stop, ' END ');
  const omitted: {
    stop?: string[];
    model: string;
    messages: typeof body.messages;
    maxTokens: number;
    stream: boolean;
  } = { ...body };
  delete omitted.stop;
  assert.equal(
    'stop' in
      JSON.parse(captureCloudflareNonroutableTextRequest(evidence, profile(), omitted).wire),
    false,
  );
  for (const ref of ['models-2', 'media-row-16', 'embedding_models-8', 'models-999'])
    assert.throws(
      () => captureCloudflareNonroutableTextRequest(evidence, profile(ref), body),
      InvalidCloudflareProtocol,
    );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(evidence, profile(), { ...body, model: 'different' }),
    InvalidCloudflareProtocol,
  );
  const n = Buffer.byteLength(c.wire);
  assert.doesNotThrow(() =>
    captureCloudflareNonroutableTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxWireBytes: n } },
      stringStop,
    ),
  );
  assert.throws(
    () =>
      captureCloudflareNonroutableTextRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: n - 1 } },
        stringStop,
      ),
    InvalidCloudflareProtocol,
  );
});

test('supplied selected choice, finish and richer response fields reject rather than coerce', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body),
    valid = JSON.parse(native(c.sourceModelId).toString()) as {
      model: string;
      choices: { index: unknown; message: Record<string, unknown>; finish_reason: unknown }[];
    };
  const choice = valid.choices[0];
  assert.ok(choice);
  for (const change of [
    { model: 'different' },
    { model: null },
    { choices: [] },
    { choices: [choice, choice] },
    { choices: [{ ...choice, index: '0' }] },
    { choices: [{ ...choice, finish_reason: ['stop'] }] },
    { choices: [{ ...choice, finish_reason: 'tool_calls' }] },
    {
      choices: [
        {
          ...choice,
          message: { role: 'assistant', content: 'Synthetic', reasoning_content: null },
        },
      ],
    },
    { choices: [{ ...choice, message: { role: 'assistant', content: '' } }] },
    { choices: [{ ...choice, message: { role: 'assistant', content: '\ud800' } }] },
    { partial: false },
    { status: 'completed' },
    { error: { message: 'Synthetic raw body must not escape' } },
  ])
    assert.throws(
      () => decodeCloudflareTextResponse(c, Buffer.from(JSON.stringify({ ...valid, ...change }))),
      {
        name: 'InvalidCloudflareProtocol',
        message: 'Invalid nonroutable Cloudflare source protocol',
      },
    );
  const absent = JSON.parse(native(c.sourceModelId).toString()) as Record<string, unknown>;
  delete absent.model;
  assert.equal(
    decodeCloudflareTextResponse(c, Buffer.from(JSON.stringify(absent))).modelIdentity,
    'request-bound-not-returned',
  );
  const truncated = decodeCloudflareTextResponse(
    c,
    native(c.sourceModelId, { choices: [{ ...choice, finish_reason: 'length' }] }),
  );
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.routable, false);
});

test('leading think guards match the actual lowercase source boundary while ordinary quoted tags remain data', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body);
  const response = (content: string) =>
    native(c.sourceModelId, {
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    });
  assert.throws(
    () => decodeCloudflareTextResponse(c, response('\u00a0<think>Synthetic</think>answer')),
    InvalidCloudflareProtocol,
  );
  for (const content of [
    'Quoted literal <think> mid-answer',
    '<thi',
    '<Think>literal source does not extract this case',
  ])
    assert.equal(decodeCloudflareTextResponse(c, response(content)).content, content);
});

test('missing, null, empty, partial and reported zero usage are observations, never neurons or free billing', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ prompt_tokens: 0 }, 'partial'],
    [{ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, 'reported'],
  ] as const) {
    const r = decodeCloudflareTextResponse(
      c,
      native(c.sourceModelId, value === undefined ? {} : { usage: value }),
    );
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.usage, 'unknown');
    assert.equal(r.tokenCompliance, 'not-measured');
    assert.equal(r.completion, 'not-established');
    if (value === undefined) assert.equal(r.nativeUsage.tokenCounts, undefined);
  }
  for (const x of [-1, 0.5, '0', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        decodeCloudflareTextResponse(c, native(c.sourceModelId, { usage: { total_tokens: x } })),
      InvalidCloudflareProtocol,
    );
});

test('decoded raw duplicate keys, invalid UTF8 and complete structure-output-projection bounds fail safely', () => {
  const c = captureCloudflareNonroutableTextRequest(evidence, profile(), body),
    raw = native(c.sourceModelId),
    dup = raw.toString().replace('"model":', '"model":"different","mo\\u0064el":');
  assert.equal(JSON.parse(dup).model, c.sourceModelId);
  assert.throws(() => decodeCloudflareTextResponse(c, Buffer.from(dup)), InvalidCloudflareProtocol);
  assert.throws(
    () => decodeCloudflareTextResponse(c, Buffer.from([0xc0, 0xaf])),
    InvalidCloudflareProtocol,
  );
  for (const key of [
    'maxResponseBytes',
    'maxJsonDepth',
    'maxJsonNodes',
    'maxOutputBytes',
    'maxProjectionBytes',
  ] as const) {
    const bounded = captureCloudflareNonroutableTextRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: 1 } },
      body,
    );
    assert.throws(() => decodeCloudflareTextResponse(bounded, raw), InvalidCloudflareProtocol);
  }
});

test('all41 Cloudflare model identities and original scope semantics stay separate from68 absent-platform credentials', () => {
  const data = JSON.parse(bytes.toString()) as {
    sourceModelRowCount: number;
    sourceCredentialRowCount: number;
    cloudflareModelRows: {
      rowRef: string;
      modality: string;
      keyRow: unknown;
      endpointScope: unknown;
      endpointScopeSource: string;
    }[];
    credentialRows: {
      platform: string;
      rowRef: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: unknown;
    }[];
  };
  assert.equal(data.sourceModelRowCount, 785);
  assert.equal(data.sourceCredentialRowCount, 68);
  const counts: Record<string, number> = {};
  for (const r of data.cloudflareModelRows) counts[r.modality] = (counts[r.modality] ?? 0) + 1;
  assert.deepEqual(counts, {
    chat: 18,
    embedding: 7,
    image: 6,
    audio: 3,
    decision: 4,
    transcription: 3,
  });
  assert.equal(new Set(data.cloudflareModelRows.map((r) => r.rowRef)).size, 41);
  assert.ok(data.cloudflareModelRows.every((r) => r.keyRow === null));
  assert.ok(
    data.cloudflareModelRows
      .filter((r) => r.modality === 'embedding')
      .every((r) => r.endpointScope === null && r.endpointScopeSource === 'column-absent'),
  );
  assert.ok(
    data.cloudflareModelRows
      .filter((r) => r.modality !== 'embedding')
      .every((r) => r.endpointScope === '' && r.endpointScopeSource === 'database-empty-string'),
  );
  assert.equal(data.credentialRows.length, 68);
  assert.equal(new Set(data.credentialRows.map((r) => r.platform)).size, 63);
  assert.equal(data.credentialRows.filter((r) => r.customIdentity !== null).length, 6);
  assert.equal(data.credentialRows.filter((r) => r.sourceEnabled).length, 67);
  assert.ok(data.credentialRows.every((r) => !r.effectiveEnabled));
  assert.equal(data.credentialRows.filter((r) => r.platform === 'cloudflare').length, 0);
});

test('evidence and request contexts reject forgery without treating data hashes as admission', () => {
  const p = profile(),
    input = { ...body },
    c = captureCloudflareNonroutableTextRequest(evidence, p, input);
  p.bounds.maxOutputBytes = 1;
  input.model = 'changed';
  assert.equal(
    decodeCloudflareTextResponse(c, native(c.sourceModelId)).content,
    'Synthetic answer',
  );
  assert.ok(Object.isFrozen(c.body.messages));
  assert.throws(
    () => captureCloudflareEvidence(Buffer.concat([bytes, Buffer.from(' ')])),
    InvalidCloudflareProtocol,
  );
  assert.throws(
    () => captureCloudflareNonroutableTextRequest({ ...evidence }, profile(), body),
    InvalidCloudflareProtocol,
  );
  for (const forged of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeCloudflareTextResponse(forged, native(c.sourceModelId)),
      InvalidCloudflareProtocol,
    );
  let touched = 0;
  const getters = {
    ...profile(),
    get sourceModelRef() {
      touched++;
      return 'models-21';
    },
  };
  assert.throws(
    () => captureCloudflareNonroutableTextRequest(evidence, getters, body),
    InvalidCloudflareProtocol,
  );
  assert.equal(touched, 0);
});

test('all18 nonroutable body-response paths never contact transport, resolve accounts or meter neurons', () => {
  const prior = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const row of fixture.cloudflareModelRows.filter((r) => r.modality === 'chat')) {
      const c = captureCloudflareNonroutableTextRequest(evidence, profile(row.rowRef), body);
      decodeCloudflareTextResponse(c, native(c.sourceModelId));
      assert.equal(c.target.routable, false);
    }
  } finally {
    globalThis.fetch = prior;
  }
  assert.equal(calls, 0);
});
