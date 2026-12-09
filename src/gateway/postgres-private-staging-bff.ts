import type { GatewayAuditSqlClient } from '../audit/postgres-gateway-audit.ts';
import { createPostgresRfc9068SsoCurrentPrincipalHandler } from './postgres-sso-current-principal-http.ts';
import { createPostgresSsoModelCatalogHandler } from './postgres-sso-model-catalog-http.ts';
import { createPrivateStagingBff, type PrivateStagingBffPorts } from './private-staging-bff.ts';
import { createPrivateStagingBrowserServer } from './private-staging-browser-http.ts';
/** No callback authentication, policy or audit override is accepted here.
 * Caller owns committed SQL, migrations and private TLS; no listener is started.
 */
export function createPostgresPrivateStagingBff(
  ports: Omit<PrivateStagingBffPorts, 'authenticate' | 'management'> & {
    readonly client: GatewayAuditSqlClient;
    readonly newRequestId: () => string;
  },
) {
  const { client, issuer, audience, jwks, now, newRequestId, origin } = ports;
  const config = { client, issuer, audience, jwks, now, newRequestId };
  const principal = createPostgresRfc9068SsoCurrentPrincipalHandler(config);
  const catalog = createPostgresSsoModelCatalogHandler(config);
  return createPrivateStagingBff({
    ...ports,
    authenticate: async (token) => {
      const response = await principal(
        new Request(`${origin}/management/v1/me`, {
          headers: { authorization: `Bearer ${token}` },
        }),
      );
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error('Private staging unavailable');
      }
      const value: unknown = await response.json();
      if (
        typeof value !== 'object' ||
        value === null ||
        !('principalId' in value) ||
        typeof value.principalId !== 'string'
      )
        throw new Error('Private staging unavailable');
      return value.principalId;
    },
    management: (request) =>
      new URL(request.url).pathname === '/management/v1/me' ? principal(request) : catalog(request),
  });
}

/** Complete opt-in unbound composition with the mandatory socket commit guard.
 * Caller owns listen/TLS/database lifecycle and must dispose BFF state on shutdown.
 */
export function createPostgresPrivateStagingBrowserServer(
  ports: Parameters<typeof createPostgresPrivateStagingBff>[0] & { readonly javascript: string },
) {
  const bff = createPostgresPrivateStagingBff(ports);
  try {
    const server = createPrivateStagingBrowserServer({
      origin: ports.origin,
      issuerOrigin: new URL(ports.issuer).origin,
      javascript: ports.javascript,
      application: bff.handle,
      beforeCommit: bff.canCommit,
    });
    return Object.freeze({ server, dispose: bff.dispose });
  } catch {
    bff.dispose();
    throw new Error('Invalid private staging configuration');
  }
}
