import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJevStrategy } from '../src/routing/owned-strategy.ts';
import {
  createSanhouseTransport,
  DEFAULT_SANHOUSE_MAX_RESPONSE_BYTES,
  decodeSanhouseResearchChoice,
  validateSanhouseEndpoint,
} from '../src/routing/sanhouse-choice.ts';

// Infra's historical, nonidentifying observation; this is a consumer contract, not server OpenAPI.
const observed = {
  model: 'dhtocks/malkuth-2b',
  revision: '37ae1672eebcf9ee5417418bd0be49f2e53d9087',
  index: 0,
  choice: 'a',
  probabilities: [0.9977489113807678, 0.002251051366329193],
  inference_ms: 85.34099599637557,
  server_ms: 86.99600599356927,
  queue_ms: 0.0007320049917325377,
  input_tokens: [32],
  state_tokens: 11,
  temperature: 1.1755479062836087,
  truncated: false,
  gpu_allocated_bytes: 3784908800,
  gpu_reserved_bytes: 4116709376,
  license: 'CC-BY-NC-4.0',
  commercial_use_authorized: false,
  action_authorization: false,
  probabilities_calibrated: false,
};
const candidates = ['a', 'b'].map((id) => ({
  id,
  priority: 1,
  providerId: 'openai',
  upstreamModelId: 'gpt',
}));
test('disabled and production-gated composed transport never resolves credentials or calls HTTP', async () => {
  let secrets = 0;
  let network = 0;
  const fetchDecision = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => {
      secrets++;
      return 'fixture-key';
    },
    fetcher: async () => {
      network++;
      return new Response('{}');
    },
  });
  for (const config of [
    {},
    { enabled: false, environment: 'research' as const },
    { enabled: true, environment: 'production' as const },
  ]) {
    assert.equal(
      await createJevStrategy({ ...config, fetchDecision }).select(candidates),
      undefined,
    );
  }
  assert.equal(secrets, 0);
  assert.equal(network, 0);
});
test('observed Sanhouse response is decoded only with consistent index choice and probabilities', () => {
  assert.equal(decodeSanhouseResearchChoice(observed, ['a', 'b']), 'a');
  for (const patch of [
    { index: 1 },
    { index: -1 },
    { index: 0.5 },
    { choice: 'forbidden' },
    { probabilities: [1] },
    { probabilities: [NaN, 0] },
    { probabilities: [1.1, -0.1] },
    { probabilities: [0.5, 0.5] },
    { probabilities: [0.9, 0.9] },
    { truncated: true },
    { commercial_use_authorized: true },
    { probabilities_calibrated: true },
    { action_authorization: true },
    { license: 'unknown' },
  ])
    assert.equal(decodeSanhouseResearchChoice({ ...observed, ...patch }, ['a', 'b']), undefined);
  assert.equal(decodeSanhouseResearchChoice({ response: observed }, ['a', 'b']), undefined);
});
test('Jev default shares no prompt and explicit research decoder can select an eligible ID', async () => {
  let calls = 0;
  const strategy = createJevStrategy({
    enabled: true,
    environment: 'research',
    promptText: 'private',
    decode: decodeSanhouseResearchChoice,
    fetchDecision: async (request) => {
      calls++;
      assert.deepEqual(Object.keys(request).sort(), ['instruction', 'options', 'state']);
      assert.equal(JSON.stringify(request).includes('private'), false);
      assert.deepEqual(request.options, ['a', 'b']);
      return observed;
    },
  });
  assert.deepEqual(await strategy.select(candidates), { candidateId: 'a' });
  assert.equal(calls, 1);
  const shared = createJevStrategy({
    enabled: true,
    environment: 'research',
    sharePrompt: true,
    promptText: 'explicit',
    fetchDecision: async (request) => {
      assert.equal(request.state.prompt, 'explicit');
      return observed;
    },
    decode: decodeSanhouseResearchChoice,
  });
  assert.deepEqual(await shared.select(candidates), { candidateId: 'a' });
});
test('Jev malformed failure uncertainty and noncooperative timeout produce deterministic fallback signal', async () => {
  for (const fetchDecision of [
    async () => null,
    async () => {
      throw new Error('secret');
    },
    async () => ({ ...observed, probabilities: [0.51, 0.49] }),
  ]) {
    assert.equal(
      await createJevStrategy({
        enabled: true,
        environment: 'research',
        fetchDecision,
        decode: decodeSanhouseResearchChoice,
      }).select(candidates),
      undefined,
    );
  }
  let signal: AbortSignal | undefined;
  assert.equal(
    await createJevStrategy({
      enabled: true,
      environment: 'research',
      timeoutMs: 5,
      fetchDecision: async (_request, current) => {
        signal = current;
        return new Promise(() => {});
      },
    }).select(candidates),
    undefined,
  );
  assert.equal(signal?.aborted, true);
});
test('Sanhouse transport fixes endpoint rejects redirects and sanitizes failed responses', async () => {
  let calls = 0;
  const transport = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async (ref) => {
      assert.equal(ref, 'secret/jev');
      return 'fixture-key';
    },
    fetcher: async (url, init) => {
      calls++;
      assert.equal(url, 'https://jev.sanhouse.kr/v1/decisions');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-key');
      return new Response(JSON.stringify(observed));
    },
  });
  const request = { state: { candidates }, instruction: 'Choose', options: ['a', 'b'] };
  assert.deepEqual(await transport(request, new AbortController().signal), observed);
  assert.equal(calls, 1);
  const failure = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => undefined,
    fetcher: async () => {
      throw new Error('unexpected');
    },
  });
  await assert.rejects(failure(request, new AbortController().signal), {
    message: 'Jev decision unavailable',
  });
});

