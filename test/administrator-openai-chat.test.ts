import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import {
  digestEndpointRecord,
  digestEndpointRequest,
} from '../src/providers/administrator-endpoint-binding.ts';
import { createAdministratorOpenAiChatAdapter } from '../src/providers/administrator-openai-chat.ts';
import { DirectProviderFailure } from '../src/routing/invoke-jev-managed-route.ts';
import { invokeOwnedRoute } from '../src/routing/owned-route.ts';
import { record, request } from './helpers/administrator-endpoint-fixture.ts';

function fixture(
  options: {
    status?: number;
    response?: unknown;
    missingKey?: boolean;
    key?: string;
    input?: unknown;
    onBodyEnd?: () => void;
    configure?: (value: ReturnType<typeof record>) => void;
    onDns?: () => void;
    onSecret?: () => void;
  } = {},
) {
  const admission = Object.freeze({});
  let current = record();
  options.configure?.(current);
  let clock = 10;
  const input = options.input ?? request;
  current.requestDigest = digestEndpointRequest(input);
  const seal = () => {
    const { digest: _, ...unsigned } = current;
    current = { ...unsigned, digest: digestEndpointRecord(unsigned) };
  };
  seal();
  const events: string[] = [];
  const bodies: unknown[] = [];
  const sockets: RequestOptions[] = [];
  const adapter = createAdministratorOpenAiChatAdapter({
    admission: {
      readStartedAdmission: async (identity) => {
        events.push('fence');
        return identity === admission ? current : undefined;
      },
      now: () => clock,
    },
    resolveSecret: async (ref) => {
      events.push('secret');
      options.onSecret?.();
      assert.equal(ref, current.binding.credentialRef);
      return options.missingKey ? undefined : (options.key ?? ' synthetic-key ');
    },
    network: {
      resolveHost: async () => {
        events.push('dns');
        options.onDns?.();
        return [{ address: '1.1.1.1', family: 4 }];
      },
      request: (settings, receive) => {
        events.push('contact');
        sockets.push(settings);
        const outgoing = new EventEmitter();
        Object.assign(outgoing, {
          destroy: () => outgoing,
          end: (body: Uint8Array) => {
            bodies.push(JSON.parse(new TextDecoder().decode(body)));
            const stream = new PassThrough();
            Object.assign(stream, { statusCode: options.status ?? 200, headers: {} });
            receive(stream as unknown as IncomingMessage);
            stream.once('end', () => options.onBodyEnd?.());
            stream.end(
              JSON.stringify(
                options.response ?? {
                  id: 'synthetic-completion',
                  object: 'chat.completion',
                  created: 1,
                  model: current.binding.upstreamModelId,
                  choices: [
                    {
                      index: 0,
                      message: { role: 'assistant', content: 'Synthetic answer' },
                      finish_reason: 'stop',
                    },
                  ],
                  usage: { prompt_tokens: 3 },
                },
              ),
            );
          },
        });
        return outgoing as unknown as ClientRequest;
      },
    },
  });
  return {
    adapter,
    admission,
    input,
    events,
    bodies,
    sockets,
    current: () => current,
    seal,
    expire: () => {
      clock = 5000;
    },
  };
}

test('actual source Mistral plaintext framing is runnable through the pinned endpoint and private admission', async () => {
  const f = fixture();
  const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
  const result = await f.adapter.invoke(handle, request);
  assert.deepEqual(f.bodies, [
    { model: 'ministral-8b-latest', messages: request.messages, max_tokens: 8, stream: false },
  ]);
  const socket = f.sockets[0];
  assert.ok(socket);
  assert.ok(socket.headers);
  assert.equal(socket.hostname, 'api.mistral.ai');
  assert.equal((socket.headers as Record<string, string>).authorization, 'Bearer synthetic-key');
  assert.equal(result.model, 'mistral-text');
  assert.deepEqual(result.usage, { prompt_tokens: 3 });
  assert.equal(f.events.filter((event) => event === 'contact').length, 1);
  assert.ok(f.events.indexOf('dns') < f.events.indexOf('secret'));
  assert.equal(f.events[f.events.indexOf('contact') - 1], 'fence');
  assert.equal(f.events[f.events.length - 1], 'fence');
  await assert.rejects(f.adapter.invoke(handle, request), DirectProviderFailure);
});

