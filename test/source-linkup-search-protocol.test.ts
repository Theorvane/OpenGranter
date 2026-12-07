import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureLinkupSearchRequest,
  decodeLinkupSearchResponse,
} from '../src/providers/source-linkup-search-protocol.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const profile = {
  version: 'source-linkup-search-v1',
  sourceId: '26',
  clientEngineAlias: 'linkup-proposal-v1',
  mode: 'results',
  bounds: {
    maxInputBytes: 8192,
    maxQueryBytes: 4096,
    maxQueryCharacters: 2048,
    maxWireBytes: 8192,
    maxResponseBytes: 65536,
    maxRawResults: 64,
    maxResults: 20,
    maxFieldBytes: 8192,
    maxTitleCharacters: 512,
    maxContentCharacters: 1501,
    maxUrlBytes: 2048,
    maxAnswerBytes: 8192,
    maxAnswerCharacters: 4096,
    maxProjectionBytes: 32768,
  },
};
const request = {
  engine: profile.clientEngineAlias,
  query: 'Synthetic question & literal text',
  topic: 'general',
  maxResults: 2,
  includeAnswer: false,
};
const hit = {
  name: 'A &amp; B',
  url: 'https://example.invalid/result',
  content: 'Synthetic &#x1F600; result',
};

test('enabled model and disabled credential remain independent inert source facts, with verbatim unmerged helper', () => {
  const linkup = evidence.searchAccounting.platforms.find((row) => row.platform === 'linkup');
  assert.deepEqual(linkup?.models, [{ rowRef: 'media-row-26', enabled: 1 }]);
  assert.deepEqual(linkup?.credentials, [{ rowRef: 'credential-row-52', enabled: 0 }]);
  assert.equal(evidence.rows.find((row) => row.sourceId === '26')?.keyRef, null);
  assert.equal(evidence.rows.find((row) => row.sourceId === '26')?.destinationRouteReady, false);
  assert.equal(
    createHash('sha256')
      .update(readFileSync(new URL('../src/providers/source-media-evidence.ts', import.meta.url)))
      .digest('hex'),
    '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
  );
});

test('both exact native modes serialize complete bounded request without key selection or final-provider claims', () => {
  for (const mode of ['results', 'sourced-answer']) {
    const capture = captureLinkupSearchRequest(
      evidence,
      { ...profile, mode },
      { ...request, includeAnswer: mode === 'sourced-answer' },
    );
    assert.deepEqual(JSON.parse(capture.wire), {
      q: request.query,
      depth: 'standard',
      outputType: mode === 'results' ? 'searchResults' : 'sourcedAnswer',
      maxResults: 2,
    });
    assert.equal(capture.target.origin, 'https://api.linkup.so');
    assert.equal(capture.target.path, '/v1/search');
    assert.deepEqual(capture.target.headerNames, ['Authorization', 'Content-Type']);
    assert.equal('finalProvider' in capture.target, false);
  }
  assert.equal(
    evidence.searchAccounting.platforms.find((row) => row.platform === 'linkup')?.credentials[0]
      ?.enabled,
    0,
  );
});

test('results filter source nontext hits; sourced answers preserve raw answer text and normalize only source hit fields', () => {
  const capture = captureLinkupSearchRequest(evidence, profile, request);
  const results = decodeLinkupSearchResponse(
    capture,
    Buffer.from(JSON.stringify({ results: [hit, { ...hit, type: 'image' }] })),
  );
  assert.equal(results.results[0]?.title, 'A & B');
  assert.equal(results.results[0]?.content, 'Synthetic 😀 result');
  assert.equal(results.omittedNonTextResults, 1);
  assert.equal(results.answerState, 'not-requested');
  const answered = captureLinkupSearchRequest(
    evidence,
    { ...profile, mode: 'sourced-answer' },
    { ...request, includeAnswer: true },
  );
  const native = decodeLinkupSearchResponse(
    answered,
    Buffer.from(
      JSON.stringify({
        answer: 'Literal &amp; answer',
        sources: [{ name: hit.name, url: hit.url, snippet: hit.content }],
      }),
    ),
  );
  assert.equal(native.answer, 'Literal &amp; answer');
  assert.equal(native.answerState, 'text');
  assert.equal(native.results[0]?.content, 'Synthetic 😀 result');
  assert.equal(native.usage, 'unknown');
});

