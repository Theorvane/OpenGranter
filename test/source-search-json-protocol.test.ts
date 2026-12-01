import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureSourceSearchRequest,
  decodeSourceSearchResponse,
} from '../src/providers/source-search-json-protocol.ts';

const bytes = readFileSync(
  new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url),
);
const bounds = {
  maxInputBytes: 4096,
  maxWireBytes: 4096,
  maxResponseBytes: 65536,
  maxProjectionBytes: 65536,
  maxQueryBytes: 1024,
  maxResults: 5,
  maxTitleCharacters: 256,
  maxContentCharacters: 1500,
  maxAnswerCharacters: 2048,
  maxUrlCharacters: 2048,
};
const profile = {
  version: 'source-search-json-v1',
  sourceId: '23',
  clientEngineAlias: 'search-proposal-v1',
  bounds,
};
const input = {
  engine: profile.clientEngineAlias,
  query: 'Synthetic query',
  maxResults: 2,
  topic: 'news',
  includeAnswer: true,
};

test('exact57-row media evidence preserves both namespaces, integer flags, NULL keys and separate8model/9credential search axes', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  assert.equal(evidence.rows.length, 57);
  const original = JSON.parse(bytes.toString());
  for (const row of evidence.rows) {
    const { matrixRowRef: _, ...raw } = row;
    assert.deepEqual(
      raw,
      original.rows.find((r: { sourceId: string }) => r.sourceId === row.sourceId),
    );
    assert.equal(row.matrixRowRef, `media_models-${row.sourceId}`);
  }
  assert.deepEqual(evidence.searchAccounting, original.searchAccounting);
  assert.equal(evidence.searchAccounting.modelCount, 8);
  assert.equal(evidence.searchAccounting.credentialCount, 9);
  assert.equal(
    evidence.searchAccounting.platforms.find((row) => row.platform === 'brave')?.credentials.length,
    0,
  );
  assert.equal(
    evidence.searchAccounting.platforms.find((row) => row.platform === 'linkup')?.credentials[0]
      ?.enabled,
    0,
  );
});

test('source Tavily framing and native result normalization remain runnable pure data with unknown usage', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  const capture = captureSourceSearchRequest(evidence, profile, input);
  assert.deepEqual(JSON.parse(capture.wire), {
    query: input.query,
    max_results: 2,
    topic: 'news',
    include_answer: true,
  });
  assert.deepEqual(capture.target, {
    origin: 'https://api.tavily.com',
    path: '/search',
    method: 'POST',
    authScheme: 'bearer',
    headerNames: ['Authorization', 'Content-Type'],
  });
  const result = decodeSourceSearchResponse(
    capture,
    Buffer.from(
      JSON.stringify({
        answer: 'Synthetic answer',
        results: [
          {
            title: 'A &amp; B',
            url: 'https://example.com/result',
            content: 'Synthetic &#x1F600;',
            score: 0.9,
          },
        ],
      }),
    ),
  );
  assert.equal(result.answer, 'Synthetic answer');
  assert.equal(result.results[0]?.title, 'A & B');
  assert.equal(result.results[0]?.content, 'Synthetic 😀');
  assert.equal(result.results[0]?.scoreSource, 'provider');
  assert.equal(result.usage, 'unknown');
  assert.equal(result.links, 'unfetched-untrusted-data');
});

test('source Exa and Firecrawl use their actual JSON dialects and native response fields', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  const request = { ...input, includeAnswer: false };
  const exa = captureSourceSearchRequest(evidence, { ...profile, sourceId: '24' }, request);
  assert.deepEqual(JSON.parse(exa.wire), {
    query: input.query,
    numResults: 2,
    type: 'auto',
    contents: { text: { maxCharacters: 1500 } },
    category: 'news',
  });
  assert.equal(exa.target.authScheme, 'x-api-key');
  assert.equal(exa.upstreamContentCharacters, 1500);
  const result = decodeSourceSearchResponse(
    exa,
    Buffer.from(
      JSON.stringify({
        results: [{ title: 'Synthetic', url: 'https://example.com', highlights: ['One', 'Two'] }],
      }),
    ),
  );
  assert.equal(result.results[0]?.content, 'One … Two');
  assert.equal(result.results[0]?.scoreSource, 'source-rank-proxy');
  const firecrawl = captureSourceSearchRequest(evidence, { ...profile, sourceId: '25' }, request);
  assert.deepEqual(JSON.parse(firecrawl.wire), { query: input.query, limit: 2, sources: ['news'] });
  for (const data of [
    [{ url: 'https://example.com', snippet: 'Synthetic' }],
    { news: [{ url: 'https://example.com', markdown: 'Synthetic' }] },
  ])
    assert.equal(
      decodeSourceSearchResponse(firecrawl, Buffer.from(JSON.stringify({ data }))).results[0]
        ?.content,
      'Synthetic',
    );
});

