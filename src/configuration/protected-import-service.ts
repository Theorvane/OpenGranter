import { z } from 'zod';
import { evaluate, type Statement } from '../policy/evaluate.ts';
import { validConfigurationId } from './owned-configuration.ts';
import { ProtectedImportUnavailable } from './protected-import-errors.ts';
import type { CapturedProtectedHandoff } from './protected-import-manifest.ts';
import { type ProtectedImportPlan, planProtectedImport } from './protected-import-plan.ts';

export interface StoredProtectedImport {
  readonly namespace: string;
  readonly handoff: CapturedProtectedHandoff;
  readonly state: 'applied' | 'rolled-back';
}
export interface ProtectedImportAudit {
  readonly requestId: string;
  readonly principalId: string | null;
  readonly policyVersions: readonly { readonly id: string; readonly version: string }[];
  readonly namespace: string;
  readonly operation: 'dry-run' | 'apply' | 'rollback';
  readonly outcome: 'denied' | 'planned' | 'applied' | 'existing' | 'rolled-back' | 'conflict';
  readonly manifestDigest: string | null;
  readonly rowCount: number | null;
  readonly atMs: number;
}
export interface ProtectedImportTransaction {
  readonly get: (
    namespace: string,
    snapshotId: string,
    generation: number,
  ) => Promise<
    | {
        readonly handoff: { readonly manifestDigest: string };
        readonly state: StoredProtectedImport['state'];
      }
    | undefined
  >;
  readonly latestGeneration: (namespace: string, snapshotId: string) => Promise<number>;
  readonly currentRows: (namespace: string) => Promise<
    readonly {
      readonly sourceKind: string;
      readonly sourceId: string;
      readonly sourceRowDigest: string;
    }[]
  >;
  readonly put: (batch: StoredProtectedImport) => Promise<void>;
  readonly markRolledBack: (
    namespace: string,
    snapshotId: string,
    generation: number,
  ) => Promise<void>;
  readonly audit: (event: ProtectedImportAudit) => Promise<void>;
}
export interface ProtectedImportStore {
  /** Must serialize this namespace and commit metadata plus audit atomically. */
  readonly transaction: <T>(callback: (tx: ProtectedImportTransaction) => Promise<T>) => Promise<T>;
}
export interface ProtectedImportServicePorts {
  readonly namespace: string;
  readonly store: ProtectedImportStore;
  readonly now: () => number;
  /** Trusted existing authenticator/snapshot composition, never an input-body actor. */
  readonly resolvePrincipal: () => Promise<
    | {
        readonly id: string;
        readonly active: boolean;
        readonly statements: readonly Statement[];
        readonly policyVersions?: readonly { readonly id: string; readonly version: string }[];
      }
    | undefined
  >;
  /** Server-configured immutable HANDOFF pins; raw protected values are not returned. */
  readonly loadHandoff: (signal: AbortSignal) => Promise<CapturedProtectedHandoff>;
  /** Reference-only check of existing provisioned secrets. This port installs/deletes nothing. */
  readonly verifyCredentialReference: (reference: string, signal: AbortSignal) => Promise<boolean>;
}
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const inputSchema = z.strictObject({
  requestId: z.string().refine(validConfigurationId),
  operation: z.enum(['dry-run', 'apply', 'rollback']),
  confirmation: z
    .strictObject({
      snapshotId: z.string(),
      generation: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      manifestDigest: hash,
    })
    .optional(),
  reconciliation: z
    .array(z.strictObject({ sourceKind: z.string(), sourceId: z.string(), previousDigest: hash }))
    .max(65536)
    .optional(),
});
type Outcome = ProtectedImportAudit['outcome'];
export interface ProtectedImportResult {
  readonly status: number;
  readonly outcome: Outcome | 'unavailable' | 'invalid';
  readonly manifestDigest?: string;
  readonly rowCount?: number;
  /** Dry-run-only evidence that must be repeated exactly when applying a changed generation. */
  readonly reconciliationRequired?: ProtectedImportPlan['reconciliationRequired'];
}

