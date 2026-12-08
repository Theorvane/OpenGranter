import { createHash } from 'node:crypto';
import { z } from 'zod';
export const SOURCE_MEDIA_ROWS_SHA256 =
  '7b0179355f85f92476b23e4bab2025c32fead2162144ed14bf4f6496c80a65ec';
const enabled = z.union([z.literal(0), z.literal(1)]);
const sourceId = z.string().regex(/^[1-9][0-9]*$/u);
const rowSchema = z.strictObject({
  sourceId,
  rowRef: z.string().regex(/^media-row-[1-9][0-9]*$/u),
  modality: z.enum(['audio', 'image', 'transcription', 'search', 'decision']),
  platform: z.string().min(1),
  model_id: z.string().min(1),
  enabled,
  enabledEncoding: z.string(),
  priority: z.number().int(),
  keyRef: z.null(),
  endpointScope: z.strictObject({ state: z.literal('empty'), value: z.literal('') }),
  metadataSourceState: z.enum(['null', 'empty', 'json', 'invalid-json']),
  publicMetadata: z.record(z.string(), z.unknown()),
  withheldMetadataDescriptors: z.array(z.string()),
  sourceModules: z.array(z.string()),
  destinationRouteReady: z.literal(false),
});
const accountingSchema = z.strictObject({
  modelCount: z.literal(8),
  credentialCount: z.literal(9),
  platforms: z
    .array(
      z.strictObject({
        platform: z.string(),
        models: z.array(z.strictObject({ rowRef: z.string(), enabled })),
        credentials: z.array(z.strictObject({ rowRef: z.string(), enabled })),
        linkSemantics: z.string(),
      }),
    )
    .length(10),
});
const schema = z.strictObject({
  format: z.literal('deployment347-media-source-evidence-v1'),
  sourceRevision: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  rows: z.array(rowSchema).length(57),
  searchAccounting: accountingSchema,
});
export type SourceMediaRowV1 = z.infer<typeof rowSchema> & { readonly matrixRowRef: string };
const brand: unique symbol = Symbol('source-media-evidence');
export interface SourceMediaEvidenceV1 {
  readonly [brand]: true;
  readonly rows: readonly SourceMediaRowV1[];
  readonly searchAccounting: z.infer<typeof accountingSchema>;
}
export class InvalidSourceMediaEvidence extends Error {
  constructor() {
    super('Invalid source media evidence');
    this.name = 'InvalidSourceMediaEvidence';
  }
}
function fail(): never {
  throw new InvalidSourceMediaEvidence();
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}
const evidenceRows = new WeakMap<object, ReadonlyMap<string, SourceMediaRowV1>>();
/** Pure public-source integrity, not an importer, operational registry, credential binding or approval. */
export function captureSourceMediaEvidence(input: Uint8Array): SourceMediaEvidenceV1 {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (createHash('sha256').update(bytes).digest('hex') !== SOURCE_MEDIA_ROWS_SHA256)
      return fail();
    const parsed = schema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
    const rows = parsed.rows.map((row) => ({
      ...row,
      matrixRowRef: `media_models-${row.sourceId}`,
    }));
    if (
      new Set(rows.map((row) => row.sourceId)).size !== 57 ||
      rows.some((row) => row.rowRef !== `media-row-${row.sourceId}`)
    )
      return fail();
    const evidence: SourceMediaEvidenceV1 = freeze({
      [brand]: true as const,
      rows,
      searchAccounting: parsed.searchAccounting,
    });
    evidenceRows.set(evidence, new Map(rows.map((row) => [row.sourceId, row])));
    return evidence;
  } catch {
    return fail();
  }
}
/** Data lookup only: this never resolves a secret or grants permission. */
export function readSourceMediaEvidenceRow(evidence: unknown, id: string): SourceMediaRowV1 {
  const row =
    typeof evidence === 'object' && evidence !== null
      ? evidenceRows.get(evidence)?.get(id)
      : undefined;
  if (!row) return fail();
  return row;
}