test('unsupported answer generation and withheld default engine cannot be silently substituted', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  for (const sourceId of ['24', '25'])
    assert.throws(() => captureSourceSearchRequest(evidence, { ...profile, sourceId }, input));
  assert.throws(() =>
    captureSourceSearchRequest(
      evidence,
      { ...profile, clientEngineAlias: 'auto' },
      { ...input, engine: 'auto' },
    ),
  );
});

test('entity normalization precedes Unicode-safe content clipping without creating split surrogate values', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  const capture = captureSourceSearchRequest(
    evidence,
    { ...profile, bounds: { ...bounds, maxContentCharacters: 1 } },
    input,
  );
  const result = decodeSourceSearchResponse(
    capture,
    Buffer.from(
      JSON.stringify({
        results: [
          { title: 'Safe &#xD800; &unknown;', url: 'https://example.com', content: '&#x1F600;X' },
        ],
      }),
    ),
  );
  assert.equal(result.results[0]?.title, 'Safe &#xD800; &unknown;');
  assert.equal(result.results[0]?.content, '…');
  assert.equal(result.results[0]?.contentTruncated, true);
});

test('native engine identity and proposed client alias stay separate in bounded normalized results', () => {
  const capture = captureSourceSearchRequest(captureSourceMediaEvidence(bytes), profile, input);
  const result = decodeSourceSearchResponse(capture, Buffer.from('{"results":[]}'));
  assert.equal(result.engine, 'tavily-search');
  assert.equal(
    'clientEngineAlias' in result ? result.clientEngineAlias : undefined,
    profile.clientEngineAlias,
  );
});

test('all mandatory byte and character bounds apply to their actual serialized or normalized stage', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  for (const field of ['maxInputBytes', 'maxWireBytes', 'maxQueryBytes'] as const)
    assert.throws(() =>
      captureSourceSearchRequest(
        evidence,
        { ...profile, bounds: { ...bounds, [field]: 1 } },
        input,
      ),
    );
  assert.throws(() =>
    captureSourceSearchRequest(
      evidence,
      { ...profile, bounds: { ...bounds, maxQueryBytes: 3 } },
      { ...input, query: '😀' },
    ),
  );
  assert.throws(() => captureSourceSearchRequest(evidence, { ...profile, bounds: {} }, input));
  assert.throws(() =>
    captureSourceSearchRequest(
      evidence,
      { ...profile, bounds: { ...bounds, maxResults: 1 } },
      input,
    ),
  );
  for (const field of ['maxResponseBytes', 'maxProjectionBytes'] as const) {
    const capture = captureSourceSearchRequest(
      evidence,
      { ...profile, bounds: { ...bounds, [field]: 1 } },
      input,
    );
    assert.throws(() => decodeSourceSearchResponse(capture, Buffer.from('{"results":[]}')));
  }
  const title = captureSourceSearchRequest(
    evidence,
    { ...profile, bounds: { ...bounds, maxTitleCharacters: 1 } },
    input,
  );
  assert.equal(
    decodeSourceSearchResponse(
      title,
      Buffer.from('{"results":[{"title":"&amp;","url":"https://example.com"}]}'),
    ).results[0]?.title,
    '&',
  );
  assert.throws(() =>
    decodeSourceSearchResponse(
      title,
      Buffer.from('{"results":[{"title":"two","url":"https://example.com"}]}'),
    ),
  );
});

