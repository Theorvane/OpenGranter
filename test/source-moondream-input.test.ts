import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureMoondreamEvidence,
  captureMoondreamRequest,
  decodeMoondreamResponse,
  InvalidMoondreamProtocol,
} from '../src/providers/source-moondream-input.ts';

const evidence = captureMoondreamEvidence(
  readFileSync(new URL('./fixtures/freellmapi-moondream/evidence.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 32768,
  maxWireBytes: 32768,
  maxHistoryBytes: 24000,
  maxMessages: 8,
  maxBlocksPerMessage: 8,
  maxTextBytes: 1024,
  maxTextCharacters: 512,
  maxOutputTokens: 128,
  maxResponseBytes: 8192,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxOutputBytes: 4096,
  maxProjectionBytes: 8192,
};
function profile(sourceModelRef = 'models-438', version = 'source-moondream-text-v1') {
  return {
    version,
    sourceModelRef,
    clientModelAlias: 'chosen-moondream',
    bounds: {
      ...bounds,
      ...(version === 'source-moondream-inline-image-data-v1'
        ? { maxImageEncodedBytes: 12000, maxImageDecodedBytes: 8192 }
        : {}),
    },
  };
}
const input = {
  model: 'chosen-moondream',
  messages: [
    { role: 'system', content: 'Synthetic system' },
    { role: 'user', content: ['Synthetic first', { type: 'text', text: 'Synthetic second' }] },
  ],
  maxTokens: 128,
  stream: false,
  reasoningEffort: 'none',
};
const png = readFileSync(new URL('./fixtures/inline-png/paeth.png', import.meta.url));
const dataUrl = (bytes: Uint8Array = png) =>
  `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
const imageInput = (url = dataUrl()) => ({
  ...input,
  messages: [
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Synthetic question' },
        { type: 'image_url', image_url: { url } },
      ],
    },
  ],
});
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

test('two exact native models capture explicit reasoning-off/output selector and text-block semantics', () => {
  assert.equal(evidence.modelCount, 2);
  assert.equal(evidence.credentialRowCount, 68);
  for (const [ref, model] of [
    ['models-438', 'moondream3.1-9B-A2B'],
    ['models-439', 'moondream3-preview'],
  ] as const) {
    const c = captureMoondreamRequest(evidence, profile(ref), input);
    assert.equal(c.sourceModelRef, ref);
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-17');
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(c.capabilityProposal, 'nonstream-text');
    assert.deepEqual(c.imageValidationEvidence, { state: 'not-present' });
    assert.equal(c.target.origin, 'https://api.moondream.ai');
    assert.equal(c.target.path, '/v1/chat/completions');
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
      max_completion_tokens: 128,
      reasoning: false,
    });
  }
});
test('separate inline-data tag explicitly says not-validated, even for supplied non-PNG opaque bytes', () => {
  for (const bytes of [png, Buffer.from('opaque bytes, not a PNG container')]) {
    const url = dataUrl(bytes),
      c = captureMoondreamRequest(
        evidence,
        profile('models-438', 'source-moondream-inline-image-data-v1'),
        imageInput(url),
      );
    assert.equal(c.capabilityProposal, 'nonstream-one-inline-image-data');
    assert.deepEqual(c.imageValidationEvidence, {
      state: 'not-validated',
      bytesProvided: true,
      declaredMime: 'image/png',
      encodedBytes: Buffer.byteLength(url),
      decodedBytes: bytes.length,
    });
    assert.equal(JSON.parse(c.wire).messages[0].content[1].image_url.url, url);
  }
  assert.throws(
    () => captureMoondreamRequest(evidence, profile(), imageInput()),
    InvalidMoondreamProtocol,
  );
  assert.throws(
    () =>
      captureMoondreamRequest(
        evidence,
        profile('models-438', 'source-moondream-inline-image-data-v1'),
        input,
      ),
    InvalidMoondreamProtocol,
  );
});
test('supplied native text/zero-token observations do not certify execution, quality or billing', () => {
  const c = captureMoondreamRequest(evidence, profile(), input);
  const r = decodeMoondreamResponse(c, native(c.sourceModelId));
  assert.equal(r.content, 'Synthetic supplied text');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.nativeUsage.state, 'reported');
  assert.equal(r.completion, 'not-established');
  assert.equal(r.quality, 'not-measured');
  assert.throws(
    () => decodeMoondreamResponse(c, native('different-model')),
    InvalidMoondreamProtocol,
  );
  assert.throws(
    () => decodeMoondreamResponse({ ...c }, native(c.sourceModelId)),
    InvalidMoondreamProtocol,
  );
});

test('canonical inline data URL rejects final line terminators rather than accepting a regex prefix', () => {
  for (const suffix of ['\n', '\r', '\r\n', '\u2028', '\u2029']) {
    assert.throws(
      () =>
        captureMoondreamRequest(
          evidence,
          profile('models-438', 'source-moondream-inline-image-data-v1'),
          imageInput(dataUrl() + suffix),
        ),
      InvalidMoondreamProtocol,
    );
  }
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
  c: ReturnType<typeof captureMoondreamRequest>,
  change: (body: NativeBody) => void,
) {
  const body = JSON.parse(native(c.sourceModelId).toString()) as NativeBody;
  change(body);
  return Buffer.from(JSON.stringify(body));
}
test('inline grammar rejects all remote/file/authority-less URLs, unsupported MIME and noncanonical/control encodings', () => {
  for (const url of [
    'https://example.invalid/image.png',
    'https:example.invalid/image.png',
    'https:/example.invalid/image.png',
    'file:///synthetic-image.png',
    'data:image/jpeg;base64,AA==',
    'data:image/svg+xml;base64,AA==',
    'DATA:image/png;base64,AA==',
    'data:image/png;base64,',
    'data:image/png;base64,AA',
    'data:image/png;base64,AB==',
    'data:image/png;base64,AA%3D%3D',
    'data:image/png;base64,A A==',
    'data:image/png;base64,AA===',
    'data:image/png;base64,AA==?x=1',
    'data:image/png;base64,AA==\u0000',
    'data:image/png;base64,한',
  ]) {
    assert.throws(
      () =>
        captureMoondreamRequest(
          evidence,
          profile('models-438', 'source-moondream-inline-image-data-v1'),
          imageInput(url),
        ),
      InvalidMoondreamProtocol,
    );
  }
});
test('one image is counted across full history and user roles without silent normalization or dropping', () => {
  const p = profile('models-438', 'source-moondream-inline-image-data-v1'),
    single = imageInput();
  for (const bad of [
    { ...single, messages: [...single.messages, ...single.messages] },
    { ...single, messages: [{ ...single.messages[0], role: 'assistant' }] },
    { ...single, messages: [{ ...single.messages[0], role: 'system' }] },
    {
      ...single,
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: dataUrl(), detail: 'low' } }],
        },
      ],
    },
  ])
    assert.throws(() => captureMoondreamRequest(evidence, p, bad), InvalidMoondreamProtocol);
  const onlyImage = {
    ...single,
    messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: dataUrl() } }] }],
  };
  assert.equal(
    captureMoondreamRequest(evidence, p, onlyImage).imageValidationEvidence.state,
    'not-validated',
  );
});
test('encoded/decoded byte budgets and all serialized history/wire/count/text caps have exact controls', () => {
  const p = profile('models-438', 'source-moondream-inline-image-data-v1'),
    url = dataUrl();
  p.bounds.maxImageEncodedBytes = Buffer.byteLength(url);
  p.bounds.maxImageDecodedBytes = png.length;
  assert.equal(
    captureMoondreamRequest(evidence, p, imageInput()).imageValidationEvidence.state,
    'not-validated',
  );
  p.bounds.maxImageEncodedBytes--;
  assert.throws(() => captureMoondreamRequest(evidence, p, imageInput()), InvalidMoondreamProtocol);
  p.bounds.maxImageEncodedBytes++;
  p.bounds.maxImageDecodedBytes--;
  assert.throws(() => captureMoondreamRequest(evidence, p, imageInput()), InvalidMoondreamProtocol);
  for (const [key, value] of [
    ['maxInputBytes', 1],
    ['maxWireBytes', 1],
    ['maxHistoryBytes', 1],
    ['maxMessages', 1],
    ['maxBlocksPerMessage', 1],
    ['maxTextBytes', 1],
    ['maxTextCharacters', 1],
  ] as const) {
    const narrow = profile();
    narrow.bounds[key] = value;
    assert.throws(() => captureMoondreamRequest(evidence, narrow, input), InvalidMoondreamProtocol);
  }
  const minimal = profile('models-438', 'source-moondream-inline-image-data-v1');
  minimal.bounds.maxImageDecodedBytes = 1;
  minimal.bounds.maxImageEncodedBytes = 26;
  const c = captureMoondreamRequest(evidence, minimal, imageInput('data:image/png;base64,AA=='));
  assert.equal(c.imageValidationEvidence.state, 'not-validated');
});
test('role/alias/namespace/limits/reasoning/stream/tools/stops and unsupported intent never get source rescues', () => {
  for (const change of [
    { model: 'auto' },
    { model: 'wrong' },
    { maxTokens: 0 },
    { maxTokens: 129 },
    { stream: true },
    { reasoningEffort: 'high' },
    { tools: [] },
    { tool_choice: 'none' },
    { stop: [] },
    { temperature: 1 },
    { response_format: { type: 'text' } },
    { url: 'https://caller.invalid' },
    { headers: { headerNames: ['Authorization'] } },
    { messages: [{ role: 'developer', content: 'text' }] },
    { messages: [{ role: 'tool', content: 'text' }] },
    { messages: [{ role: 'user', content: 'text', name: 'hidden' }] },
    { messages: [{ role: 'user', content: '\ud800' }] },
  ])
    assert.throws(
      () => captureMoondreamRequest(evidence, profile(), { ...input, ...change }),
      InvalidMoondreamProtocol,
    );
  for (const key of ['model', 'maxTokens', 'stream', 'reasoningEffort', 'messages']) {
    const body: Record<string, unknown> = { ...input };
    delete body[key];
    assert.throws(
      () => captureMoondreamRequest(evidence, profile(), body),
      InvalidMoondreamProtocol,
    );
  }
  for (const sourceModelRef of ['models-2', 'credential-row-17', 'models-363'])
    assert.throws(
      () => captureMoondreamRequest(evidence, profile(sourceModelRef), input),
      InvalidMoondreamProtocol,
    );
});
test('native selected-content/finish/model/partial/error states deny, including richer reasoning off-profile', () => {
  const c = captureMoondreamRequest(evidence, profile(), input);
  for (const change of [
    (b: NativeBody) => delete b.model,
    (b: NativeBody) => (b.model = 'wrong'),
    (b: NativeBody) => b.choices.push(b.choices[0]),
    (b: NativeBody) => (b.choices[0].index = '0'),
    (b: NativeBody) => (b.choices[0].finish_reason = ['stop']),
    (b: NativeBody) => (b.choices[0].finish_reason = 'tool_calls'),
    (b: NativeBody) => (b.choices[0].message.role = 'user'),
    (b: NativeBody) => (b.choices[0].message.content = []),
    (b: NativeBody) => (b.choices[0].message.reasoning = 'richer'),
    (b: NativeBody) => (b.choices[0].message.reasoning_content = 'richer'),
    (b: NativeBody) => (b.choices[0].message.tool_calls = []),
    (b: NativeBody) => (b.choices[0].partial = true),
    (b: NativeBody) => (b.error = { message: 'raw-private-upstream' }),
    (b: NativeBody) => (b.errors = ['raw-private-upstream']),
    (b: NativeBody) => (b.partial = true),
  ])
    assert.throws(() => decodeMoondreamResponse(c, changed(c, change)), InvalidMoondreamProtocol);
});
test('source empty length and literal whitespace output stay truncation observations, never execution proof', () => {
  const c = captureMoondreamRequest(evidence, profile(), input);
  assert.throws(
    () =>
      decodeMoondreamResponse(
        c,
        changed(c, (b) => (b.choices[0].message.content = '')),
      ),
    InvalidMoondreamProtocol,
  );
  const r = decodeMoondreamResponse(
    c,
    changed(c, (b) => {
      b.choices[0].message.content = '';
      b.choices[0].finish_reason = 'length';
    }),
  );
  assert.equal(r.content, '');
  assert.equal(r.truncated, true);
  assert.equal(r.completion, 'not-established');
  assert.equal(r.visionTaskExecution, 'not-established');
  const literal = '  source output\n ';
  assert.equal(
    decodeMoondreamResponse(
      c,
      changed(c, (b) => (b.choices[0].message.content = literal)),
    ).content,
    literal,
  );
});
test('reported usage absence/null/empty/partial/zero does not infer billed/free usage or token compliance', () => {
  const c = captureMoondreamRequest(evidence, profile(), input);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ prompt_tokens: 0 }, 'partial'],
    [{ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, 'reported'],
    [{ unknown_units: 5 }, 'partial'],
  ] as const) {
    const r = decodeMoondreamResponse(
      c,
      changed(c, (b) => {
        if (value === undefined) delete b.usage;
        else b.usage = value;
      }),
    );
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.usage, 'unknown');
    assert.equal(r.tokenCompliance, 'not-measured');
    assert.equal(r.finalInferenceProvider, 'unknown-unapproved');
  }
  for (const value of [-1, 0.5, null, '0', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        decodeMoondreamResponse(
          c,
          changed(c, (b) => (b.usage = { completion_tokens: value })),
        ),
      InvalidMoondreamProtocol,
    );
});
test('raw decoded duplicates deny even when ordinary JSON would retain a fully valid native completion', () => {
  const c = captureMoondreamRequest(evidence, profile(), input),
    valid = native(c.sourceModelId).toString();
  for (const key of ['model', `m${String.fromCharCode(92)}u006fdel`]) {
    const raw = Buffer.from(`{"${key}":"wrong",${valid.slice(1)}`);
    assert.deepEqual(JSON.parse(raw.toString()), JSON.parse(valid));
    assert.throws(() => decodeMoondreamResponse(c, raw), InvalidMoondreamProtocol);
  }
  const dup = Buffer.from(valid.replace('"content":', '"content":"wrong","content":'));
  assert.deepEqual(JSON.parse(dup.toString()), JSON.parse(valid));
  assert.throws(() => decodeMoondreamResponse(c, dup), InvalidMoondreamProtocol);
});
test('response/depth/node/projection/UTF8 bounds and all-byte BOM policy keep native errors constant', () => {
  for (const [key, value] of [
    ['maxResponseBytes', 1],
    ['maxJsonDepth', 1],
    ['maxJsonNodes', 1],
    ['maxOutputBytes', 1],
    ['maxProjectionBytes', 1],
  ] as const) {
    const p = profile();
    p.bounds[key] = value;
    const c = captureMoondreamRequest(evidence, p, input);
    assert.throws(
      () => decodeMoondreamResponse(c, native(c.sourceModelId)),
      (e: unknown) =>
        e instanceof InvalidMoondreamProtocol && e.message === 'Invalid Moondream source protocol',
    );
  }
  const c = captureMoondreamRequest(evidence, profile(), input),
    valid = native(c.sourceModelId);
  assert.equal(
    decodeMoondreamResponse(c, Buffer.concat([Buffer.from([239, 187, 191]), valid])).content,
    'Synthetic supplied text',
  );
  for (const bad of [Buffer.from([255]), Buffer.concat([valid, Buffer.from('x')])])
    assert.throws(() => decodeMoondreamResponse(c, bad), InvalidMoondreamProtocol);
  const p = profile();
  p.bounds.maxResponseBytes = valid.length;
  assert.throws(
    () =>
      decodeMoondreamResponse(
        captureMoondreamRequest(evidence, p, input),
        Buffer.concat([Buffer.from([239, 187, 191]), valid]),
      ),
    InvalidMoondreamProtocol,
  );
});
test('source namespaces, complete rows, mutable proposals and copied captures never become approval', () => {
  const bytes = readFileSync(
    new URL('./fixtures/freellmapi-moondream/evidence.json.txt', import.meta.url),
  );
  assert.throws(
    () => captureMoondreamEvidence(Buffer.concat([bytes, Buffer.from(' ')])),
    InvalidMoondreamProtocol,
  );
  assert.throws(
    () => captureMoondreamRequest({ ...evidence }, profile(), input),
    InvalidMoondreamProtocol,
  );
  const d = JSON.parse(bytes.toString()) as {
    credentialRows: Array<{
      sourceId: string;
      rowRef: string;
      platform: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: string | null;
    }>;
    models: Array<{
      rowRef: string;
      sourceModelId: string;
      keyRow: null;
      endpointScope: string;
      declaredVision: boolean;
    }>;
  };
  assert.equal(d.credentialRows.length, 68);
  assert.equal(d.credentialRows.filter((x) => x.customIdentity !== null).length, 6);
  assert.equal(d.credentialRows.filter((x) => x.sourceEnabled).length, 67);
  assert.ok(d.credentialRows.every((x) => !x.effectiveEnabled));
  assert.equal(
    d.credentialRows.find((x) => x.platform === 'moondream')?.rowRef,
    'credential-row-17',
  );
  assert.equal(d.credentialRows.find((x) => x.platform === 'kilo')?.rowRef, 'credential-row-2');
  assert.equal(d.models.length, 2);
  assert.ok(d.models.every((x) => x.keyRow === null && x.endpointScope === '' && x.declaredVision));
  const p = profile(),
    c = captureMoondreamRequest(evidence, p, input);
  p.bounds.maxOutputBytes = 1;
  assert.equal(
    decodeMoondreamResponse(c, native(c.sourceModelId)).content,
    'Synthetic supplied text',
  );
  assert.throws(() => Object.assign(c.target, { origin: 'https://caller.invalid' }), TypeError);
  assert.throws(
    () => decodeMoondreamResponse(JSON.parse(JSON.stringify(c)), native(c.sourceModelId)),
    InvalidMoondreamProtocol,
  );
});
test('both exact models and profile tags make zero fetches or URI probes', () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    throw Error('forbidden');
  };
  try {
    for (const ref of ['models-438', 'models-439']) {
      const c = captureMoondreamRequest(
        evidence,
        profile(ref, 'source-moondream-inline-image-data-v1'),
        imageInput(),
      );
      const r = decodeMoondreamResponse(c, native(c.sourceModelId));
      assert.equal(r.imageValidationEvidence.state, 'not-validated');
      assert.equal(r.visionTaskExecution, 'not-established');
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('same-path dependencies and synthetic PNG copy are pinned, not inherited image validity or authority', () => {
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
      './fixtures/freellmapi-moondream/evidence.json.txt',
      'e5326fead226e6b42543d32132adb53e3fca3714ff810e10b158783ad956e78b',
    ],
    [
      './fixtures/inline-png/paeth.png',
      'f569ac8af55a2e0cc382800dc913a6b9868b974b3b0d0e23e5f6b8207d975f46',
    ],
  ] as const)
    assert.equal(
      createHash('sha256')
        .update(readFileSync(new URL(path, import.meta.url)))
        .digest('hex'),
      expected,
    );
  let getters = 0;
  const unsafe = { ...input };
  Object.defineProperty(unsafe, 'messages', {
    get() {
      getters++;
      throw Error('private getter');
    },
    enumerable: true,
  });
  assert.throws(
    () => captureMoondreamRequest(evidence, profile(), unsafe),
    InvalidMoondreamProtocol,
  );
  assert.equal(getters, 0);
});
