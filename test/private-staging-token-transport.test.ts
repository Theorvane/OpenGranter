import assert from 'node:assert/strict';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createPrivateStagingTokenTransport } from '../src/gateway/private-staging-token-transport.ts';
import type { HttpsRequestPort } from '../src/providers/public-endpoint-network.ts';

const endpoint =
  'https://og-issuer.handgarden.kr/realms/opengranter-staging-932/protocol/openid-connect/token';
const init = () => ({
  method: 'POST',
  redirect: 'error' as const,
  cache: 'no-store' as const,
  signal: new AbortController().signal,
  body: 'grant_type=authorization_code',
  headers: {
    authorization: 'Basic c3ludGhldGljOg==',
    'content-type': 'application/x-www-form-urlencoded',
  },
});
test('isolated transport sends one exact TLS-pinned Basic POST with bounded response', async () => {
  let calls = 0;
  const request: HttpsRequestPort = (options, receive) => {
    calls++;
    assert.equal(options.hostname, 'og-issuer.handgarden.kr');
    assert.equal(options.servername, 'og-issuer.handgarden.kr');
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.localAddress, '172.29.49.5');
    assert.equal(options.agent, false);
    assert.equal(options.path, '/realms/opengranter-staging-932/protocol/openid-connect/token');
    assert.ok(options.lookup);
    const lookup = options.lookup as unknown as (
      host: string,
      options: { all: boolean },
      cb: (error: unknown, address: unknown, family: unknown) => void,
    ) => void;
    lookup('ignored', { all: false }, (error, address, family) =>
      assert.deepEqual([error, address, family], [null, '172.29.49.4', 4]),
    );
    const output = new PassThrough();
    queueMicrotask(() => {
      const response = new PassThrough() as unknown as IncomingMessage;
      response.statusCode = 200;
      response.headers = { 'content-type': 'application/json' };
      receive(response);
      (response as unknown as PassThrough).end('{}');
    });
    return output as unknown as ClientRequest;
  };
  const response = await createPrivateStagingTokenTransport(request)(endpoint, init());
  assert.equal(await response.text(), '{}');
  assert.equal(calls, 1);
});
test('transport rejects aliases, mixed authority, redirect, compression, over-limit and aborted work without follow-up', async () => {
  let calls = 0;
  const forbidden: HttpsRequestPort = () => {
    calls++;
    throw Error('synthetic-sensitive-driver');
  };
  const send = createPrivateStagingTokenTransport(forbidden);
  for (const url of [
    endpoint + '?',
    endpoint + '#x',
    endpoint.replace('https:', 'http:'),
    endpoint.replace('og-issuer', 'other'),
    endpoint.replace('.kr/', '.kr:444/'),
  ])
    await assert.rejects(send(url, init()), /Private staging token exchange unavailable/u);
  await assert.rejects(
    send(endpoint, { ...init(), headers: { ...init().headers, cookie: 'synthetic' } }),
    /Private staging token exchange unavailable/u,
  );
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(send(endpoint, { ...init(), signal: abort.signal }));
  assert.equal(calls, 0);
  for (const mode of ['redirect', 'compression', 'oversize', 'abort']) {
    const controller = new AbortController();
    let attempted = 0;
    const request: HttpsRequestPort = (_options, receive) => {
      attempted++;
      const outgoing = new PassThrough();
      queueMicrotask(() => {
        const response = new PassThrough() as unknown as IncomingMessage;
        response.statusCode = mode === 'redirect' ? 303 : 200;
        response.headers = {
          'content-type': 'application/json',
          ...(mode === 'compression' ? { 'content-encoding': 'gzip' } : {}),
        };
        receive(response);
        if (mode === 'abort') controller.abort();
        else
          (response as unknown as PassThrough).end(
            mode === 'oversize' ? Buffer.alloc(65537) : '{}',
          );
      });
      return outgoing as unknown as ClientRequest;
    };
    await assert.rejects(
      createPrivateStagingTokenTransport(request)(endpoint, {
        ...init(),
        signal: controller.signal,
      }),
      /Private staging token exchange unavailable/u,
    );
    assert.equal(attempted, 1);
  }
});