test('unknown source/default/URL/header/richer options and forged parser contexts fail without fabricating a route', () => {
  const evidence = captureSourceMediaEvidence(bytes);
  assert.throws(() =>
    captureSourceMediaEvidence(Buffer.from(bytes.toString().replace('media-row-1', 'media-row-0'))),
  );
  assert.throws(() =>
    captureSourceSearchRequest(JSON.parse(JSON.stringify(evidence)), profile, input),
  );
  for (const sourceId of ['26', '29', '52', '999'])
    assert.throws(() => captureSourceSearchRequest(evidence, { ...profile, sourceId }, input));
  for (const changed of [
    { url: 'https://caller.example' },
    { headers: { Authorization: 'synthetic-key' } },
    { engine: 'auto' },
    { maxResults: 0 },
    { maxResults: 21 },
    { maxResults: 1.5 },
    { topic: 'unsupported' },
    { includeAnswer: 'advanced' },
  ])
    assert.throws(() => captureSourceSearchRequest(evidence, profile, { ...input, ...changed }));
  const capture = captureSourceSearchRequest(evidence, profile, input);
  assert.throws(() =>
    decodeSourceSearchResponse(JSON.parse(JSON.stringify(capture)), Buffer.from('{"results":[]}')),
  );
});

test('native partial fields/rank zero and malformed/oversized/UTF8/error responses retain exact normalization and safe errors', () => {
  const evidence = captureSourceMediaEvidence(bytes),
    capture = captureSourceSearchRequest(evidence, profile, input);
  const partial = decodeSourceSearchResponse(
    capture,
    Buffer.from('{"results":[{"title":3},{"url":"https://example.com","score":0}]}'),
  );
  assert.equal(partial.results.length, 1);
  assert.equal(partial.results[0]?.title, '');
  assert.equal(partial.results[0]?.content, '');
  assert.equal(partial.results[0]?.score, 0);
  assert.equal(partial.results[0]?.scoreSource, 'provider');
  for (const raw of [
    '{}',
    '{"results":null}',
    '{"results":[null]}',
    '{"results":[],"error":"synthetic-private-provider-body"}',
    '{"results":[],"success":false}',
    '{"results":[{',
  ])
    assert.throws(
      () => decodeSourceSearchResponse(capture, Buffer.from(raw)),
      (error) => error instanceof Error && error.message === 'Invalid source search protocol',
    );
  assert.throws(() => decodeSourceSearchResponse(capture, new Uint8Array([255, 254])));
  const hit = { url: 'https://example.com' };
  assert.throws(() =>
    decodeSourceSearchResponse(capture, Buffer.from(JSON.stringify({ results: [hit, hit, hit] }))),
  );
  for (const url of [
    'javascript:alert(1)',
    'file:///private/source',
    'https://synthetic-user@example.com',
    'https://example.com/\n',
  ])
    assert.throws(() =>
      decodeSourceSearchResponse(capture, Buffer.from(JSON.stringify({ results: [{ url }] }))),
    );
  const shortUrl = captureSourceSearchRequest(
    evidence,
    { ...profile, bounds: { ...bounds, maxUrlCharacters: 2 } },
    input,
  );
  assert.throws(() =>
    decodeSourceSearchResponse(shortUrl, Buffer.from(JSON.stringify({ results: [hit] }))),
  );
  const shortAnswer = captureSourceSearchRequest(
    evidence,
    { ...profile, bounds: { ...bounds, maxAnswerCharacters: 1 } },
    input,
  );
  assert.throws(() =>
    decodeSourceSearchResponse(shortAnswer, Buffer.from('{"results":[],"answer":"two"}')),
  );
});

