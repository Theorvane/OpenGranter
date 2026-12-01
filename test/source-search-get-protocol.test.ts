import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureSourceSearchGetRequest,
  decodeSourceSearchGetResponse,
} from '../src/providers/source-search-get-protocol.ts';

const rows = readFileSync(
  new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url),
);
const evidence = captureSourceMediaEvidence(rows);
const profile = {
  version: 'source-search-get-v1',
  sourceId: '29',
  clientEngineAlias: 'search-get-proposal-v1',
  bounds: {
    maxInputBytes: 8192,
    maxQueryBytes: 4096,
    maxQueryCharacters: 2048,
    maxWireBytes: 16384,
    maxResponseBytes: 65536,
    maxRawResults: 64,
    maxResults: 20,
    maxFieldBytes: 8192,
    maxTitleCharacters: 512,
    maxContentCharacters: 1501,
    maxUrlBytes: 2048,
    maxProjectionBytes: 32768,
  },
};
const request = {
  engine: profile.clientEngineAlias,
  query: 'snow ☃ & x=1/#',
  topic: 'general',
  maxResults: 2,
};
const hit = {
  title: 'A &amp; B',
  url: 'https://example.invalid/result',
  description: 'Synthetic &#x1F600; result',
};
const encoded = 'snow+%E2%98%83+%26+x%3D1%2F%23';

test('verbatim unmerged helper and full57 rows preserve search model/credential axes', () => {
  assert.equal(
    createHash('sha256')
      .update(readFileSync(new URL('../src/providers/source-media-evidence.ts', import.meta.url)))
      .digest('hex'),
    '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
  );
  assert.equal(evidence.rows.length, 57);
});

test('Brave and SerpSearch both topics serialize source query bytes at fixed public metadata destinations', () => {
  for (const sourceId of ['28', '29'])
    for (const topic of ['general', 'news']) {
      const capture = captureSourceSearchGetRequest(
        evidence,
        { ...profile, sourceId },
        { ...request, topic },
      );
      const expected =
        sourceId === '28'
          ? `https://api.serpsearch.com/api/v1/${topic === 'news' ? 'news' : 'search'}?query=${encoded}`
          : `https://api.search.brave.com/res/v1/${topic === 'news' ? 'news' : 'web'}/search?q=${encoded}&count=2&text_decorations=false`;
      assert.equal(capture.wireUrl, expected);
      assert.equal(capture.target.method, 'GET');
      assert.deepEqual(
        capture.target.headerNames,
        sourceId === '28' ? ['Authorization'] : ['X-Subscription-Token', 'Accept'],
      );
    }
});

test('all four native shapes normalize decoded text and generated source rank with unknown usage and zero fetches', () => {
  const original = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('No network allowed');
  };
  try {
    for (const sourceId of ['28', '29'])
      for (const topic of ['general', 'news']) {
        const capture = captureSourceSearchGetRequest(
          evidence,
          { ...profile, sourceId },
          { ...request, topic },
        );
        const native =
          sourceId === '28'
            ? topic === 'news'
              ? [{ articles: [hit] }]
              : { organic_results: [hit] }
            : topic === 'news'
              ? { results: [hit] }
              : { web: { results: [hit] } };
        const result = decodeSourceSearchGetResponse(capture, Buffer.from(JSON.stringify(native)));
        assert.equal(result.engine, request.engine);
        assert.equal(
          result.sourceModelId,
          sourceId === '28' ? 'serpsearch-search' : 'brave-search',
        );
        assert.equal(result.results[0]?.title, 'A & B');
        assert.equal(result.results[0]?.content, 'Synthetic 😀 result');
        assert.equal(result.results[0]?.score, 1);
        assert.equal(result.results[0]?.scoreKind, 'source-rank-proxy');
        assert.equal(result.usage, 'unknown');
      }
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = original;
  }
});

function invalid(operation: () => unknown) {
  assert.throws(operation, {
    name: 'InvalidSourceSearchGetProtocol',
    message: 'Invalid source search GET protocol',
  });
}
function capture(sourceId = '29', topic = 'general', overrides = {}) {
  return captureSourceSearchGetRequest(
    evidence,
    { ...profile, sourceId, ...overrides },
    { ...request, topic },
  );
}
function web(results: unknown[]) {
  return Buffer.from(JSON.stringify({ web: { results } }));
}