test('forged handles, deserialized admission and full body/options mismatch make zero secret/socket calls', async () => {
  const f = fixture();
  const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
  await assert.rejects(f.adapter.resolve({}, request, new AbortController().signal));
  for (const value of [{}, JSON.parse(JSON.stringify(handle)), f.current()])
    await assert.rejects(f.adapter.invoke(value, request), DirectProviderFailure);
  for (const change of [
    { max_tokens: 9 },
    { temperature: 0 },
    { messages: [{ role: 'user', content: 'Changed' }] },
    { model: 'other' },
    { stream: false },
    { provider: { only: ['other'] } },
  ])
    await assert.rejects(
      f.adapter.invoke(handle, { ...request, ...change }),
      DirectProviderFailure,
    );
  assert.equal(f.events.includes('secret'), false);
  assert.equal(f.events.includes('contact'), false);
});

test('changed current generation, owner, full body binding or expiry never reaches credentials/contact', async () => {
  for (const change of ['generation', 'owner', 'body', 'expiry'] as const) {
    const f = fixture();
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    if (change === 'generation') f.current().binding.generation += 1;
    if (change === 'owner') f.current().attempt.reservationOwner.principalId = 'other';
    if (change === 'body')
      f.current().requestBinding = `hmac-sha256/v1/server-key_1/${'d'.repeat(64)}`;
    if (change === 'expiry') f.expire();
    f.seal();
    await assert.rejects(f.adapter.invoke(handle, request), DirectProviderFailure);
    assert.equal(f.events.includes('secret'), false);
    assert.equal(f.events.includes('contact'), false);
  }
});

test('missing credentials deny without contact and HTTP failures preserve uncertainty without raw bodies/replay', async () => {
  const missing = fixture({ missingKey: true });
  const h = await missing.adapter.resolve(missing.admission, request, new AbortController().signal);
  await assert.rejects(
    missing.adapter.invoke(h, request),
    (error: unknown) => error instanceof DirectProviderFailure && !error.possiblyBilled,
  );
  assert.equal(missing.events.includes('contact'), false);
  for (const status of [302, 401, 429, 503]) {
    const f = fixture({ status, response: { error: 'synthetic-key' } });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) =>
        error instanceof DirectProviderFailure &&
        error.responseStarted &&
        error.possiblyBilled &&
        !error.message.includes('synthetic-key'),
    );
    await assert.rejects(f.adapter.invoke(handle, request));
    assert.equal(f.events.filter((event) => event === 'contact').length, 1);
  }
});

test('owned execution denies IAM/capability/health/quota/audit/reservation before the adapter resolves', async () => {
  for (const denial of [
    'iam',
    'model-deny',
    'provider-deny',
    'capability',
    'health',
    'quota',
    'audit',
    'reservation',
  ] as const) {
    const f = fixture();
    const result = await invokeOwnedRoute({
      principalId: 'user',
      credentialId: 'token',
      policyVersions: [],
      requestId: 'request',
      routeVersion: 'r1',
      modelAlias: request.model,
      principalActive: true,
      statements:
        denial === 'iam'
          ? []
          : [
              { effect: 'Allow', actions: ['llm:*'], resources: ['*'] },
              ...(denial === 'model-deny' || denial === 'provider-deny'
                ? [
                    {
                      effect: 'Deny' as const,
                      actions: ['llm:*'],
                      resources: [
                        denial === 'model-deny' ? `model:${request.model}` : 'provider:mistral',
                      ],
                    },
                  ]
                : []),
            ],
      candidates: [
        {
          id: 'slot',
          registrationId: 'mistral',
          providerId: 'mistral',
          upstreamModelId: 'ministral-8b-latest',
          priority: 0,
          capabilityEligible: denial !== 'capability',
          healthy: denial !== 'health',
          quotaEligible: denial !== 'quota',
        },
      ],
      registrations: [{ id: 'mistral', providerId: 'mistral', kind: 'direct' }],
      ports: {
        reserve: async () => (denial === 'reservation' ? undefined : { complete: async () => {} }),
        writeAudit: async () => {
          if (denial === 'audit') throw Error('synthetic');
        },
        writeUsage: async () => {},
        invokeDirect: async () => {
          const h = await f.adapter.resolve(f.admission, request, new AbortController().signal);
          return f.adapter.invoke(h, request);
        },
        invokeOpenRouter: async () => {
          throw Error('unexpected');
        },
      },
    });
    assert.notEqual(result.status, 'invoked');
    assert.equal(f.events.length, 0);
  }
});

test('revoked authority during the response cannot return content as successful current execution', async () => {
  let revoke = () => {};
  const f = fixture({ onBodyEnd: () => revoke() });
  revoke = () => {
    f.current().binding.generation += 1;
    f.seal();
  };
  const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
  await assert.rejects(
    f.adapter.invoke(handle, request),
    (error: unknown) =>
      error instanceof DirectProviderFailure && error.responseStarted && error.possiblyBilled,
  );
  assert.equal(f.events.filter((event) => event === 'contact').length, 1);
});