/** Inactive metadata provisioning only. It cannot publish routes or mint admission authority. */
export function createProtectedImportService(ports: ProtectedImportServicePorts) {
  const { namespace, store, resolvePrincipal, loadHandoff, verifyCredentialReference, now } = ports;
  if (!validConfigurationId(namespace)) throw new ProtectedImportUnavailable();
  const allowed = (principal: Awaited<ReturnType<typeof resolvePrincipal>>) =>
    !!principal &&
    principal.active === true &&
    ['routing:WriteConfiguration', 'routing:ImportConfiguration'].every(
      (action) =>
        evaluate({
          principalActive: principal.active,
          statements: principal.statements,
          action,
          resource: 'routing-configuration:organization',
        }).effect === 'Allow',
    );
  return {
    async execute(value: unknown, signal: AbortSignal): Promise<ProtectedImportResult> {
      const parsed = inputSchema.safeParse(value);
      if (!parsed.success) return { status: 400, outcome: 'invalid' };
      const input = parsed.data;
      try {
        const timestamp = now();
        if (!Number.isSafeInteger(timestamp) || timestamp < 0 || signal.aborted)
          throw new ProtectedImportUnavailable();
        const principal = await resolvePrincipal();
        if (!allowed(principal)) {
          await store.transaction(async (tx) =>
            tx.audit({
              requestId: input.requestId,
              principalId: principal?.id ?? null,
              policyVersions: principal?.policyVersions ?? [],
              namespace,
              operation: input.operation,
              outcome: 'denied',
              manifestDigest: null,
              rowCount: null,
              atMs: timestamp,
            }),
          );
          return { status: 403, outcome: 'denied' };
        }
        const handoff = await loadHandoff(signal);
        for (const reference of new Set(
          handoff.rows.map((row) => row.credentialRef).filter((ref): ref is string => ref !== null),
        ))
          if (signal.aborted || !(await verifyCredentialReference(reference, signal)))
            throw new ProtectedImportUnavailable();
        const fresh = await resolvePrincipal();
        if (!allowed(fresh) || fresh?.id !== principal?.id || signal.aborted)
          throw new ProtectedImportUnavailable();
        return await store.transaction(async (tx) => {
          const finish = async (
            outcome: Outcome,
            status: number,
            reconciliationRequired?: ProtectedImportPlan['reconciliationRequired'],
          ): Promise<ProtectedImportResult> => {
            await tx.audit({
              requestId: input.requestId,
              principalId: fresh?.id ?? null,
              policyVersions: fresh?.policyVersions ?? [],
              namespace,
              operation: input.operation,
              outcome,
              manifestDigest: handoff.manifestDigest,
              rowCount: handoff.rows.length,
              atMs: timestamp,
            });
            if (signal.aborted) throw new ProtectedImportUnavailable();
            return {
              status,
              outcome,
              manifestDigest: handoff.manifestDigest,
              rowCount: handoff.rows.length,
              ...(reconciliationRequired === undefined ? {} : { reconciliationRequired }),
            };
          };
          const { snapshotId, exportGeneration } = handoff.manifest;
          const existing = await tx.get(namespace, snapshotId, exportGeneration);
          if (existing && existing.handoff.manifestDigest !== handoff.manifestDigest)
            return finish('conflict', 409);
          if (
            input.operation !== 'dry-run' &&
            (input.confirmation?.snapshotId !== snapshotId ||
              input.confirmation.generation !== exportGeneration ||
              input.confirmation.manifestDigest !== handoff.manifestDigest)
          )
            return finish('conflict', 409);
          if (input.operation === 'rollback') {
            if (!existing) return finish('conflict', 409);
            if (existing.state === 'rolled-back') return finish('existing', 200);
            if (signal.aborted) throw new ProtectedImportUnavailable();
            await tx.markRolledBack(namespace, snapshotId, exportGeneration);
            return finish('rolled-back', 200);
          }
          if (existing)
            return finish(
              existing.state === 'applied' ? 'existing' : 'conflict',
              existing.state === 'applied' ? 200 : 409,
            );
          if ((await tx.latestGeneration(namespace, snapshotId)) !== exportGeneration - 1)
            return finish('conflict', 409);
          const plan = planProtectedImport(handoff, await tx.currentRows(namespace));
          if (input.operation === 'dry-run')
            return finish('planned', 200, plan.reconciliationRequired);
          const key = (row: { sourceKind: string; sourceId: string }) =>
            JSON.stringify([row.sourceKind, row.sourceId]);
          const changes = new Map(
            plan.reconciliationRequired.map((row) => [key(row), row.previousDigest]),
          );
          const reconciled = new Map(
            (input.reconciliation ?? []).map((row) => [key(row), row.previousDigest]),
          );
          if (
            reconciled.size !== (input.reconciliation?.length ?? 0) ||
            changes.size !== reconciled.size ||
            [...changes].some(([identity, prior]) => prior !== reconciled.get(identity))
          )
            return finish('conflict', 409);
          if (signal.aborted) throw new ProtectedImportUnavailable();
          await tx.put({ namespace, handoff, state: 'applied' });
          return finish('applied', 200);
        });
      } catch {
        // No filesystem/driver/authenticator/source exception cause or value escapes.
        return { status: 503, outcome: 'unavailable' };
      }
    },
  };
}
