import { createHash } from 'node:crypto';
import { createLocalJWKSet, jwtVerify } from 'jose';
import {
  createRfc9068SsoAccessTokenVerifier,
  type SsoAccessTokenConfiguration,
} from './rfc9068-sso-access-tokens.ts';

function opaque(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 256 &&
    !Array.from(value).some(
      (char) =>
        char.charCodeAt(0) === 0 ||
        (char.length === 1 && char.charCodeAt(0) >= 0xd800 && char.charCodeAt(0) <= 0xdfff),
    )
  );
}
function date(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function audience(value: unknown, expected: string) {
  return (
    value === expected || (Array.isArray(value) && value.length === 1 && value[0] === expected)
  );
}

/** Additional staging session policy. The existing API verifier remains unchanged.
 * Trust is captured as minimal public keys, never network discovery or a token rewrite.
 */
export function createPrivateStagingTokenValidator(
  configuration: SsoAccessTokenConfiguration & { readonly clientId: string },
) {
  const { issuer, audience: apiAudience, clientId, now } = configuration;
  // Validate the original minimal snapshot before capturing its canonical public projection.
  createRfc9068SsoAccessTokenVerifier(configuration);
  if (!opaque(clientId)) throw new Error('Invalid private staging configuration');
  const approved = configuration.jwks as {
    keys: readonly { kty: string; n: string; e: string; kid: string }[];
  };
  const keys = approved.keys.map((key) => {
    return {
      kty: key.kty,
      n: key.n,
      e: key.e,
      kid: key.kid,
      alg: 'RS256',
      use: 'sig',
      key_ops: ['verify'],
    };
  });
  const snapshot = { keys };
  const resolveKey = createLocalJWKSet(snapshot);
  return async (access: string, id: string, nonce: string, startedAt: number) => {
    try {
      const time = now();
      if (
        !Number.isSafeInteger(time) ||
        time < 0 ||
        !Number.isSafeInteger(startedAt) ||
        startedAt < 0 ||
        startedAt > time ||
        !opaque(nonce)
      )
        return undefined;
      if (
        typeof access !== 'string' ||
        typeof id !== 'string' ||
        access.length > 16384 ||
        id.length > 16384
      )
        return undefined;
      const verify = createRfc9068SsoAccessTokenVerifier({
        issuer,
        audience: apiAudience,
        jwks: snapshot,
        now: () => time,
      });
      const identity = await verify(access);
      if (!identity) return undefined;
      const common = {
        algorithms: ['RS256'],
        issuer,
        clockTolerance: 60,
        currentDate: new Date(time),
        maxTokenAge: 300,
      };
      const { payload: api } = await jwtVerify(access, resolveKey, {
        ...common,
        audience: apiAudience,
        typ: 'at+jwt',
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'jti', 'client_id', 'auth_time'],
      });
      const { payload: human } = await jwtVerify(id, resolveKey, {
        ...common,
        audience: clientId,
        typ: 'JWT',
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'auth_time', 'nonce'],
      });
      for (const claims of [api, human]) {
        if (
          !opaque(claims.sub) ||
          !date(claims.exp) ||
          !date(claims.iat) ||
          !date(claims.auth_time) ||
          claims.exp * 1000 <= time ||
          claims.exp <= claims.iat ||
          claims.auth_time > claims.iat ||
          claims.auth_time * 1000 < startedAt - 60000 ||
          claims.auth_time * 1000 > time + 60000 ||
          (claims.nbf !== undefined && (!date(claims.nbf) || claims.nbf >= claims.exp))
        )
          return undefined;
      }
      if (
        !date(api.exp) ||
        !date(api.iat) ||
        api.exp - api.iat > 300 ||
        api.client_id !== clientId ||
        !audience(api.aud, apiAudience) ||
        !audience(human.aud, clientId) ||
        (human.azp !== undefined && human.azp !== clientId) ||
        human.nonce !== nonce ||
        human.sub !== identity.subject ||
        human.auth_time !== api.auth_time
      )
        return undefined;
      if (
        human.at_hash !== undefined &&
        human.at_hash !==
          createHash('sha256').update(access).digest().subarray(0, 16).toString('base64url')
      )
        return undefined;
      return Object.freeze({ ...identity, expiresAt: api.exp * 1000 });
    } catch {
      return undefined;
    }
  };
}
