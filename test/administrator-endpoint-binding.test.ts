import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAdministratorEndpointBindings,
  digestEndpointRecord,
  digestEndpointRequest,
  InvalidEndpointAdmission,
} from '../src/providers/administrator-endpoint-binding.ts';

import { record, request } from './helpers/administrator-endpoint-fixture.ts';

test('private started-admission identity produces a single-use immutable endpoint lease', async () => {
  const admission = Object.freeze({});
  const current = record();
  let reads = 0;
  const bindings = createAdministratorEndpointBindings({
    readStartedAdmission: async (value) => {
      reads += 1;
      return value === admission ? current : undefined;
    },
    now: () => 10,
  });
  const signal = new AbortController().signal;
  const handle = await bindings.resolve(admission, digestEndpointRequest(request), signal);
  assert.equal(await bindings.resolve(admission, digestEndpointRequest(request), signal), handle);
  for (const forged of [{}, JSON.parse(JSON.stringify(handle)), structuredClone(handle), current]) {
    await assert.rejects(
      bindings.consume(forged, digestEndpointRequest(request)),
      InvalidEndpointAdmission,
    );
  }
  const lease = await bindings.consume(handle, digestEndpointRequest(request));
  assert.equal(lease.binding.credentialRef, 'secret:synthetic');
  assert.equal(Object.isFrozen(lease.binding.endpoint), true);
  await lease.assertCurrent();
  assert.ok(reads >= 3);
  await assert.rejects(
    bindings.consume(handle, digestEndpointRequest(request)),
    InvalidEndpointAdmission,
  );
});

test('deserialized admission identity, full request mismatch and cancellation cannot mint authority', async () => {
  const admission = Object.freeze({});
  const current = record();
  const bindings = createAdministratorEndpointBindings({
    readStartedAdmission: async (value) => (value === admission ? current : undefined),
    now: () => 10,
  });
  const signal = new AbortController().signal;
  await assert.rejects(
    bindings.resolve({}, digestEndpointRequest(request), signal),
    InvalidEndpointAdmission,
  );
  await assert.rejects(
    bindings.resolve(admission, digestEndpointRequest({ ...request, max_tokens: 9 }), signal),
    InvalidEndpointAdmission,
  );
  const aborted = new AbortController();
  aborted.abort('synthetic-private-cause');
  await assert.rejects(
    bindings.resolve(admission, digestEndpointRequest(request), aborted.signal),
    InvalidEndpointAdmission,
  );
});

test('current generation/revision/body/fencing/expiry/digest changes reject captured handles', async () => {
  for (const change of [
    'generation',
    'revision',
    'request',
    'fence',
    'expiry',
    'endpoint',
    'digest',
    'owner',
    'tuple',
    'liability',
  ] as const) {
    const admission = {};
    let current = record();
    let now = 10;
    const bindings = createAdministratorEndpointBindings({
      readStartedAdmission: async (value) => (value === admission ? current : undefined),
      now: () => now,
    });
    const handle = await bindings.resolve(
      admission,
      digestEndpointRequest(request),
      new AbortController().signal,
    );
    if (change === 'generation') current.binding.generation += 1;
    if (change === 'revision') current.binding.registryPin.revision = 'r2';
    if (change === 'request')
      current.requestDigest = digestEndpointRequest({ ...request, temperature: 0 });
    if (change === 'fence') current.attempt.fencingToken = 'other-owner-token';
    if (change === 'expiry') now = current.expiresAtMs;
    if (change === 'endpoint') current.binding.endpoint.origin = 'https://other.example.com';
    if (change === 'digest') current.digest = 'd'.repeat(64);
    if (change === 'owner') current.attempt.reservationOwner.principalId = 'other';
    if (change === 'tuple') current.attempt.finalProviderId = 'other';
    if (change === 'liability') current.liability.maxOutputTokens = 1;
    if (change !== 'digest') {
      const { digest: _, ...unsigned } = current;
      current = { ...unsigned, digest: digestEndpointRecord(unsigned) };
    }
    await assert.rejects(
      bindings.consume(handle, digestEndpointRequest(request)),
      InvalidEndpointAdmission,
      change,
    );
  }
});

test('unsafe destinations never issue a handle, regardless of a syntactically valid digest', async () => {
  for (const endpoint of [
    { origin: 'http://api.mistral.ai', path: '/v1/chat/completions' },
    { origin: 'https://127.0.0.1', path: '/v1/chat/completions' },
    { origin: 'https://api.mistral.ai:8443', path: '/v1/chat/completions' },
    { origin: 'https://synthetic-key@api.mistral.ai', path: '/v1/chat/completions' },
    { origin: 'https://api.mistral.ai', path: '/v1/../chat/completions' },
    { origin: 'https://api.mistral.ai', path: '/v1/chat/completions?key=synthetic' },
    { origin: 'https://api.mistral.ai', path: '/v1/%2e/chat/completions' },
  ]) {
    const current = record();
    current.binding.endpoint = endpoint;
    const bindings = createAdministratorEndpointBindings({
      readStartedAdmission: async () => current,
      now: () => 10,
    });
    await assert.rejects(
      bindings.resolve({}, digestEndpointRequest(request), new AbortController().signal),
      InvalidEndpointAdmission,
    );
  }
});

test('another adapter instance cannot replay the same private started-admission identity', async () => {
  const admission = {};
  const current = record();
  const ports = {
    readStartedAdmission: async (value: object) => (value === admission ? current : undefined),
    now: () => 10,
  };
  const first = createAdministratorEndpointBindings(ports);
  const second = createAdministratorEndpointBindings(ports);
  const digest = digestEndpointRequest(request);
  const one = await first.resolve(admission, digest, new AbortController().signal);
  const two = await second.resolve(admission, digest, new AbortController().signal);
  await first.consume(one, digest);
  await assert.rejects(second.consume(two, digest), InvalidEndpointAdmission);
});

test('Backend versioned HMAC reference is preserved; bare digests cannot impersonate request binding', async () => {
  const original = record();
  const { digest: _, ...unsigned } = original;
  unsigned.requestBinding = `hmac-sha256/v1/server-key_1/${'c'.repeat(64)}`;
  const current = { ...unsigned, digest: digestEndpointRecord(unsigned) };
  const admission = {};
  const bindings = createAdministratorEndpointBindings({
    readStartedAdmission: async (identity) => (identity === admission ? current : undefined),
    now: () => 10,
  });
  const handle = await bindings.resolve(
    admission,
    digestEndpointRequest(request),
    new AbortController().signal,
  );
  const lease = await bindings.consume(handle, digestEndpointRequest(request));
  assert.equal(lease.attempt.requestId, 'request');
  assert.throws(
    () => digestEndpointRecord({ ...unsigned, requestBinding: 'c'.repeat(64) }),
    InvalidEndpointAdmission,
  );
});

test('reservation fencing is opaque owner identity rather than an invented numeric counter', async () => {
  const { digest: _, ...unsigned } = record();
  const input = { ...unsigned, attempt: { ...unsigned.attempt, fencingToken: 'owner-token-v1' } };
  const current = { ...input, digest: digestEndpointRecord(input) };
  const admission = {};
  const bindings = createAdministratorEndpointBindings({
    readStartedAdmission: async (value) => (value === admission ? current : undefined),
    now: () => 10,
  });
  const handle = await bindings.resolve(
    admission,
    digestEndpointRequest(request),
    new AbortController().signal,
  );
  const lease = await bindings.consume(handle, digestEndpointRequest(request));
  assert.equal(lease.attempt.fencingToken, 'owner-token-v1');
});