test('Sanhouse endpoint validator rejects non-HTTPS, credentials, query, fragment, and foreign hosts', () => {
  assert.equal(
    validateSanhouseEndpoint('https://jev.sanhouse.kr/v1/decisions'),
    'https://jev.sanhouse.kr/v1/decisions',
  );
  for (const bad of [
    'http://jev.sanhouse.kr/v1/decisions',
    'https://user:pass@jev.sanhouse.kr/v1/decisions',
    'https://@jev.sanhouse.kr/v1/decisions',
    'https://jev.sanhouse.kr:443/v1/decisions',
    'https://jev.sanhouse.kr/v1/../v1/decisions',
    'https://jev.sanhouse.kr/v1/decisions?foo=1',
    'https://jev.sanhouse.kr/v1/decisions#frag',
    'https://evil.example/v1/decisions',
    'not-a-url',
  ]) {
    assert.throws(() => validateSanhouseEndpoint(bad));
  }
});

test('Sanhouse transport enforces bounded 64 KiB response size cap before parsing JSON', async () => {
  const chunk = new TextEncoder().encode(
    'a'.repeat(Math.ceil(DEFAULT_SANHOUSE_MAX_RESPONSE_BYTES * 0.6)),
  );
  let pulls = 0;
  let cancelled = false;
  const transport = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => 'fixture-key',
    fetcher: async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++;
          controller.enqueue(chunk);
          if (pulls >= 5) controller.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  const request = { state: { candidates }, instruction: 'Choose', options: ['a', 'b'] };
  await assert.rejects(transport(request, new AbortController().signal), {
    message: 'Jev decision unavailable',
  });
  assert.equal(cancelled, true);
  assert.equal(pulls < 5, true);
});

test('decodeSanhouseResearchChoice supports configurable concentration and margin thresholds', () => {
  const moderate = { ...observed, probabilities: [0.62, 0.38] };
  assert.equal(decodeSanhouseResearchChoice(moderate, ['a', 'b']), undefined);
  assert.equal(
    decodeSanhouseResearchChoice(moderate, ['a', 'b'], { minProbability: 0.6, minMargin: 0.2 }),
    'a',
  );
  assert.equal(
    decodeSanhouseResearchChoice(moderate, ['a', 'b'], { minProbability: 0.6, minMargin: 0.3 }),
    undefined,
  );
  assert.equal(
    decodeSanhouseResearchChoice(moderate, ['a', 'b'], { minProbability: -0.1, minMargin: 0.2 }),
    undefined,
  );
});

test('createJevStrategy short-circuits single candidate and tool-continuation turns with zero network or secret calls', async () => {
  let secrets = 0;
  let calls = 0;
  const fetchDecision = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => {
      secrets++;
      return 'fixture-key';
    },
    fetcher: async () => {
      calls++;
      return new Response(JSON.stringify(observed));
    },
  });
  const single = createJevStrategy({
    enabled: true,
    environment: 'research',
    fetchDecision,
    decode: decodeSanhouseResearchChoice,
  });
  const firstCandidate = candidates[0];
  assert.ok(firstCandidate);
  assert.equal(await single.select([firstCandidate]), undefined);
  assert.equal(secrets, 0);
  assert.equal(calls, 0);

  const continuation = createJevStrategy({
    enabled: true,
    environment: 'research',
    requestState: {
      signals: {
        hasTools: true,
        hasImage: false,
        messageCount: 3,
        estimatedContextTokens: 50,
        isToolContinuation: true,
      },
    },
    fetchDecision,
    decode: decodeSanhouseResearchChoice,
  });
  assert.equal(await continuation.select(candidates), undefined);
  assert.equal(secrets, 0);
  assert.equal(calls, 0);
});

