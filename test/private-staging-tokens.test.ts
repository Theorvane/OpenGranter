import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createPrivateStagingTokenValidator } from '../src/identity/private-staging-tokens.ts';
import { createSsoAccessTokenFixture } from './sso-access-token-fixture.ts';

test('staging validates untouched signed tokens and rejects narrower authority mismatches', async () => {
  const f = await createSsoAccessTokenFixture();
  const now = f.nowSeconds;
  const validator = createPrivateStagingTokenValidator({ ...f.config, clientId: 'human-ui' });
  const patch = { iat: now, exp: now + 300, auth_time: now };
  const access = await f.token(patch);
  const hash = createHash('sha256').update(access).digest().subarray(0, 16).toString('base64url');
  const id = (changes: Record<string, unknown> = {}) =>
    f.token(
      { ...patch, aud: 'human-ui', nonce: 'nonce', at_hash: hash, ...changes },
      { typ: 'JWT' },
    );
  assert.deepEqual(await validator(access, await id(), 'nonce', now * 1000), {
    issuer: f.issuer,
    subject: f.subject,
    expiresAt: (now + 300) * 1000,
  });
  for (const changes of [
    { client_id: 'other' },
    { aud: [f.audience, 'extra'] },
    { exp: now + 301 },
    { auth_time: now - 61 },
    { auth_time: undefined },
    { jti: undefined },
  ])
    assert.equal(
      await validator(await f.token({ ...patch, ...changes }), await id(), 'nonce', now * 1000),
      undefined,
    );
  for (const changes of [
    { nonce: 'wrong' },
    { azp: 'other' },
    { aud: ['human-ui', 'extra'] },
    { sub: 'other' },
    { at_hash: 'wrong' },
    { exp: now },
    { auth_time: now - 1 },
  ])
    assert.equal(await validator(access, await id(changes), 'nonce', now * 1000), undefined);
  assert.equal(await validator(access, await id(), 'wrong', now * 1000), undefined);
  assert.equal(await validator(await id(), await id(), 'nonce', now * 1000), undefined);
});

test('staging snapshot rejects raw issuer x5c and unknown keys without discovery', async () => {
  const f = await createSsoAccessTokenFixture();
  assert.throws(() =>
    createPrivateStagingTokenValidator({
      ...f.config,
      clientId: 'human-ui',
      jwks: { keys: [{ ...f.publicJwk, x5c: ['not-approved'] }] },
    }),
  );
  const validate = createPrivateStagingTokenValidator({ ...f.config, clientId: 'human-ui' });
  const token = await f.token(
    { iat: f.nowSeconds, exp: f.nowSeconds + 300, auth_time: f.nowSeconds },
    { kid: 'unknown' },
  );
  assert.equal(await validate(token, token, 'nonce', f.nowSeconds * 1000), undefined);
});