test('unsupported intent and omitted defaults deny without routing overrides or silent coercion', () => {
  for (const extra of [
    { engine: 'auto' },
    { engine: 'brave-search' },
    { includeAnswer: true },
    { topic: 'auto' },
    { maxResults: 21 },
    { maxResults: 1.5 },
    { url: 'https://example.invalid' },
    { headers: {} },
    { query: '   ' },
    { query: '\ud800' },
  ])
    invalid(() => captureSourceSearchGetRequest(evidence, profile, { ...request, ...extra }));
  for (const field of ['engine', 'topic', 'maxResults']) {
    const missing: Record<string, unknown> = { ...request };
    delete missing[field];
    invalid(() => captureSourceSearchGetRequest(evidence, profile, missing));
  }
  invalid(() => capture('23'));
});

test('raw, Unicode, encoded URL and output byte bounds are independent and no query trimming occurs', () => {
  const bound = capture();
  for (const [field, limit] of [
    ['maxInputBytes', 1],
    ['maxQueryBytes', Buffer.byteLength(request.query) - 1],
    ['maxQueryCharacters', request.query.length - 1],
    ['maxWireBytes', Buffer.byteLength(bound.wireUrl) - 1],
    ['maxResults', 1],
  ] as const)
    invalid(() => capture('29', 'general', { bounds: { ...profile.bounds, [field]: limit } }));
  const whitespace = captureSourceSearchGetRequest(evidence, profile, {
    ...request,
    query: ' snow ',
  });
  assert.ok(whitespace.wireUrl.includes('q=+snow+&'));
  const native = web([hit]);
  for (const [field, limit] of [
    ['maxResponseBytes', native.length - 1],
    ['maxProjectionBytes', 1],
    ['maxFieldBytes', 1],
    ['maxUrlBytes', Buffer.byteLength(hit.url) - 1],
  ] as const)
    invalid(() =>
      decodeSourceSearchGetResponse(
        capture('29', 'general', { bounds: { ...profile.bounds, [field]: limit } }),
        native,
      ),
    );
});

test('SerpSearch missing organic results is valid empty, malformed news groups and Brave missing arrays deny', () => {
  assert.equal(decodeSourceSearchGetResponse(capture('28'), Buffer.from('{}')).results.length, 0);
  for (const [bound, native] of [
    [capture('28'), { organic_results: 'wrong' }],
    [capture('28', 'news'), [{ articles: null }]],
    [capture('28', 'news'), { articles: [] }],
    [capture(), { web: {} }],
    [capture('29', 'news'), { results: false }],
    [capture(), { error: 'synthetic provider marker' }],
  ] as const)
    invalid(() => decodeSourceSearchGetResponse(bound, Buffer.from(JSON.stringify(native))));
  invalid(() => decodeSourceSearchGetResponse(capture(), Buffer.from([255])));
  invalid(() => decodeSourceSearchGetResponse(capture(), Buffer.from('{')));
});

test('generated rank uses all valid pre-limit hits and native score values are never misrepresented', () => {
  const native = web([hit, { ...hit, title: 'Second', score: 0.99 }, { ...hit, title: 'Third' }]);
  const result = decodeSourceSearchGetResponse(capture(), native);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[1]?.score, 0.667);
  assert.equal(result.results[1]?.scoreKind, 'source-rank-proxy');
  invalid(() =>
    decodeSourceSearchGetResponse(
      capture('29', 'general', { bounds: { ...profile.bounds, maxRawResults: 2 } }),
      native,
    ),
  );
});

test('entities decode before bounded scalar-safe clipping and source1500 content budget is explicit', () => {
  const result = decodeSourceSearchGetResponse(
    capture('29', 'general', {
      bounds: { ...profile.bounds, maxTitleCharacters: 2, maxContentCharacters: 2 },
    }),
    web([{ ...hit, title: '&#x1F600;ZZ', description: '&#x1F600;ZZ' }]),
  );
  assert.equal(result.results[0]?.title, '…');
  assert.equal(result.results[0]?.content, '…');
  const sourceBudget = decodeSourceSearchGetResponse(
    capture(),
    web([{ ...hit, description: 'a'.repeat(1501) }]),
  );
  assert.equal(sourceBudget.results[0]?.content, `${'a'.repeat(1500)}…`);
  const invalidEntity = decodeSourceSearchGetResponse(
    capture(),
    web([{ ...hit, title: '&#xD800;' }]),
  );
  assert.equal(invalidEntity.results[0]?.title, '&#xD800;');
});