test('entire bounded Backend request preserves n and completion-token alias in admission, emits one exact source budget', async () => {
  const input = { ...request, n: 1, max_completion_tokens: 8 };
  const f = fixture({ input });
  const handle = await f.adapter.resolve(f.admission, input, new AbortController().signal);
  await f.adapter.invoke(handle, input);
  assert.deepEqual(f.bodies, [
    { model: 'ministral-8b-latest', messages: request.messages, max_tokens: 8, stream: false },
  ]);
  const mismatch = fixture({ input: { ...input, max_completion_tokens: 9 } });
  await assert.rejects(async () =>
    mismatch.adapter.resolve(mismatch.admission, mismatch.input, new AbortController().signal),
  );
  assert.equal(mismatch.events.includes('contact'), false);
});

test('source-proven Groq and explicit domestic Zhipu endpoint facets use exact model/key/provider binding without probing', async () => {
  for (const candidate of [
    {
      row: 'credential-row-5',
      modelRow: 'models-52',
      model: 'openai/gpt-oss-120b',
      provider: 'groq',
      origin: 'https://api.groq.com',
      path: '/openai/v1/chat/completions',
    },
    {
      row: 'credential-row-55',
      modelRow: 'models-23',
      model: 'glm-4.5-flash',
      provider: 'zhipu',
      origin: 'https://open.bigmodel.cn',
      path: '/api/paas/v4/chat/completions',
    },
  ]) {
    const f = fixture({
      configure: (current) => {
        Object.assign(current.binding, {
          sourceCredentialRowRef: candidate.row,
          sourceModelRowRef: candidate.modelRow,
          upstreamModelId: candidate.model,
          transportProviderId: candidate.provider,
          finalProviderId: candidate.provider,
          endpoint: { origin: candidate.origin, path: candidate.path },
        });
        Object.assign(current.attempt, {
          upstreamModelId: candidate.model,
          transportProviderId: candidate.provider,
          finalProviderId: candidate.provider,
        });
      },
    });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    const result = await f.adapter.invoke(handle, request);
    assert.equal(result.model, request.model);
    assert.deepEqual(f.bodies, [
      { model: candidate.model, messages: request.messages, max_tokens: 8, stream: false },
    ]);
    assert.equal(f.sockets[0]?.hostname, new URL(candidate.origin).hostname);
    assert.equal(f.sockets[0]?.path, candidate.path);
    assert.equal(f.events.filter((event) => event === 'contact').length, 1);
  }
});

test('cancellation through DNS, secret resolution and response body never replays and preserves contact uncertainty', async () => {
  for (const stage of ['dns', 'secret', 'body'] as const) {
    const controller = new AbortController();
    const abort = () => controller.abort('synthetic-private-reason');
    const f = fixture({
      ...(stage === 'dns' ? { onDns: abort } : {}),
      ...(stage === 'secret' ? { onSecret: abort } : {}),
      ...(stage === 'body' ? { onBodyEnd: abort } : {}),
    });
    const handle = await f.adapter.resolve(f.admission, request, controller.signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) =>
        error instanceof DirectProviderFailure &&
        error.possiblyBilled === (stage === 'body') &&
        error.responseStarted === (stage === 'body') &&
        !error.message.includes('synthetic-private'),
    );
    await assert.rejects(f.adapter.invoke(handle, request));
    assert.equal(f.events.filter((event) => event === 'contact').length, stage === 'body' ? 1 : 0);
    if (stage === 'dns') assert.equal(f.events.includes('secret'), false);
  }
});

test('expiry or changed endpoint during DNS rejects before secret resolution and contact', async () => {
  for (const change of ['expiry', 'endpoint'] as const) {
    let mutate = () => {};
    const f = fixture({ onDns: () => mutate() });
    mutate = () => {
      if (change === 'expiry') f.expire();
      else {
        f.current().binding.endpoint.origin = 'https://other.example.com';
        f.seal();
      }
    };
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) => error instanceof DirectProviderFailure && !error.possiblyBilled,
    );
    assert.equal(f.events.includes('secret'), false);
    assert.equal(f.events.includes('contact'), false);
  }
});

test('malformed bearer credentials fail before attempted contact and cannot fabricate billed uncertainty', async () => {
  for (const key of ['synthetic key', 'synthetic\nkey', 'no-key', '   ']) {
    const f = fixture({ key });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) =>
        error instanceof DirectProviderFailure && !error.possiblyBilled && !error.responseStarted,
    );
    assert.equal(f.events.includes('contact'), false);
  }
});