test('source partial answer and collection observations distinguish absent, null, empty text and actual empty arrays', () => {
  const capture = captureLinkupSearchRequest(
    evidence,
    { ...profile, mode: 'sourced-answer' },
    { ...request, includeAnswer: true },
  );
  for (const [native, answerState, collectionState] of [
    [{}, 'absent', 'absent'],
    [{ answer: null, sources: null }, 'null', 'null'],
    [{ answer: '', sources: [] }, 'text', 'array'],
  ] as const) {
    const result = decodeLinkupSearchResponse(capture, Buffer.from(JSON.stringify(native)));
    assert.equal(result.answerState, answerState);
    assert.equal(result.collectionState, collectionState);
    assert.equal(result.results.length, 0);
    assert.equal(result.answer, answerState === 'text' ? '' : undefined);
    assert.equal(result.usage, 'unknown');
  }
});

test('known authority-normalization forms reject while encoded display data remains unfetched', () => {
  const capture = captureLinkupSearchRequest(evidence, profile, request);
  for (const url of [
    'https:example.invalid/path',
    'https:/example.invalid/path',
    'https:///example.invalid/path',
    String.raw`https://example.invalid\path`,
    'https://@example.invalid/path',
  ])
    assert.throws(() =>
      decodeLinkupSearchResponse(
        capture,
        Buffer.from(JSON.stringify({ results: [{ ...hit, url }] })),
      ),
    );
  const original = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('No network allowed');
  };
  try {
    const url = 'HTTP://example.invalid:8080/%2F%5C?encoded=%20%2F%5C';
    assert.equal(
      decodeLinkupSearchResponse(
        capture,
        Buffer.from(JSON.stringify({ results: [{ ...hit, url }] })),
      ).results[0]?.url,
      url,
    );
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('source optional cross-mode metadata never changes the requested projection or substitutes a missing collection', () => {
  const results = captureLinkupSearchRequest(evidence, profile, request);
  const projected = decodeLinkupSearchResponse(
    results,
    Buffer.from(
      JSON.stringify({
        results: [hit],
        answer: 'Unrequested synthetic answer',
        sources: [{ name: 'Unused', url: 'https://example.invalid/unused' }],
      }),
    ),
  );
  assert.equal(projected.answerState, 'not-requested');
  assert.equal(projected.answer, undefined);
  assert.equal(projected.results[0]?.url, hit.url);
  const answered = captureLinkupSearchRequest(
    evidence,
    { ...profile, mode: 'sourced-answer' },
    { ...request, includeAnswer: true },
  );
  const partial = decodeLinkupSearchResponse(
    answered,
    Buffer.from(JSON.stringify({ answer: 'Synthetic', results: [hit] })),
  );
  assert.equal(partial.collectionState, 'absent');
  assert.equal(partial.results.length, 0);
});

function invalid(operation: () => unknown) {
  assert.throws(operation, {
    name: 'InvalidLinkupSearchProtocol',
    message: 'Invalid Linkup search protocol',
  });
}
function captured(mode = 'results', overrides = {}) {
  return captureLinkupSearchRequest(
    evidence,
    { ...profile, mode, ...overrides },
    { ...request, includeAnswer: mode === 'sourced-answer' },
  );
}
function payload(value: unknown) {
  return Buffer.from(JSON.stringify(value));
}

test('mode/caller intent/defaults and routing overrides reject before framing instead of coercing news or answer semantics', () => {
  for (const extra of [
    { includeAnswer: true },
    { topic: 'news' },
    { engine: 'auto' },
    { engine: 'linkup-search' },
    { maxResults: 21 },
    { maxResults: 1.5 },
    { url: 'https://example.invalid' },
    { headers: {} },
    { query: '   ' },
    { query: '\ud800' },
  ])
    invalid(() => captureLinkupSearchRequest(evidence, profile, { ...request, ...extra }));
  invalid(() =>
    captureLinkupSearchRequest(evidence, { ...profile, mode: 'sourced-answer' }, request),
  );
  for (const field of ['engine', 'topic', 'includeAnswer', 'maxResults']) {
    const missing: Record<string, unknown> = { ...request };
    delete missing[field];
    invalid(() => captureLinkupSearchRequest(evidence, profile, missing));
  }
  invalid(() => captured('results', { sourceId: '23' }));
});

test('full normalized input and serialized wire bytes, query bytes/units and result request bounds remain independent', () => {
  const capture = captured();
  for (const [field, limit] of [
    ['maxInputBytes', 1],
    ['maxWireBytes', Buffer.byteLength(capture.wire) - 1],
    ['maxQueryBytes', Buffer.byteLength(request.query) - 1],
    ['maxQueryCharacters', request.query.length - 1],
    ['maxResults', 1],
  ] as const)
    invalid(() => captured('results', { bounds: { ...profile.bounds, [field]: limit } }));
  const emoji = { ...request, query: '😀' };
  for (const bounds of [
    { ...profile.bounds, maxQueryBytes: 3 },
    { ...profile.bounds, maxQueryCharacters: 1 },
  ])
    invalid(() => captureLinkupSearchRequest(evidence, { ...profile, bounds }, emoji));
  assert.equal(
    captureLinkupSearchRequest(
      evidence,
      { ...profile, bounds: { ...profile.bounds, maxQueryBytes: 4, maxQueryCharacters: 2 } },
      emoji,
    ).body.query,
    '😀',
  );
});

test('selected answer bytes and UTF-16 caps reject overflow without clipping or decoding its text', () => {
  const native = payload({ answer: '😀', sources: [] });
  for (const bounds of [
    { ...profile.bounds, maxAnswerBytes: 3 },
    { ...profile.bounds, maxAnswerCharacters: 1 },
  ])
    invalid(() => decodeLinkupSearchResponse(captured('sourced-answer', { bounds }), native));
  const result = decodeLinkupSearchResponse(
    captured('sourced-answer', {
      bounds: { ...profile.bounds, maxAnswerBytes: 4, maxAnswerCharacters: 2 },
    }),
    native,
  );
  assert.equal(result.answer, '😀');
  invalid(() =>
    decodeLinkupSearchResponse(captured('sourced-answer'), payload({ answer: false, sources: [] })),
  );
});

test('native response/raw-row/field/URL/projection caps include discarded rows and preserve generated source rank', () => {
  const native = payload({ results: [hit] });
  for (const [field, limit] of [
    ['maxResponseBytes', native.length - 1],
    ['maxProjectionBytes', 1],
    ['maxFieldBytes', 1],
    ['maxUrlBytes', Buffer.byteLength(hit.url) - 1],
  ] as const)
    invalid(() =>
      decodeLinkupSearchResponse(
        captured('results', { bounds: { ...profile.bounds, [field]: limit } }),
        native,
      ),
    );
  invalid(() =>
    decodeLinkupSearchResponse(
      captured('results', { bounds: { ...profile.bounds, maxRawResults: 1 } }),
      payload({ results: [hit, { type: 'image' }] }),
    ),
  );
  const result = decodeLinkupSearchResponse(
    captured(),
    payload({ results: [hit, { ...hit, name: 'Second', score: 0.99 }, { ...hit, name: 'Third' }] }),
  );
  assert.equal(result.results.length, 2);
  assert.equal(result.results[1]?.score, 0.667);
  assert.equal(result.results[1]?.scoreKind, 'source-rank-proxy');
});

test('source entities and scalar clipping apply only to hit projections with bounded source1500 content', () => {
  const result = decodeLinkupSearchResponse(
    captured('results', {
      bounds: { ...profile.bounds, maxTitleCharacters: 2, maxContentCharacters: 2 },
    }),
    payload({ results: [{ ...hit, name: '&#x1F600;ZZ', content: '&#x1F600;ZZ' }] }),
  );
  assert.equal(result.results[0]?.title, '…');
  assert.equal(result.results[0]?.content, '…');
  const sourceBudget = decodeLinkupSearchResponse(
    captured(),
    payload({ results: [{ ...hit, content: 'a'.repeat(1501) }] }),
  );
  assert.equal(sourceBudget.results[0]?.content, `${'a'.repeat(1500)}…`);
  assert.equal(
    decodeLinkupSearchResponse(captured(), payload({ results: [{ ...hit, name: '&#xD800;' }] }))
      .results[0]?.title,
    '&#xD800;',
  );
});

test('malformed collections/errors/UTF-8/URLs fail safely while results null/absence remain explicit observations', () => {
  for (const value of [
    { results: 'wrong' },
    { results: [null] },
    { error: { message: 'synthetic private marker' } },
    { errors: ['synthetic private marker'] },
    { results: [{ ...hit, url: 'javascript:alert(1)' }] },
    { results: [{ ...hit, url: 'https://user:password@example.invalid/' }] },
    { results: [{ ...hit, content: '\ud800' }] },
  ])
    invalid(() => decodeLinkupSearchResponse(captured(), payload(value)));
  invalid(() => decodeLinkupSearchResponse(captured(), Buffer.from([255])));
  invalid(() => decodeLinkupSearchResponse(captured(), Buffer.from('{')));
  invalid(() =>
    decodeLinkupSearchResponse(
      captured('sourced-answer'),
      payload({ answer: 'Synthetic', sources: 'wrong' }),
    ),
  );
  assert.equal(
    decodeLinkupSearchResponse(captured(), payload({ results: null })).collectionState,
    'null',
  );
  assert.equal(decodeLinkupSearchResponse(captured(), payload({})).collectionState, 'absent');
});

test('immutable capture/context/fingerprints preserve source flags and never authenticate clones or accessors', () => {
  const proposal = structuredClone(profile),
    input = { ...request },
    capture = captureLinkupSearchRequest(evidence, proposal, input);
  proposal.bounds.maxResults = 1;
  input.query = 'Changed';
  assert.equal(capture.body.query, request.query);
  assert.ok(Object.isFrozen(capture.body));
  assert.ok(Object.isFrozen(capture.target.headerNames));
  invalid(() => captureLinkupSearchRequest({ ...evidence }, profile, request));
  invalid(() => decodeLinkupSearchResponse({ ...capture }, payload({ results: [hit] })));
  invalid(() =>
    decodeLinkupSearchResponse(JSON.parse(JSON.stringify(capture)), payload({ results: [hit] })),
  );
  assert.notEqual(
    capture.requestDigest,
    captureLinkupSearchRequest(evidence, profile, { ...request, query: 'Changed' }).requestDigest,
  );
  assert.notEqual(
    capture.profileFingerprint,
    captured('results', { bounds: { ...profile.bounds, maxAnswerBytes: 8191 } }).profileFingerprint,
  );
  let accessed = 0;
  invalid(() =>
    captureLinkupSearchRequest(evidence, profile, {
      ...request,
      get privateOverride() {
        accessed++;
        return 'synthetic';
      },
    }),
  );
  assert.equal(accessed, 0);
  assert.equal(
    evidence.searchAccounting.platforms.find((row) => row.platform === 'linkup')?.credentials[0]
      ?.enabled,
    0,
  );
});