test('result URLs remain unfetched data, with credential-bearing, unsafe, control and malformed URLs rejected', () => {
  const loopback = decodeSourceSearchGetResponse(
    capture(),
    web([{ ...hit, url: 'http://127.0.0.1/private' }]),
  );
  assert.equal(loopback.links, 'unfetched-untrusted-data');
  for (const url of [
    'javascript:alert(1)',
    'https://user:password@example.invalid/',
    '/relative',
    'https://example.invalid/\npath',
    'https://example.invalid/ path',
  ])
    invalid(() => decodeSourceSearchGetResponse(capture(), web([{ ...hit, url }])));
});

test('immutable exact captures reject clones/deserialization, preserve profile/request digests and reject accessors without reading', () => {
  const proposal = structuredClone(profile),
    body = { ...request };
  const bound = captureSourceSearchGetRequest(evidence, proposal, body);
  proposal.bounds.maxResults = 1;
  body.query = 'changed';
  assert.equal(bound.body.query, request.query);
  assert.ok(Object.isFrozen(bound.body));
  assert.ok(Object.isFrozen(bound.target.headerNames));
  invalid(() => decodeSourceSearchGetResponse({ ...bound }, web([hit])));
  invalid(() => decodeSourceSearchGetResponse(JSON.parse(JSON.stringify(bound)), web([hit])));
  invalid(() => captureSourceSearchGetRequest({ ...evidence }, profile, request));
  assert.notEqual(
    bound.requestDigest,
    captureSourceSearchGetRequest(evidence, profile, { ...request, maxResults: 1 }).requestDigest,
  );
  assert.notEqual(
    bound.profileFingerprint,
    capture('29', 'general', { bounds: { ...profile.bounds, maxResults: 19 } }).profileFingerprint,
  );
  let accessed = 0;
  invalid(() =>
    captureSourceSearchGetRequest(evidence, profile, {
      ...request,
      get privateOverride() {
        accessed++;
        return 'synthetic';
      },
    }),
  );
  assert.equal(accessed, 0);
});

for (const url of ['https:example.invalid/path', 'https:/example.invalid/path']) {
  test(`review6135109229 rejects authority-less URL ${url}`, () => {
    invalid(() => decodeSourceSearchGetResponse(capture(), web([{ ...hit, url }])));
  });
}

test('explicit authority syntax rejects slash, backslash, userinfo and control normalization ambiguities', () => {
  for (const url of [
    'https:///example.invalid/path',
    'https:////example.invalid/path',
    String.raw`https:\\example.invalid/path`,
    String.raw`https://example.invalid\path`,
    String.raw`https://example.invalid/path\more`,
    'https://@example.invalid/path',
    'https://example.invalid%2F.evil.invalid/path',
    'https://example.invalid%5C.evil.invalid/path',
    ' https://example.invalid/',
    'https://example.invalid/ ',
    'https://example.invalid/\tpath',
  ])
    invalid(() => decodeSourceSearchGetResponse(capture(), web([{ ...hit, url }])));
});

test('explicit authorities preserve valid ports, IPv6, Unicode and encoded path/query data without fetching', () => {
  const original = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('No network allowed');
  };
  try {
    for (const url of [
      'https://example.invalid/path?x=1#anchor',
      'HTTP://example.invalid:8080/%2F%5C?encoded=%20%2F%5C',
      'http://127.0.0.1/private',
      'https://[::1]:8443/path',
      'https://例え.テスト/path',
      'https://example.invalid/?link=https%3A%2F%2Fexample.invalid%2Fx',
      'https://example.invalid/%252f%255c',
    ]) {
      const result = decodeSourceSearchGetResponse(capture(), web([{ ...hit, url }]));
      assert.equal(result.results[0]?.url, url);
      assert.equal(result.links, 'unfetched-untrusted-data');
    }
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = original;
  }
});
