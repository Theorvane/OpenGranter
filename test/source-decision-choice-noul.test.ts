import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureSourceDecisionRequest,
  decodeSourceDecisionResponse,
  InvalidSourceDecisionProtocol,
} from '../src/providers/source-decision-choice-noul.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 8192,
  maxWireBytes: 8192,
  maxResponseBytes: 8192,
  maxProjectionBytes: 8192,
  maxJsonDepth: 16,
  maxJsonNodes: 500,
  maxQuestions: 4,
  maxIdentifierBytes: 100,
  maxIdentifierCharacters: 100,
  maxLabels: 5,
  maxLabelBytes: 100,
  maxLabelCharacters: 100,
  maxStateBytes: 2048,
  maxInstructionsBytes: 1024,
  maxCriteriaBytes: 1024,
  maxModelVersionBytes: 100,
};
function profile(sourceId: '53' | '54' | '55' | '56' = '53') {
  return {
    version: 'source-decision-choice-noul-v1',
    sourceId,
    clientModelAlias: 'chosen-decision',
    bounds: { ...bounds },
  };
}
const questions = {
  color: {
    type: 'choice',
    instructions: { task: 'pick a color' },
    criteria: { red: 'Red label', blue: 'Blue label' },
  },
  ready: { type: 'noul', instructions: 'Ready?' },
};
const input = { model: 'chosen-decision', state: { status: 'synthetic' }, questions };
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const native = (model = 'THX-01') => ({
  model,
  answers: {
    color: { type: 'choice', choice: 'red' },
    ready: { type: 'noul', noul: 0.25, confidence: 0.8 },
  },
});
test('exact source row/model/endpoint and HALX-vs-AISense transforms are separate data', () => {
  for (const [id, model, platform] of [
    ['53', 'THX-01', 'halx'],
    ['54', 'clef', 'aisense'],
    ['55', 'nimble', 'aisense'],
    ['56', 'tev1', 'aisense'],
  ] as const) {
    const c = captureSourceDecisionRequest(evidence, profile(id), input);
    assert.equal(c.sourceModelId, model);
    assert.equal(c.sourcePlatform, platform);
    const wire = JSON.parse(c.wire);
    assert.equal(wire.model, model);
    if (id === '53') {
      assert.equal(c.target.origin, 'https://api.hal-x.ai');
      assert.equal(c.target.path, '/v1/systemone');
      assert.equal(wire.state, JSON.stringify(input.state));
      assert.deepEqual(wire.questions.color, {
        type: 'choice',
        question: JSON.stringify(questions.color.instructions),
        criteria: questions.color.criteria,
      });
    } else {
      assert.equal(c.target.origin, 'https://aisenseapi.com');
      assert.equal(c.target.path, '/services/v1/decide');
      assert.deepEqual(wire.state, input.state);
      assert.deepEqual(wire.questions, questions);
    }
  }
});
test('native requested answers correlate, confidence absence stays unknown and judgment is not authority', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input),
    r = decodeSourceDecisionResponse(c, json(native()));
  assert.equal(r.sourceModelId, 'THX-01');
  assert.equal(r.answers.color?.value, 'red');
  assert.equal(r.answers.color?.confidence.state, 'absent');
  assert.equal(r.answers.ready?.value, 0.25);
  assert.equal(r.answers.ready?.confidence.value, 0.8);
  assert.equal(r.usage.state, 'absent');
  assert.equal(r.authority, 'non-authoritative-model-judgment');
  assert.equal(r.calibration, 'unknown');
});
test('raw duplicate decoded JSON keys reject before last-member normalization', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  const raw = JSON.stringify(native()).replace(
    '"model":"THX-01"',
    '"model":"wrong","mo\\u0064el":"THX-01"',
  );
  assert.throws(
    () => decodeSourceDecisionResponse(c, Buffer.from(raw)),
    InvalidSourceDecisionProtocol,
  );
});
test('empty native usage preserves an empty observation, never measured zero or partial counts', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  assert.equal(
    decodeSourceDecisionResponse(c, json({ ...native(), usage: {} })).usage.state,
    'empty',
  );
});
test('AISense nonobject states are wrapped, HALX JSON-stringifies instructions/state without changing originals', () => {
  for (const state of [0, false, ['synthetic'], 'text']) {
    const a = captureSourceDecisionRequest(evidence, profile('54'), { ...input, state }),
      h = captureSourceDecisionRequest(evidence, profile('53'), { ...input, state });
    assert.deepEqual(JSON.parse(a.wire).state, { message: state });
    assert.equal(
      JSON.parse(h.wire).state,
      typeof state === 'string' ? state : JSON.stringify(state),
    );
    assert.deepEqual(a.body.state, state);
  }
});
test('explicit unsupported source rows/score/extraction/auto/extra options reject rather than coerce', () => {
  for (const change of [
    { model: 'auto' },
    { model: 'other' },
    { state: null },
    { state: '' },
    { questions: {} },
    { questions: { x: { type: 'score', instructions: 'score' } } },
    { fields: { x: { type: 'text' } } },
    { origin: 'https://caller.invalid' },
    { allow: true },
  ])
    assert.throws(
      () => captureSourceDecisionRequest(evidence, profile(), { ...input, ...change }),
      InvalidSourceDecisionProtocol,
    );
  for (const sourceId of ['30', '31', '32', '50', '57'])
    assert.throws(
      () => captureSourceDecisionRequest(evidence, { ...profile(), sourceId }, input),
      InvalidSourceDecisionProtocol,
    );
  assert.throws(
    () =>
      captureSourceDecisionRequest(evidence, profile(), {
        ...input,
        questions: { x: { type: 'choice', instructions: 'x', criteria: {} } },
      }),
    InvalidSourceDecisionProtocol,
  );
  assert.throws(
    () =>
      captureSourceDecisionRequest(evidence, profile(), {
        ...input,
        questions: { x: { type: 'noul', instructions: 'x', extra: 'not stripped' } },
      }),
    InvalidSourceDecisionProtocol,
  );
});
test('native model/type/answer count/choice/range/extra fields and source score responses reject', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  for (const body of [
    { ...native(), model: 'other' },
    { answers: native().answers },
    { ...native(), answers: {} },
    { ...native(), answers: { ...native().answers, extra: { type: 'noul', noul: 0 } } },
    {
      ...native(),
      answers: { ...native().answers, color: { type: 'choice', choice: 'not-requested' } },
    },
    { ...native(), answers: { ...native().answers, ready: { type: 'noul', noul: -0.1 } } },
    { ...native(), answers: { ...native().answers, ready: { type: 'noul', noul: 1.1 } } },
    { ...native(), answers: { ...native().answers, ready: { type: 'score', score: 1 } } },
    {
      ...native(),
      answers: { ...native().answers, ready: { type: 'noul', noul: 0.5, allow: true } },
    },
    { ...native(), allow: true },
  ])
    assert.throws(() => decodeSourceDecisionResponse(c, json(body)), InvalidSourceDecisionProtocol);
});
test('confidence missing/null/explicit zero are distinct and never imply calibration', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [0, 'reported'],
  ] as const) {
    const n = native();
    const ready = {
      type: 'noul',
      noul: 0.4,
      ...(value === undefined ? {} : { confidence: value }),
    };
    const r = decodeSourceDecisionResponse(c, json({ ...n, answers: { ...n.answers, ready } }));
    assert.equal(r.answers.ready?.confidence.state, state);
    assert.equal(r.calibration, 'unknown');
    if (value === 0) assert.equal(r.answers.ready?.confidence.value, 0);
  }
  for (const value of [-1, 1.1, '0.8', {}, true])
    assert.throws(
      () =>
        decodeSourceDecisionResponse(
          c,
          json({
            ...native(),
            answers: { ...native().answers, ready: { type: 'noul', noul: 0.5, confidence: value } },
          }),
        ),
      InvalidSourceDecisionProtocol,
    );
  assert.throws(
    () =>
      decodeSourceDecisionResponse(
        c,
        Buffer.from(JSON.stringify(native()).replace('"confidence":0.8', '"confidence":1e999')),
      ),
    InvalidSourceDecisionProtocol,
  );
});
test('usage absent/null/empty/partial/real zero observations never become billed money', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  for (const [usage, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ input_tokens: 0 }, 'partial'],
    [{ input_tokens: 0, output_tokens: 0 }, 'reported'],
  ] as const) {
    const r = decodeSourceDecisionResponse(
      c,
      json({ ...native(), ...(usage === undefined ? {} : { usage }) }),
    );
    assert.equal(r.usage.state, state);
    assert.equal(r.usage.monetaryCost, 'unknown');
    if (state === 'partial') {
      assert.equal(r.usage.inputTokens, 0);
      assert.equal(r.usage.outputTokens, undefined);
    }
  }
  for (const usage of [
    { input_tokens: -1 },
    { input_tokens: 0.1 },
    { input_tokens: Number.MAX_SAFE_INTEGER + 1 },
    { input_tokens: '0' },
    { input_tokens: null },
    { input_tokens: 0, cost: 0 },
  ])
    assert.throws(
      () => decodeSourceDecisionResponse(c, json({ ...native(), usage })),
      InvalidSourceDecisionProtocol,
    );
});
test('duplicate decoded keys at every native nesting level cannot rescue overwritten malformed evidence', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input),
    base = JSON.stringify(native());
  for (const raw of [
    base.replace('"model":"THX-01"', '"model":"other","model":"THX-01"'),
    base.replace('"noul":0.25', '"noul":2,"no\\u0075l":0.25'),
    base.replace('"confidence":0.8', '"confidence":"bad","confidence":0.8'),
    base.replace('"color":', '"co\\u006cor":{},"color":'),
    base.replace('"type":"choice"', '"type":"score","ty\\u0070e":"choice"'),
  ])
    assert.throws(
      () => decodeSourceDecisionResponse(c, Buffer.from(raw)),
      InvalidSourceDecisionProtocol,
    );
});
test('strict JSON grammar and UTF8 reject malformed literals, commas, escapes, depth, trailing data and surrogate strings', () => {
  const c = captureSourceDecisionRequest(evidence, profile(), input),
    base = JSON.stringify(native());
  for (const raw of [
    'null',
    '[]',
    `${base}true`,
    `${base},`,
    base.replace('"model":', '"model" : undefined, "other":'),
    base.replace('0.25', '01'),
    base.replace('0.25', '+1'),
    base.replace('"THX-01"', '"\\x54HX-01"'),
    base.replace('"THX-01"', '"\\ud800"'),
    base.replace('"answers":{', '"answers":{,'),
    base.replace('"model":"THX-01"', '"model":"THX-01",'),
  ])
    assert.throws(
      () => decodeSourceDecisionResponse(c, Buffer.from(raw)),
      InvalidSourceDecisionProtocol,
    );
  assert.throws(
    () => decodeSourceDecisionResponse(c, Buffer.from([0xc3, 0x28])),
    InvalidSourceDecisionProtocol,
  );
});
test('full JSON request/depth/nodes/wire/response/projection limits fail independently', () => {
  for (const [key, value] of [
    ['maxInputBytes', 10],
    ['maxWireBytes', 10],
    ['maxJsonDepth', 1],
    ['maxJsonNodes', 1],
    ['maxQuestions', 1],
    ['maxStateBytes', 2],
    ['maxInstructionsBytes', 2],
    ['maxCriteriaBytes', 2],
    ['maxIdentifierBytes', 2],
    ['maxIdentifierCharacters', 2],
    ['maxLabels', 1],
    ['maxLabelBytes', 2],
    ['maxLabelCharacters', 2],
  ] as const)
    assert.throws(
      () =>
        captureSourceDecisionRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: value } },
          input,
        ),
      InvalidSourceDecisionProtocol,
    );
  const c = captureSourceDecisionRequest(evidence, profile(), input);
  assert.throws(
    () =>
      decodeSourceDecisionResponse(
        c,
        Buffer.from(
          JSON.stringify(native()).replace(
            '"answers":',
            `"extra":${JSON.stringify({ a: { a: { a: { a: { a: 1 } } } } })},"answers":`,
          ),
        ),
      ),
    InvalidSourceDecisionProtocol,
  );
  for (const [key, value] of [
    ['maxResponseBytes', 2],
    ['maxProjectionBytes', 2],
    ['maxModelVersionBytes', 2],
  ] as const) {
    const limited = captureSourceDecisionRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
    );
    assert.throws(
      () =>
        decodeSourceDecisionResponse(limited, json({ ...native(), model_version: 'long-version' })),
      InvalidSourceDecisionProtocol,
    );
  }
});
test('immutable data snapshots reject forged captures and unicode requests, with no global fetch', () => {
  const p = profile(),
    i = { ...input, state: { status: 'synthetic' } },
    c = captureSourceDecisionRequest(evidence, p, i);
  i.state.status = 'changed';
  p.bounds.maxQuestions = 1;
  assert.deepEqual(c.body.state, { status: 'synthetic' });
  assert.equal(Object.isFrozen(c.body.questions), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeSourceDecisionResponse(fake, json(native())),
      InvalidSourceDecisionProtocol,
    );
  assert.throws(
    () => captureSourceDecisionRequest(evidence, profile(), { ...input, state: '\ud800' }),
    InvalidSourceDecisionProtocol,
  );
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected');
  }) as typeof fetch;
  try {
    decodeSourceDecisionResponse(c, json(native()));
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = old;
  }
});
test('reusable raw JSON boundary enforces limits before model validation and preserves valid JSON shapes', async () => {
  const module = await import('../src/providers/source-decision-choice-noul.ts');
  const decode = Reflect.get(module, 'decodeSourceDecisionJson') as (
    input: Uint8Array,
    limits: unknown,
  ) => unknown;
  assert.equal(typeof decode, 'function');
  const limits = { maxResponseBytes: 2048, maxJsonDepth: 8, maxJsonNodes: 100 };
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        decode(json({ a: [true, false, null, -1.2e3, { x: 'escaped "quote" 😀' }] }), limits),
      ),
    ),
    { a: [true, false, null, -1200, { x: 'escaped "quote" 😀' }] },
  );
  for (const [body, limit] of [
    [{ a: { b: { c: 0 } } }, { ...limits, maxJsonDepth: 2 }],
    [{ a: [0, 1, 2] }, { ...limits, maxJsonNodes: 3 }],
    [{ x: '界' }, { ...limits, maxResponseBytes: 3 }],
  ] as const)
    assert.throws(() => decode(json(body), limit), InvalidSourceDecisionProtocol);
  assert.throws(
    () => decode(Buffer.from('{"a":0,"\\u0061":1}'), limits),
    InvalidSourceDecisionProtocol,
  );
  assert.throws(
    () => decode(json({}), { ...limits, maxJsonNodes: Infinity }),
    InvalidSourceDecisionProtocol,
  );
});
test('all nine preserved decision source identities remain represented; unsupported facets do not retire rows', () => {
  const rows = evidence.rows.filter((row) => row.modality === 'decision');
  assert.deepEqual(
    rows.map((row) => row.sourceId),
    ['30', '31', '32', '50', '53', '54', '55', '56', '57'],
  );
  for (const row of rows) {
    assert.equal(row.enabled, 1);
    assert.equal(row.keyRef, null);
    assert.equal(row.endpointScope.state, 'empty');
    assert.equal(row.destinationRouteReady, false);
  }
});