test('source-specific grouped and flat response selection does not silently substitute a different topic or upstream score', () => {
  const evidence = captureSourceMediaEvidence(bytes),
    request = { ...input, includeAnswer: false };
  const firecrawl = captureSourceSearchRequest(evidence, { ...profile, sourceId: '25' }, request);
  assert.throws(() =>
    decodeSourceSearchResponse(
      firecrawl,
      Buffer.from('{"data":{"web":[{"url":"https://example.com"}]}}'),
    ),
  );
  const exa = captureSourceSearchRequest(evidence, { ...profile, sourceId: '24' }, request);
  const result = decodeSourceSearchResponse(
    exa,
    Buffer.from(
      '{"results":[{"url":"https://example.com","summary":"Synthetic summary","score":0.4},{"url":"https://example.com/second","text":"Synthetic text"}]}',
    ),
  );
  assert.equal(result.results[0]?.content, 'Synthetic summary');
  assert.equal(result.results[0]?.score, 1);
  assert.equal(result.results[1]?.score, 0.5);
  assert.equal(result.results[0]?.scoreSource, 'source-rank-proxy');
});

test('body/profile/target bytes remain immutable and output links stay explicitly unfetched data', () => {
  const evidence = captureSourceMediaEvidence(bytes),
    mutableInput = structuredClone(input),
    mutableProfile = structuredClone(profile);
  const capture = captureSourceSearchRequest(evidence, mutableProfile, mutableInput),
    before = capture.profileFingerprint;
  mutableInput.query = 'Changed';
  mutableProfile.bounds.maxResponseBytes = 1;
  assert.equal(JSON.parse(capture.wire).query, input.query);
  assert.equal(capture.profileFingerprint, before);
  assert.equal(Object.isFrozen(capture.target.headerNames), true);
  assert.notEqual(
    captureSourceSearchRequest(
      evidence,
      { ...profile, bounds: { ...bounds, maxProjectionBytes: 65535 } },
      input,
    ).profileFingerprint,
    before,
  );
  assert.notEqual(
    captureSourceSearchRequest(evidence, profile, { ...input, query: 'Changed' }).requestDigest,
    capture.requestDigest,
  );
  const result = decodeSourceSearchResponse(
    capture,
    Buffer.from('{"results":[{"url":"http://127.0.0.1/untrusted-result"}]}'),
  );
  assert.equal(result.results[0]?.url, 'http://127.0.0.1/untrusted-result');
  assert.equal(result.links, 'unfetched-untrusted-data');
  assert.equal(Object.isFrozen(result.results), true);
});

test('serialized wire byte boundaries include Unicode expansion and cannot be replaced by JavaScript character length', () => {
  const evidence = captureSourceMediaEvidence(bytes),
    query = { ...input, query: '😀' };
  const capture = captureSourceSearchRequest(evidence, profile, query),
    wireBytes = Buffer.byteLength(capture.wire);
  assert.ok(wireBytes > capture.wire.length);
  captureSourceSearchRequest(
    evidence,
    { ...profile, bounds: { ...bounds, maxWireBytes: wireBytes } },
    query,
  );
  assert.throws(() =>
    captureSourceSearchRequest(
      evidence,
      { ...profile, bounds: { ...bounds, maxWireBytes: wireBytes - 1 } },
      query,
    ),
  );
});

function authorityResult(url: string) {
  const capture = captureSourceSearchRequest(captureSourceMediaEvidence(bytes), profile, input);
  return decodeSourceSearchResponse(
    capture,
    Buffer.from(
      JSON.stringify({ results: [{ title: 'Synthetic authority', url, content: 'Synthetic' }] }),
    ),
  );
}
for (const url of ['https:example.invalid/path', 'https:/example.invalid/path']) {
  test(`author observation rejects authority-less JSON result ${url}`, () => {
    assert.throws(() => authorityResult(url), {
      name: 'InvalidSourceSearchProtocol',
      message: 'Invalid source search protocol',
    });
  });
}

test('JSON result authority parsing rejects slash, backslash, userinfo and control normalization ambiguities', () => {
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
    assert.throws(() => authorityResult(url), {
      name: 'InvalidSourceSearchProtocol',
      message: 'Invalid source search protocol',
    });
});

test('JSON result explicit authorities preserve ports, IPv6, Unicode and encoded data without fetching', () => {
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
      const result = authorityResult(url);
      assert.equal(result.results[0]?.url, url);
      assert.equal(result.links, 'unfetched-untrusted-data');
    }
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = original;
  }
});