test('createJevStrategy forwards candidate descriptions and sanitized requestState into Jev state', async () => {
  let seen: unknown;
  const [first, second] = candidates;
  assert.ok(first && second);
  const described = [
    { ...first, description: 'Fast cheap model for simple edits.' },
    { ...second, description: 'Strong reasoning model for debugging.' },
  ];
  const strategy = createJevStrategy({
    enabled: true,
    environment: 'research',
    sharePrompt: true,
    requestState: {
      signals: {
        hasTools: true,
        hasImage: false,
        messageCount: 2,
        estimatedContextTokens: 120,
        isToolContinuation: false,
        requestedMaxOutput: 1024,
      },
      messages: [{ role: 'user', text: 'Debug a race condition' }],
    },
    fetchDecision: async (request) => {
      seen = request;
      return observed;
    },
    decode: decodeSanhouseResearchChoice,
  });
  assert.deepEqual(await strategy.select(described), { candidateId: 'a' });
  assert.deepEqual((seen as { state: { candidates: unknown } }).state.candidates, described);
  assert.deepEqual((seen as { state: { messages: unknown } }).state.messages, [
    { role: 'user', text: 'Debug a race condition' },
  ]);
  assert.deepEqual((seen as { state: { signals: unknown } }).state.signals, {
    hasTools: true,
    hasImage: false,
    messageCount: 2,
    estimatedContextTokens: 120,
    isToolContinuation: false,
    requestedMaxOutput: 1024,
  });
});

test('Sanhouse transport skips resolveSecret when pre-aborted, cancels stalled mid-body streams on abort, and cancels on invalid UTF-8', async () => {
  const request = { state: { candidates }, instruction: 'Choose', options: ['a', 'b'] };

  // 1. Pre-aborted signal must not call resolveSecret or fetcher
  let secrets = 0;
  let fetches = 0;
  const preAborted = new AbortController();
  preAborted.abort();
  const preAbortTransport = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => {
      secrets++;
      return 'fixture-key';
    },
    fetcher: async () => {
      fetches++;
      return new Response(JSON.stringify(observed));
    },
  });
  await assert.rejects(preAbortTransport(request, preAborted.signal), {
    message: 'Jev decision unavailable',
  });
  assert.equal(secrets, 0);
  assert.equal(fetches, 0);

  // 2. Stalled mid-body stream must cancel immediately when signal aborts
  let stallCancelled = false;
  const stallController = new AbortController();
  const stallTransport = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => 'fixture-key',
    fetcher: async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"partial":'));
        },
        cancel() {
          stallCancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  setTimeout(() => stallController.abort(), 15);
  await assert.rejects(stallTransport(request, stallController.signal), {
    message: 'Jev decision unavailable',
  });
  assert.equal(stallCancelled, true);

  // 3. Invalid UTF-8 mid-stream must cancel remaining stream before releasing lock
  let utf8Cancelled = false;
  let utf8Pulls = 0;
  const utf8Transport = createSanhouseTransport({
    credentialRef: 'secret/jev',
    resolveSecret: async () => 'fixture-key',
    fetcher: async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          utf8Pulls++;
          if (utf8Pulls === 1) {
            controller.enqueue(new Uint8Array([0xff, 0xfe, 0xfd]));
          } else {
            controller.enqueue(new TextEncoder().encode('more'));
          }
        },
        cancel() {
          utf8Cancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  await assert.rejects(utf8Transport(request, new AbortController().signal), {
    message: 'Jev decision unavailable',
  });
  assert.equal(utf8Cancelled, true);
});

test('decodeSanhouseResearchChoice conservatively fails closed at IEEE-754 margin boundary [0.6, 0.4] with minMargin 0.2', () => {
  assert.equal(
    decodeSanhouseResearchChoice({ ...observed, probabilities: [0.6, 0.4] }, ['a', 'b'], {
      minProbability: 0.6,
      minMargin: 0.2,
    }),
    undefined,
  );
  assert.equal(
    decodeSanhouseResearchChoice({ ...observed, probabilities: [0.61, 0.39] }, ['a', 'b'], {
      minProbability: 0.6,
      minMargin: 0.2,
    }),
    'a',
  );
});

test('createJevStrategy bounds legacy promptText length and evaluates resolveRequestState lazily only when active', async () => {
  let resolved = 0;
  const lazyDisabled = createJevStrategy({
    enabled: false,
    environment: 'research',
    resolveRequestState: () => {
      resolved++;
      return {
        signals: {
          hasTools: false,
          hasImage: false,
          messageCount: 1,
          estimatedContextTokens: 1,
          isToolContinuation: false,
        },
      };
    },
    fetchDecision: async () => observed,
    decode: decodeSanhouseResearchChoice,
  });
  assert.equal(await lazyDisabled.select(candidates), undefined);
  assert.equal(resolved, 0);

  let seenPrompt = '';
  const boundedLegacy = createJevStrategy({
    enabled: true,
    environment: 'research',
    sharePrompt: true,
    promptText: 'x'.repeat(20_000),
    fetchDecision: async (req) => {
      seenPrompt = req.state.prompt ?? '';
      return observed;
    },
    decode: decodeSanhouseResearchChoice,
  });
  assert.deepEqual(await boundedLegacy.select(candidates), { candidateId: 'a' });
  assert.equal(seenPrompt.length <= 8000, true);
});