test('one leading UTF8 signature is tolerated, all bytes count and other BOM positions remain data or deny', async () => {
  const { decodeSourceDecisionJson } = await import(
    '../src/providers/source-decision-choice-noul.ts'
  );
  const limits = { maxResponseBytes: 8192, maxJsonDepth: 16, maxJsonNodes: 500 };
  const signature = Buffer.from([0xef, 0xbb, 0xbf]);
  const raw = json({ a: 1 });
  assert.equal(decodeSourceDecisionJson(Buffer.concat([signature, raw]), limits).a, 1);
  const capture = captureSourceDecisionRequest(evidence, profile(), input);
  assert.equal(
    decodeSourceDecisionResponse(capture, Buffer.concat([signature, json(native())])).sourceModelId,
    'THX-01',
  );
  assert.equal(decodeSourceDecisionJson(raw, { ...limits, maxResponseBytes: raw.length }).a, 1);
  assert.throws(
    () =>
      decodeSourceDecisionJson(Buffer.concat([signature, raw]), {
        ...limits,
        maxResponseBytes: raw.length,
      }),
    InvalidSourceDecisionProtocol,
  );
  const character = String.fromCodePoint(0xfeff);
  assert.equal(decodeSourceDecisionJson(json({ a: character }), limits).a, character);
  for (const bytes of [
    Buffer.concat([signature, signature, raw]),
    Buffer.concat([Buffer.from(' '), signature, raw]),
    Buffer.concat([raw, signature]),
    Buffer.concat([signature, Buffer.from([0xc3, 0x28])]),
    Buffer.concat([signature, Buffer.from('{"a":0,"a":1}')]),
  ])
    assert.throws(() => decodeSourceDecisionJson(bytes, limits), InvalidSourceDecisionProtocol);
});
