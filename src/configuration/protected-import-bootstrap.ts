import { createPostgresIdentitySnapshotStore } from '../identity/postgres-snapshots.ts';
import {
  createPostgresSsoHumanAuthenticator,
  SsoManagementUnauthenticated,
} from '../identity/postgres-sso-human-authentication.ts';
import type { VerifiedSsoIdentity } from '../identity/rfc9068-sso-access-tokens.ts';
import { resolvePolicyAttachments } from '../policy/evaluate-attachments.ts';
import type { MigrationConnection } from '../storage/postgres-migrations.ts';
import { createPostgresProtectedImportStore } from './postgres-protected-import-store.ts';
import {
  loadProtectedImportHandoff,
  type ProtectedHandoffFileConfiguration,
} from './protected-import-file.ts';
import {
  createProtectedImportService,
  type ProtectedImportResult,
} from './protected-import-service.ts';

/** Dedicated inactive assembly. Nothing is mounted/listened/provisioned by construction. */
export function createPostgresProtectedImportBootstrap(ports: {
  readonly namespace: string;
  readonly connection: MigrationConnection;
  readonly configuration: ProtectedHandoffFileConfiguration;
  readonly verifyAccessToken: (token: string) => Promise<VerifiedSsoIdentity | undefined>;
  readonly verifyCredentialReference: (reference: string, signal: AbortSignal) => Promise<boolean>;
  readonly now: () => number;
}) {
  const { namespace, connection, verifyAccessToken, verifyCredentialReference, now } = ports;
  const configuration = Object.freeze({ ...ports.configuration });
  const store = createPostgresProtectedImportStore({ connection, namespace });
  return {
    async execute(value: unknown, signal: AbortSignal): Promise<ProtectedImportResult> {
      try {
        const captured: unknown = structuredClone(value);
        if (!captured || typeof captured !== 'object' || Array.isArray(captured))
          return { status: 400, outcome: 'invalid' };
        const { accessToken, ...input } = captured as Record<string, unknown>;
        const service = createProtectedImportService({
          namespace,
          store,
          now,
          verifyCredentialReference,
          loadHandoff: (cancellation) => loadProtectedImportHandoff(configuration, cancellation),
          resolvePrincipal: async () => {
            if (typeof accessToken !== 'string') return undefined;
            return connection.transaction(async (tx) => {
              const authenticate = createPostgresSsoHumanAuthenticator({
                client: tx,
                verifyAccessToken,
              });
              let principalId: string;
              try {
                principalId = await authenticate(accessToken);
              } catch (error) {
                if (error instanceof SsoManagementUnauthenticated) return undefined;
                throw error;
              }
              const snapshot =
                await createPostgresIdentitySnapshotStore(tx).loadSnapshot(principalId);
              const resolved = snapshot ? resolvePolicyAttachments(snapshot) : undefined;
              if (!snapshot || !resolved || snapshot.principal.kind !== 'human') return undefined;
              return {
                id: principalId,
                active: snapshot.principal.active,
                statements: resolved.statements,
                policyVersions: resolved.policyVersions,
              };
            });
          },
        });
        return await service.execute(input, signal);
      } catch {
        return { status: 503, outcome: 'unavailable' };
      }
    },
  };
}
