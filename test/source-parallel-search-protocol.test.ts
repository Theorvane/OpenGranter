import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureParallelSearchRequest,
  decodeParallelSearchResponse,
  InvalidParallelSearchProtocol,
} from '../src/providers/source-parallel-search-protocol.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 4096,
  maxQueryBytes: 100,
  maxQueryCharacters: 100,
  maxWireBytes: 2048,
  maxResponseBytes: 8192,
  maxRawResults: 20,
  maxResults: 3,
  maxFieldBytes: 2048,
  maxTitleCharacters: 100,
  maxContentCharacters: 100,
  maxUrlBytes: 1000,
  maxProjectionBytes: 4096,
  maxSseEvents: 3,
  maxFrameBytes: 4096,
  maxJsonDepth: 16,
  maxJsonNodes: 200,
  maxNestedContentBytes: 4096,
  maxContentParts: 5,
};
const session = 'freellmapi-00000000-0000-4000-8000-000000000001';
function profile(mode: 'rest' | 'mcp' = 'rest') {
  return {
    version: 'source-parallel-search-v1',
    sourceId: '27',
    clientEngineAlias: 'parallel-proposed',
    mode,
    ...(mode === 'mcp' ? { syntheticSessionId: session } : {}),
    bounds: { ...bounds },
  };
}
const input = {
  engine: 'parallel-proposed',
  query: 'synthetic query',
  topic: 'general',
  includeAnswer: false,
  maxResults: 2,
};
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
const hits = {
  results: [
    { title: '', url: 'https://example.invalid/a', excerpts: ['A &amp; B', 7, 'C'] },
    { title: 'B', url: 'https://example.invalid/b', excerpts: [] },
  ],
};
const rpc = (v: unknown = hits) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { content: [{ type: 'text', text: JSON.stringify(v) }] },
});
test('source REST/MCP frames use explicit profiles and synthetic identity only', () => {
  for (const mode of ['rest', 'mcp'] as const) {
    const c = captureParallelSearchRequest(evidence, profile(mode), input);
    assert.equal(
      c.target.origin,
      mode === 'rest' ? 'https://api.parallel.ai' : 'https://search.parallel.ai',
    );
    assert.equal(c.target.path, mode === 'rest' ? '/v1/search' : '/mcp');
    assert.deepEqual(
      JSON.parse(c.wire),
      mode === 'rest'
        ? {
            objective: input.query,
            search_queries: [input.query],
            mode: 'fast',
            advanced_settings: { max_results: 2 },
          }
        : {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'web_search',
              arguments: {
                objective: input.query,
                search_queries: [input.query],
                session_id: session,
              },
            },
          },
    );
  }
});
test('source REST results and MCP selected first text normalize identical native excerpt/rank observations', () => {
  for (const mode of ['rest', 'mcp'] as const) {
    const c = captureParallelSearchRequest(evidence, profile(mode), input);
    const r = decodeParallelSearchResponse(c, bytes(mode === 'rest' ? hits : rpc()), 'json');
    assert.equal(r.results[0]?.title, 'https://example.invalid/a');
    assert.equal(r.results[0]?.content, 'A & B … C');
    assert.deepEqual(
      r.results.map((x) => x.score),
      [1, 0.5],
    );
    assert.equal(r.usage, 'unknown');
  }
});
test('MCP last nonempty single-data-line frame selected, not a network stream', () => {
  const c = captureParallelSearchRequest(evidence, profile('mcp'), input);
  const b = Buffer.from(
    'data: ' +
      JSON.stringify({ notification: 'ignored bounded data' }) +
      '\n\ndata: ' +
      JSON.stringify(rpc()) +
      '\n\n',
  );
  assert.equal(decodeParallelSearchResponse(c, b, 'sse').results.length, 2);
});
test('bounded SSE must reject over-depth earlier data even when last selection is valid', () => {
  const c = captureParallelSearchRequest(
    evidence,
    { ...profile('mcp'), bounds: { ...bounds, maxJsonDepth: 5 } },
    input,
  );
  const earlier = { a: { a: { a: { a: { a: { a: 0 } } } } } };
  assert.throws(
    () =>
      decodeParallelSearchResponse(
        c,
        Buffer.from(
          'data: ' +
            JSON.stringify(earlier) +
            '\n\ndata: ' +
            JSON.stringify(rpc({ results: [] })) +
            '\n\n',
        ),
        'sse',
      ),
    InvalidParallelSearchProtocol,
  );
});
test('unsupported caller intent, profile mode and session placement deny', () => {
  for (const change of [
    { topic: 'news' },
    { includeAnswer: true },
    { engine: 'auto' },
    { engine: 'different' },
    { query: ' ' },
    { query: '\ud800' },
    { maxResults: 4 },
    { url: 'https://caller.invalid' },
    { tools: [] },
  ])
    assert.throws(
      () => captureParallelSearchRequest(evidence, profile(), { ...input, ...change }),
      InvalidParallelSearchProtocol,
    );
  for (const p of [
    { ...profile(), syntheticSessionId: session },
    { ...profile('mcp'), syntheticSessionId: undefined },
    { ...profile('mcp'), syntheticSessionId: 'actual-private-identity-not-accepted' },
    { ...profile(), sourceId: '52' },
    { ...profile(), mode: 'automatic' },
  ])
    assert.throws(
      () => captureParallelSearchRequest(evidence, p, input),
      InvalidParallelSearchProtocol,
    );
});
test('JSONRPC version/id/errors/toolerrors and first selected malformed content deny without rescue', () => {
  const c = captureParallelSearchRequest(evidence, profile('mcp'), input);
  for (const r of [
    { ...rpc(), id: 2 },
    { ...rpc(), id: '1' },
    { ...rpc(), jsonrpc: '1.0' },
    { ...rpc(), error: { message: 'synthetic-private-body' } },
    { jsonrpc: '2.0', id: 1, result: { isError: true, content: [] } },
    {
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [
          { type: 'text', text: 'malformed' },
          { type: 'text', text: JSON.stringify(hits) },
        ],
      },
    },
    {
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [
          { type: 'text', text: 3 },
          { type: 'text', text: JSON.stringify(hits) },
        ],
      },
    },
    { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'image', text: JSON.stringify(hits) }] } },
  ])
    assert.throws(
      () => decodeParallelSearchResponse(c, bytes(r), 'json'),
      (e: unknown) =>
        e instanceof InvalidParallelSearchProtocol && !e.message.includes('synthetic-private-body'),
    );
  const r = rpc();
  r.result.content.push({ type: 'text', text: JSON.stringify({ results: [] }) });
  assert.equal(decodeParallelSearchResponse(c, bytes(r), 'json').results.length, 2);
});
test('SSE framing rejects ambiguous multiline, malformed prior/last data, terminal tokens and unsupported REST SSE', () => {
  const c = captureParallelSearchRequest(evidence, profile('mcp'), input),
    valid = JSON.stringify(rpc());
  for (const s of [
    '',
    `data: ${valid}\ndata: ${valid}\n\n`,
    'data: [DONE]\n\n',
    `data: malformed\n\ndata: ${valid}\n\n`,
    `data: ${valid}\n\ndata: malformed\n\n`,
    `event: injected\ndata: ${valid}\n\n`,
  ])
    assert.throws(
      () => decodeParallelSearchResponse(c, Buffer.from(s), 'sse'),
      InvalidParallelSearchProtocol,
    );
  assert.throws(
    () =>
      decodeParallelSearchResponse(
        captureParallelSearchRequest(evidence, profile(), input),
        Buffer.from(`data: ${JSON.stringify(hits)}\n\n`),
        'sse',
      ),
    InvalidParallelSearchProtocol,
  );
  assert.equal(
    decodeParallelSearchResponse(c, Buffer.from(`: comment\r\ndata: ${valid}\r\n\r\n`), 'sse')
      .results.length,
    2,
  );
});
test('independent full input/query/wire caps and UTF8 character distinctions', () => {
  for (const [key, value] of [
    ['maxInputBytes', 10],
    ['maxQueryBytes', 2],
    ['maxQueryCharacters', 2],
    ['maxWireBytes', 10],
  ] as const)
    assert.throws(
      () =>
        captureParallelSearchRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: value } },
          input,
        ),
      InvalidParallelSearchProtocol,
    );
  assert.throws(
    () =>
      captureParallelSearchRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxQueryBytes: 5, maxQueryCharacters: 2 } },
        { ...input, query: '界界' },
      ),
    InvalidParallelSearchProtocol,
  );
  assert.doesNotThrow(() =>
    captureParallelSearchRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxQueryBytes: 6, maxQueryCharacters: 2 } },
      { ...input, query: '界界' },
    ),
  );
});
test('SSE frame/event, aggregate JSON nodes, nested bytes and parts caps are independent', () => {
  for (const [key, value, body, format] of [
    ['maxFrameBytes', 2, Buffer.from(`data: ${JSON.stringify(rpc())}\n\n`), 'sse'],
    ['maxSseEvents', 1, Buffer.from(`data: {}\n\ndata: ${JSON.stringify(rpc())}\n\n`), 'sse'],
    ['maxJsonNodes', 1, bytes(rpc()), 'json'],
    ['maxNestedContentBytes', 2, bytes(rpc()), 'json'],
    [
      'maxContentParts',
      1,
      bytes({
        ...rpc(),
        result: { content: [{ type: 'image' }, { type: 'text', text: JSON.stringify(hits) }] },
      }),
      'json',
    ],
  ] as const) {
    const c = captureParallelSearchRequest(
      evidence,
      { ...profile('mcp'), bounds: { ...bounds, [key]: value } },
      input,
    );
    assert.throws(
      () => decodeParallelSearchResponse(c, body, format),
      InvalidParallelSearchProtocol,
    );
  }
});
test('response/rawrows/field/url/projection caps and malformed Unicode/native errors deny', () => {
  for (const [key, value, body] of [
    ['maxResponseBytes', 2, { results: [] }],
    ['maxRawResults', 1, hits],
    ['maxFieldBytes', 2, hits],
    ['maxUrlBytes', 2, hits],
    ['maxProjectionBytes', 2, { results: [] }],
  ] as const) {
    const c = captureParallelSearchRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
    );
    assert.throws(
      () => decodeParallelSearchResponse(c, bytes(body), 'json'),
      InvalidParallelSearchProtocol,
    );
  }
  const c = captureParallelSearchRequest(evidence, profile(), input);
  for (const body of [
    Buffer.from([0xc3, 0x28]),
    Buffer.from('{'),
    bytes({ error: 'synthetic-private-error' }),
    bytes({ results: [{ url: 'https://example.invalid', excerpts: null }] }),
    bytes({ results: [{ url: 'https://example.invalid', excerpts: ['\ud800'] }] }),
  ])
    assert.throws(
      () => decodeParallelSearchResponse(c, body, 'json'),
      InvalidParallelSearchProtocol,
    );
});
test('malformed authority URL denial and selected native slicing, scalar clipping and rank', () => {
  const c = captureParallelSearchRequest(evidence, profile(), input);
  for (const url of [
    'https:example.invalid/a',
    'https:/example.invalid/a',
    'https:///example.invalid',
    'https://@example.invalid',
    'https://example.invalid\\a',
    ' https://example.invalid',
    'https://example.invalid/\n',
  ])
    assert.throws(
      () => decodeParallelSearchResponse(c, bytes({ results: [{ url }] }), 'json'),
      InvalidParallelSearchProtocol,
    );
  for (const url of ['https://example.invalid/a%20b?q=%2F', 'http://[2001:db8::1]:8080/a'])
    assert.equal(
      decodeParallelSearchResponse(c, bytes({ results: [{ url }] }), 'json').results[0]?.url,
      url,
    );
  const clipped = captureParallelSearchRequest(
    evidence,
    { ...profile(), bounds: { ...bounds, maxTitleCharacters: 2, maxContentCharacters: 3 } },
    input,
  );
  const r = decodeParallelSearchResponse(
    clipped,
    bytes({
      results: [
        { url: '' },
        { url: 'https://example.invalid', title: '&#x1f600;XYZ', excerpts: ['&#x1f600;XYZ'] },
        { url: 'https:unselected.invalid' },
      ],
    }),
    'json',
  );
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0]?.title, '…');
  assert.equal(r.results[0]?.content, '😀…');
  assert.equal(r.results[0]?.score, 1);
});
test('missing/null/empty native collections and reported zero usage do not become measured usage', () => {
  const c = captureParallelSearchRequest(evidence, profile(), input);
  for (const [data, state] of [
    [{}, 'absent'],
    [{ results: null }, 'null'],
    [{ results: [] }, 'array'],
  ] as const) {
    const r = decodeParallelSearchResponse(
      c,
      bytes({ ...data, usage: { tokens: 0, cost: 0 } }),
      'json',
    );
    assert.equal(r.collectionState, state);
    assert.equal(r.usage, 'unknown');
    assert.equal('cost' in r, false);
  }
});
test('immutable pure capture is not approval, copied captures deny and no fetch occurs', () => {
  const p = profile('mcp'),
    i = { ...input },
    c = captureParallelSearchRequest(evidence, p, i);
  p.bounds.maxResults = 1;
  i.query = 'changed';
  assert.equal(c.body.query, input.query);
  assert.equal(Object.isFrozen(c.target), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeParallelSearchResponse(fake, bytes(rpc()), 'json'),
      InvalidParallelSearchProtocol,
    );
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected');
  }) as typeof fetch;
  try {
    decodeParallelSearchResponse(c, bytes(rpc()), 'json');
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});
test('JSON node budget is aggregate across prior frame, selected RPC and nested payload', () => {
  const c = captureParallelSearchRequest(
    evidence,
    { ...profile('mcp'), bounds: { ...bounds, maxJsonNodes: 10 } },
    input,
  );
  assert.equal(
    decodeParallelSearchResponse(c, bytes(rpc({ results: [] })), 'json').results.length,
    0,
  );
  assert.throws(
    () =>
      decodeParallelSearchResponse(
        c,
        Buffer.from(`data: {}\n\ndata: ${JSON.stringify(rpc({ results: [] }))}\n\n`),
        'sse',
      ),
    InvalidParallelSearchProtocol,
  );
});
