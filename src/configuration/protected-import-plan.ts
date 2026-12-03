import { z } from 'zod';
import { ProtectedImportUnavailable } from './protected-import-errors.ts';
import type { CapturedProtectedHandoff } from './protected-import-manifest.ts';

export interface ProtectedSourceRowReference {
  readonly sourceKind: string;
  readonly sourceId: string;
  readonly sourceRowDigest: string;
}
const referenceSchema = z.object({
  sourceKind: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[^\p{Cc}]+$/u),
  sourceId: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[^\p{Cc}]+$/u),
  sourceRowDigest: z.string().regex(/^[a-f0-9]{64}$/u),
});

/** Actual captured HANDOFF evidence only; emits no registry, route or endpoint authority. */
export function planProtectedImport(
  handoff: CapturedProtectedHandoff,
  currentRows: readonly ProtectedSourceRowReference[],
) {
  try {
    const current = new Map<string, string>();
    const key = (row: { sourceKind: string; sourceId: string }) =>
      JSON.stringify([row.sourceKind, row.sourceId]);
    for (const value of currentRows) {
      const row = referenceSchema.parse(value);
      if (current.has(key(row))) throw new ProtectedImportUnavailable();
      current.set(key(row), row.sourceRowDigest);
    }
    let added = 0;
    let unchanged = 0;
    const reconciliationRequired: {
      readonly sourceKind: string;
      readonly sourceId: string;
      readonly previousDigest: string;
    }[] = [];
    for (const row of handoff.rows) {
      if (row.effectiveEnabled !== false) throw new ProtectedImportUnavailable();
      const prior = current.get(key(row));
      if (prior === undefined) added++;
      else if (prior === row.sourceRowDigest) unchanged++;
      else
        reconciliationRequired.push(
          Object.freeze({
            sourceKind: row.sourceKind,
            sourceId: row.sourceId,
            previousDigest: prior,
          }),
        );
    }
    Object.freeze(reconciliationRequired);
    return Object.freeze({
      manifestDigest: handoff.manifestDigest,
      rowCount: handoff.rows.length,
      added,
      unchanged,
      reconciliationRequired,
    });
  } catch {
    throw new ProtectedImportUnavailable();
  }
}
export type ProtectedImportPlan = ReturnType<typeof planProtectedImport>;
