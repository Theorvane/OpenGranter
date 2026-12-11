import { createHash } from 'node:crypto';
import { createLocalJWKSet, jwtVerify } from 'jose';
import {
  createRfc9068SsoAccessTokenVerifier,
  type SsoAccessTokenConfiguration,
  type VerifiedSsoIdentity,
} from './rfc9068-sso-access-tokens.ts';

export interface BuiltinManagementSsoTokenConfiguration extends SsoAccessTokenConfiguration {
  readonly clientId: string;
}

export interface VerifiedBuiltinManagementSsoTokens extends VerifiedSsoIdentity {
  readonly expiresAt: number;
}

function opaque(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (
      code === 0 ||
      code < 32 ||
      code === 127 ||
      (character.length === 1 && code >= 0xd800 && code <= 0xdfff)
    )
      return false;
  }
  return true;
}

function numericDate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function exactSingleAudience(value: unknown, expected: string): boolean {
  return (
    value === expected || (Array.isArray(value) && value.length === 1 && value[0] === expected)
  );
}

/**
 * Validate BOTH the RFC 9068 access token (via the unchanged API verifier plus strict BFF claims)
 * and the OIDC ID token against a minimal administrator-supplied RS256 public JWKS snapshot.
 * Zero network discovery or key fetches are performed; unknown `kid` fails closed.
 */
export function createBuiltinManagementSsoTokenValidator(
  configuration: BuiltinManagementSsoTokenConfiguration,
): (
  accessToken: string,
  idToken: string,
  nonce: string,
  startedAt: number,
) => Promise<VerifiedBuiltinManagementSsoTokens | undefined> {
  // Validate the original minimal snapshot via the unchanged RFC 9068 verifier before capturing keys.
  createRfc9068SsoAccessTokenVerifier(configuration);
  const { issuer, audience: apiAudience, clientId, now } = configuration;
  if (!opaque(clientId)) throw new Error('Invalid management SSO configuration');
  const approved = configuration.jwks as {
    keys: readonly { kty: string; n: string; e: string; kid: string }[];
  };
  const keys = approved.keys.map((key) => ({
    kty: key.kty,
    n: key.n,
    e: key.e,
    kid: key.kid,
    alg: 'RS256',
    use: 'sig',
    key_ops: ['verify'],
  }));
  const snapshot = { keys };
  const resolveKey = createLocalJWKSet(snapshot);
  // Cache the RFC 9068 verifier and parsed public keys once at startup instead of re-importing per request.
  // verifyRfc9068 reads activeTime synchronously before its first await, so setting it immediately before
  // invoking verifyRfc9068(accessToken) captures the exact per-request timestamp safely.
  let activeTime = 0;
  const verifyRfc9068 = createRfc9068SsoAccessTokenVerifier({
    issuer,
    audience: apiAudience,
    jwks: snapshot,
    now: () => activeTime,
  });

  return async (accessToken, idToken, nonce, startedAt) => {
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
        typeof accessToken !== 'string' ||
        typeof idToken !== 'string' ||
        accessToken.length === 0 ||
        idToken.length === 0 ||
        accessToken.length > 16384 ||
        idToken.length > 16384
      )
        return undefined;

      activeTime = time;
      const pendingIdentity = verifyRfc9068(accessToken);
      const identity = await pendingIdentity;
      if (!identity) return undefined;

      const common = {
        algorithms: ['RS256'],
        issuer,
        clockTolerance: 60,
        currentDate: new Date(time),
        maxTokenAge: 300,
      };
      const { payload: api } = await jwtVerify(accessToken, resolveKey, {
        ...common,
        audience: apiAudience,
        typ: 'at+jwt',
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'jti', 'client_id', 'auth_time'],
      });
      const { payload: human } = await jwtVerify(idToken, resolveKey, {
        ...common,
        audience: clientId,
        typ: 'JWT',
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'auth_time', 'nonce'],
      });

      for (const claims of [api, human]) {
        if (
          !opaque(claims.sub) ||
          !numericDate(claims.exp) ||
          !numericDate(claims.iat) ||
          !numericDate(claims.auth_time) ||
          claims.exp * 1000 <= time ||
          claims.exp <= claims.iat ||
          claims.auth_time > claims.iat ||
          claims.auth_time * 1000 < startedAt - 60000 ||
          claims.auth_time * 1000 > time + 60000 ||
          (claims.nbf !== undefined && (!numericDate(claims.nbf) || claims.nbf >= claims.exp))
        )
          return undefined;
      }

      if (
        !numericDate(api.exp) ||
        !numericDate(api.iat) ||
        api.exp - api.iat > 300 ||
        api.client_id !== clientId ||
        !exactSingleAudience(api.aud, apiAudience) ||
        !exactSingleAudience(human.aud, clientId) ||
        (human.azp !== undefined && human.azp !== clientId) ||
        human.nonce !== nonce ||
        human.sub !== identity.subject ||
        human.auth_time !== api.auth_time
      )
        return undefined;

      if (
        human.at_hash !== undefined &&
        human.at_hash !==
          createHash('sha256').update(accessToken).digest().subarray(0, 16).toString('base64url')
      )
        return undefined;

      return Object.freeze({
        issuer: identity.issuer,
        subject: identity.subject,
        expiresAt: api.exp * 1000,
      });
    } catch {
      return undefined;
    }
  };
}
