import {
  createBuiltinManagementSsoTokenValidator,
  type VerifiedBuiltinManagementSsoTokens,
} from '../identity/builtin-management-sso-tokens.ts';
import {
  type BuiltinManagementSsoTokenRequest,
  type BuiltinManagementSsoTransportTlsOptions,
  createBuiltinManagementSsoTokenTransport,
} from './builtin-management-sso-transport.ts';

export const DEFAULT_SSO_DISPLAY_LABEL = 'OIDC Identity Provider';

export interface BuiltinManagementSsoConfiguration {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly clientId: string;
  readonly clientSecret: string | (() => string);
  readonly audience: string;
  readonly jwks: unknown;
  readonly displayLabel?: string;
  readonly exchangeCode?: BuiltinManagementSsoTokenRequest;
  readonly tls?: BuiltinManagementSsoTransportTlsOptions;
}

export interface ValidatedBuiltinManagementSso {
  readonly issuer: string;
  readonly issuerOrigin: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly callbackUri: string;
  readonly clientId: string;
  readonly readClientSecret: () => string;
  readonly audience: string;
  readonly displayLabel: string;
  readonly exchangeCode: BuiltinManagementSsoTokenRequest;
  readonly validateTokens: (
    accessToken: string,
    idToken: string,
    nonce: string,
    startedAt: number,
  ) => Promise<VerifiedBuiltinManagementSsoTokens | undefined>;
}

const allowedKeys = new Set([
  'issuer',
  'authorizationEndpoint',
  'tokenEndpoint',
  'clientId',
  'clientSecret',
  'audience',
  'jwks',
  'displayLabel',
  'exchangeCode',
  'tls',
]);

function fail(): never {
  throw new Error('Invalid management SSO configuration');
}

function validHttpsUrl(value: unknown): URL {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 2048 ||
    /[\s\p{Cc}]/u.test(value)
  )
    fail();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail();
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    value.includes('?') ||
    value.includes('#')
  )
    fail();
  return url;
}

function validDisplayLabel(value: unknown): string {
  if (value === undefined) return DEFAULT_SSO_DISPLAY_LABEL;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 64 ||
    !/^[\x21-\x7E](?:[\x20-\x7E]{0,62}[\x21-\x7E])?$/u.test(value)
  )
    fail();
  return value;
}

function validClientSecretReader(value: unknown): () => string {
  if (typeof value === 'function') {
    const reader = value as () => unknown;
    return () => {
      const secret = reader();
      if (
        typeof secret !== 'string' ||
        secret.length === 0 ||
        secret.length > 4096 ||
        /[\r\n\0]/u.test(secret)
      )
        throw new Error('Management SSO client secret unavailable');
      return secret;
    };
  }
  if (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4096 &&
    !/[\r\n\0]/u.test(value)
  ) {
    const captured = value;
    return () => captured;
  }
  fail();
}

export function validateBuiltinManagementSsoOrigin(
  value: unknown,
  managementOrigin: string,
): string {
  const url = validHttpsUrl(value);
  if (url.origin !== value || url.origin === managementOrigin) fail();
  return url.origin;
}

/**
 * Validate explicit operator OIDC/SSO configuration strictly before opening DB or listening.
 * Never discovers endpoints or keys at runtime and never silently disables SSO on malformed input.
 */
export function validateBuiltinManagementSsoConfiguration(
  input: unknown,
  managementOrigin: string,
  now: () => number = Date.now,
): ValidatedBuiltinManagementSso {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail();
  const record = input as Record<string, unknown>;
  if (Reflect.ownKeys(record).some((key) => typeof key !== 'string' || !allowedKeys.has(key)))
    fail();

  const issuerUrl = validHttpsUrl(record.issuer);
  const issuer = record.issuer as string;
  const issuerOrigin = validateBuiltinManagementSsoOrigin(issuerUrl.origin, managementOrigin);

  const authUrl = validHttpsUrl(record.authorizationEndpoint);
  const tokenUrl = validHttpsUrl(record.tokenEndpoint);
  const authorizationEndpoint = record.authorizationEndpoint as string;
  const tokenEndpoint = record.tokenEndpoint as string;
  if (
    authUrl.origin !== issuerOrigin ||
    tokenUrl.origin !== issuerOrigin ||
    authorizationEndpoint === tokenEndpoint
  )
    fail();

  if (typeof record.clientId !== 'string' || typeof record.audience !== 'string') fail();
  const clientId = record.clientId;
  const audience = record.audience;
  const readClientSecret = validClientSecretReader(record.clientSecret);
  const displayLabel = validDisplayLabel(record.displayLabel);

  if (record.exchangeCode !== undefined && typeof record.exchangeCode !== 'function') fail();
  let validateTokens: ValidatedBuiltinManagementSso['validateTokens'];
  try {
    validateTokens = createBuiltinManagementSsoTokenValidator({
      issuer,
      audience,
      clientId,
      jwks: record.jwks,
      now,
    });
  } catch {
    fail();
  }

  let exchangeCode: BuiltinManagementSsoTokenRequest;
  if (record.exchangeCode !== undefined) {
    if (record.tls !== undefined) {
      // Still validate tls option even if a custom exchangeCode port was supplied.
      createBuiltinManagementSsoTokenTransport({
        tokenEndpoint,
        tls: record.tls as BuiltinManagementSsoTransportTlsOptions,
      });
    }
    exchangeCode = record.exchangeCode as BuiltinManagementSsoTokenRequest;
  } else {
    exchangeCode = createBuiltinManagementSsoTokenTransport({
      tokenEndpoint,
      ...(record.tls !== undefined
        ? { tls: record.tls as BuiltinManagementSsoTransportTlsOptions }
        : {}),
    });
  }

  return Object.freeze({
    issuer,
    issuerOrigin,
    authorizationEndpoint,
    tokenEndpoint,
    callbackUri: `${managementOrigin}/management/auth/sso/callback`,
    clientId,
    readClientSecret,
    audience,
    displayLabel,
    exchangeCode,
    validateTokens,
  });
}
