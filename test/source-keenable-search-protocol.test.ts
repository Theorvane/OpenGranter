import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureKeenableSearchRequest,
  decodeKeenableSearchResponse,
  InvalidKeenableSearchProtocol,
} from '../src/providers/source-keenable-search-protocol.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 4096,
  maxQueryBytes: 100,
  maxQueryCharacters: 100,
  maxWireBytes: 1024,
  maxResponseBytes: 8192,
  maxRawResults: 20,
  maxResults: 3,
  maxFieldBytes: 2048,
  maxTitleCharacters: 100,
  maxContentCharacters: 100,
  maxUrlBytes: 1000,
  maxProjectionBytes: 4096,
};
function profile(mode: 'anonymous' | 'authenticated' = 'anonymous') {
  return {
    version: 'source-keenable-search-v1',
    sourceId: '52',
    clientEngineAlias: 'chosen-search',
    mode,
    bounds: { ...bounds },
  };
}
const input = {
  engine: 'chosen-search',
  query: 'synthetic query',
  topic: 'general',
  maxResults: 2,
  includeAnswer: false,
};
test('exact source explicit public/keyed framing and no secret-bearing output', () => {
  for (const mode of ['anonymous', 'authenticated'] as const) {
    const capture = captureKeenableSearchRequest(evidence, profile(mode), input);
    assert.equal(capture.target.origin, 'https://api.keenable.ai');
    assert.equal(capture.target.path, mode === 'anonymous' ? '/v1/search/public' : '/v1/search');
    assert.deepEqual(JSON.parse(capture.wire), { query: 'synthetic query', max_results: 2 });
    assert.deepEqual(
      capture.target.headerNames,
      mode === 'anonymous'
        ? ['Content-Type', 'X-Keenable-Title']
        : ['Content-Type', 'X-Keenable-Title', 'X-API-Key'],
    );
    assert.deepEqual(capture.target.publicHeaderValues, { 'X-Keenable-Title': 'freellmapi' });
  }
});
test('native slice, fallback strings/entities and generated rank are source-derived', () => {
  const c = captureKeenableSearchRequest(evidence, profile(), input);
  const r = decodeKeenableSearchResponse(
    c,
    Buffer.from(
      JSON.stringify({
        results: [
          { title: '', url: 'https://example.invalid/a', snippet: '', description: 'A &amp; B' },
          { title: 'Second', url: 'https://example.invalid/b', snippet: 'native' },
          { url: 'https:bad.invalid', snippet: 'not selected' },
        ],
      }),
    ),
  );
  assert.equal(r.results.length, 2);
  assert.equal(r.results[0]?.title, 'https://example.invalid/a');
  assert.equal(r.results[0]?.content, 'A & B');
  assert.deepEqual(
    r.results.map((x) => x.score),
    [1, 0.5],
  );
  assert.equal(r.usage, 'unknown');
});
test('malformed authority display URLs fail closed without fetching', () => {
  const c = captureKeenableSearchRequest(evidence, profile(), input);
  for (const url of [
    'https:example.invalid/path',
    'https:/example.invalid/path',
    'https:///example.invalid',
    'https://@example.invalid',
    'https://example.invalid\\path',
    ' https://example.invalid',
    'https://example.invalid/\n',
  ])
    assert.throws(
      () => decodeKeenableSearchResponse(c, Buffer.from(JSON.stringify({ results: [{ url }] }))),
      InvalidKeenableSearchProtocol,
    );
  for (const url of ['https://example.invalid/a%20b?q=%2F', 'http://[2001:db8::1]:8080/a'])
    assert.equal(
      decodeKeenableSearchResponse(c, Buffer.from(JSON.stringify({ results: [{ url }] })))
        .results[0]?.url,
      url,
    );
});
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
test('unsupported intent/alias/mode/schema and forged evidence deny before any transport', () => {
  for (const change of [
    { topic: 'news' },
    { includeAnswer: true },
    { engine: 'auto' },
    { engine: 'other' },
    { maxResults: 4 },
    { maxResults: 0 },
    { query: '  ' },
    { query: '\ud800' },
    { origin: 'https://caller.invalid' },
    { headers: { 'X-API-Key': 'synthetic-forbidden' } },
  ])
    assert.throws(
      () => captureKeenableSearchRequest(evidence, profile(), { ...input, ...change }),
      InvalidKeenableSearchProtocol,
    );
  for (const change of [
    { mode: 'guessed' },
    { sourceId: '27' },
    { clientEngineAlias: 'auto' },
    { bounds: { ...bounds, maxResults: 0 } },
  ])
    assert.throws(
      () => captureKeenableSearchRequest(evidence, { ...profile(), ...change }, input),
      InvalidKeenableSearchProtocol,
    );
  assert.throws(
    () => captureKeenableSearchRequest(JSON.parse(JSON.stringify(evidence)), profile(), input),
    InvalidKeenableSearchProtocol,
  );
});
test('full input/query UTF8/wire payload bounds are independent', () => {
  for (const [key, limit] of [
    ['maxInputBytes', 10],
    ['maxQueryBytes', 2],
    ['maxQueryCharacters', 2],
    ['maxWireBytes', 10],
  ] as const)
    assert.throws(
      () =>
        captureKeenableSearchRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: limit } },
          input,
        ),
      InvalidKeenableSearchProtocol,
    );
  const p = { ...profile(), bounds: { ...bounds, maxQueryCharacters: 2, maxQueryBytes: 5 } };
  assert.throws(
    () => captureKeenableSearchRequest(evidence, p, { ...input, query: '界界' }),
    InvalidKeenableSearchProtocol,
  );
  assert.doesNotThrow(() =>
    captureKeenableSearchRequest(
      evidence,
      { ...p, bounds: { ...p.bounds, maxQueryBytes: 6 } },
      { ...input, query: '界界' },
    ),
  );
});
test('immutable snapshots do not authenticate forged or serialized captures', () => {
  const p = profile(),
    i = { ...input },
    c = captureKeenableSearchRequest(evidence, p, i),
    fingerprint = c.profileFingerprint;
  p.bounds.maxResults = 1;
  i.query = 'changed';
  assert.equal(c.body.query, input.query);
  assert.equal(c.profileFingerprint, fingerprint);
  assert.equal(Object.isFrozen(c.target.publicHeaderValues), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c)), null])
    assert.throws(
      () => decodeKeenableSearchResponse(fake, json({ results: [] })),
      InvalidKeenableSearchProtocol,
    );
  assert.notEqual(
    c.profileFingerprint,
    captureKeenableSearchRequest(evidence, profile('authenticated'), input).profileFingerprint,
  );
});
test('selected collection missing/null/empty are distinct, usage and cost never inferred', () => {
  const c = captureKeenableSearchRequest(evidence, profile(), input);
  for (const [v, state] of [
    [{}, 'absent'],
    [{ results: null }, 'null'],
    [{ results: [] }, 'array'],
  ] as const) {
    const r = decodeKeenableSearchResponse(
      c,
      json({ ...v, answer: 'ignored native metadata', usage: { tokens: 0, cost: 0 } }),
    );
    assert.equal(r.collectionState, state);
    assert.equal(r.usage, 'unknown');
    assert.equal('answer' in r, false);
    assert.equal('cost' in r, false);
    assert.deepEqual(r.results, []);
  }
});
test('native errors/malformed UTF8/JSON/fields are opaque failures', () => {
  const c = captureKeenableSearchRequest(evidence, profile(), input);
  const marker = 'synthetic-provider-private-body';
  for (const body of [
    json({ error: marker }),
    json({ errors: [marker] }),
    Buffer.from('{'),
    Buffer.from([0xc3, 0x28]),
    json([]),
    json({ results: {} }),
    json({ results: [null] }),
    json({ results: [{ url: 'https://example.invalid', title: 5 }] }),
    json({ results: [{ url: 'https://example.invalid', snippet: '\ud800' }] }),
  ])
    assert.throws(
      () => decodeKeenableSearchResponse(c, body),
      (e: unknown) => e instanceof InvalidKeenableSearchProtocol && !e.message.includes(marker),
    );
});
test('response/rawrows/fields/url/projection bounds are independently enforced', () => {
  for (const [key, limit, body] of [
    ['maxResponseBytes', 2, { results: [] }],
    ['maxRawResults', 1, { results: [{}, {}] }],
    ['maxFieldBytes', 2, { results: [{ url: 'https://example.invalid' }] }],
    ['maxUrlBytes', 2, { results: [{ url: 'https://example.invalid' }] }],
    ['maxProjectionBytes', 2, { results: [] }],
  ] as const) {
    const c = captureKeenableSearchRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: limit } },
      input,
    );
    assert.throws(() => decodeKeenableSearchResponse(c, json(body)), InvalidKeenableSearchProtocol);
  }
});
test('entity decoding precedes scalar-safe clipping and source raw-row limit precedes URL filtering', () => {
  const c = captureKeenableSearchRequest(
    evidence,
    { ...profile(), bounds: { ...bounds, maxTitleCharacters: 2, maxContentCharacters: 3 } },
    input,
  );
  const r = decodeKeenableSearchResponse(
    c,
    json({
      results: [
        { url: '', title: 'omitted' },
        { url: 'https://example.invalid', title: '&#x1f600;XYZ', snippet: '&#x1f600;XYZ' },
        { url: 'https://unselected.invalid', snippet: 'not replenished' },
      ],
    }),
  );
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0]?.title, '…');
  assert.equal(r.results[0]?.content, '😀…');
  assert.equal(r.results[0]?.score, 1);
  assert.equal(r.results[0]?.scoreKind, 'source-rank-proxy');
  assert.equal(r.results[0]?.contentClipped, true);
});
test('pure codec never invokes global fetch even for remote-looking result data', () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected network');
  }) as typeof fetch;
  try {
    const c = captureKeenableSearchRequest(evidence, profile('authenticated'), input);
    decodeKeenableSearchResponse(c, json({ results: [{ url: 'https://example.invalid/path' }] }));
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});