test('existing owned executor requires per-attempt usage, audit and reconciliation after runnable adapter result', async () => {
  for (const failure of ['none', 'usage', 'outcome-audit', 'reconciliation'] as const) {
    const f = fixture();
    const events: string[] = [];
    const result = await invokeOwnedRoute({
      principalId: 'user',
      credentialId: 'token',
      policyVersions: [],
      requestId: 'request',
      routeVersion: 'r1',
      modelAlias: request.model,
      principalActive: true,
      statements: [{ effect: 'Allow', actions: ['llm:*'], resources: ['*'] }],
      candidates: [
        {
          id: 'slot',
          registrationId: 'mistral',
          providerId: 'mistral',
          upstreamModelId: 'ministral-8b-latest',
          priority: 0,
          capabilityEligible: true,
          healthy: true,
          quotaEligible: true,
        },
      ],
      registrations: [{ id: 'mistral', providerId: 'mistral', kind: 'direct' }],
      ports: {
        reserve: async () => ({
          complete: async () => {
            events.push('reconcile');
            if (failure === 'reconciliation') throw Error('synthetic');
          },
        }),
        writeUsage: async (usage) => {
          events.push('usage');
          assert.equal(usage.attemptId, 'request/managed/1');
          if (failure === 'usage') throw Error('synthetic');
        },
        writeAudit: async (event) => {
          events.push(event.kind);
          if (
            failure === 'outcome-audit' &&
            event.kind === 'attempt' &&
            event.outcome === 'succeeded'
          )
            throw Error('synthetic');
        },
        invokeDirect: async () => {
          events.push('invoke');
          const handle = await f.adapter.resolve(
            f.admission,
            request,
            new AbortController().signal,
          );
          return f.adapter.invoke(handle, request);
        },
        invokeOpenRouter: async () => {
          throw Error('unexpected');
        },
      },
    });
    assert.equal(f.events.filter((event) => event === 'contact').length, 1);
    assert.ok(events.indexOf('usage') > events.indexOf('invoke'));
    assert.equal(result.status === 'invoked', failure === 'none');
    if (result.status === 'failed') assert.equal(result.possiblyBilled, true);
  }
});

test('usage absence stays unknown, exact zero survives and mismatched/in-band responses fail without replay', async () => {
  const envelope = {
    id: 'synthetic',
    object: 'chat.completion',
    created: 1,
    model: 'ministral-8b-latest',
    choices: [
      { index: 0, message: { role: 'assistant', content: 'Synthetic' }, finish_reason: 'stop' },
    ],
  };
  for (const usage of [
    undefined,
    {},
    { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  ]) {
    const f = fixture({ response: { ...envelope, ...(usage === undefined ? {} : { usage }) } });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    const result = await f.adapter.invoke(handle, request);
    assert.deepEqual(result.usage, usage && Object.keys(usage).length ? usage : undefined);
  }
  for (const response of [
    { ...envelope, model: 'other' },
    { ...envelope, error: { message: 'synthetic-private-provider-body' } },
    { ...envelope, choices: [] },
  ]) {
    const f = fixture({ response });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) =>
        error instanceof DirectProviderFailure &&
        error.possiblyBilled &&
        error.responseStarted &&
        !error.message.includes('private-provider'),
    );
    await assert.rejects(f.adapter.invoke(handle, request));
    assert.equal(f.events.filter((event) => event === 'contact').length, 1);
  }
});

test('input/wire/output caps, unsupported auth facets and unevaluated final destinations reject before DNS or secrets', async () => {
  for (const change of ['input', 'wire', 'output', 'provider', 'openrouter', 'source'] as const) {
    const f = fixture({
      configure: (current) => {
        if (change === 'input') current.binding.maxInputBytes = 1;
        if (change === 'wire') current.binding.maxWireBytes = 1;
        if (change === 'output') current.binding.maxOutputTokens = 1;
        if (change === 'provider') {
          current.binding.finalProviderId = 'unevaluated';
          current.attempt.finalProviderId = 'unevaluated';
        }
        if (change === 'openrouter') current.binding.sourceCredentialRowRef = 'credential-row-6';
        if (change === 'source') current.binding.sourceContract.digest = 'd'.repeat(64);
      },
    });
    const handle = await f.adapter.resolve(f.admission, request, new AbortController().signal);
    await assert.rejects(
      f.adapter.invoke(handle, request),
      (error: unknown) => error instanceof DirectProviderFailure && !error.possiblyBilled,
    );
    assert.equal(
      f.events.some((event) => ['dns', 'secret', 'contact'].includes(event)),
      false,
    );
  }
});
