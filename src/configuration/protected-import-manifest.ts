import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { ProtectedImportUnavailable } from './protected-import-errors.ts';

const kinds = [
  'api_keys',
  'models',
  'embedding_models',
  'media_models',
  'fallback_config',
  'profiles',
  'profile_models',
  'settings',
  'quirks',
  'quirk_targets',
  'model_overrides',
  'catalog_model_tombstones',
  'custom_model_tombstones',
  'key_monthly_usage',
] as const;
const kind = z.enum(kinds);
const text = z.string().max(1048576);
const id = text
  .min(1)
  .max(1024)
  .regex(/^[^\p{Cc}]+$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const scalar = z.union([text, z.number().finite(), z.boolean(), z.null()]);
const metadataFields: Record<(typeof kinds)[number], readonly string[]> = {
  api_keys: [
    'customIdentity',
    'historicalStatus',
    'id',
    'liveValidity',
    'platform',
    'routeReady',
    'sourceDisabledPreserved',
  ],
  models: [
    'context_window',
    'display_name',
    'enabled',
    'endpoint_scope',
    'id',
    'intelligence_rank',
    'key_id',
    'model_id',
    'monthly_token_budget',
    'paid_input_per_m',
    'paid_output_per_m',
    'platform',
    'rpd_limit',
    'rpm_limit',
    'size_label',
    'source',
    'speed_rank',
    'supports_tools',
    'supports_vision',
    'tpd_limit',
    'tpm_limit',
  ],
  embedding_models: [
    'dimensions',
    'display_name',
    'enabled',
    'family',
    'id',
    'key_id',
    'max_input_tokens',
    'model_id',
    'platform',
    'priority',
    'quota_label',
  ],
  media_models: [
    'display_name',
    'enabled',
    'endpoint_scope',
    'id',
    'key_id',
    'meta_json',
    'modality',
    'model_id',
    'platform',
    'priority',
    'quota_label',
  ],
  fallback_config: ['enabled', 'id', 'model_db_id', 'priority'],
  profiles: ['auto_sort', 'id', 'routing_strategy', 'sort_order'],
  profile_models: ['enabled', 'id', 'model_db_id', 'priority', 'profile_id'],
  settings: ['key'],
  quirks: ['id', 'severity', 'slug'],
  quirk_targets: ['id', 'model_glob', 'platform', 'quirk_id'],
  key_monthly_usage: ['key_id', 'month', 'requests', 'tokens'],
  model_overrides: [],
  catalog_model_tombstones: [],
  custom_model_tombstones: [],
};
const rowSchema = z.strictObject({
  sourceKind: kind,
  sourceId: id,
  sourceRowDigest: digest,
  sourceRevision: id,
  sourceEnabled: z.boolean().nullable(),
  effectiveEnabled: z.literal(false),
  disposition: id,
  reason: id,
  metadata: z.record(z.string(), scalar),
  sourceValueRef: id.nullable(),
  sourceValueHash: digest.nullable(),
  credentialRef: id.nullable(),
});
const manifestSchema = z.strictObject({
  formatVersion: z.literal(1),
  snapshotId: id,
  sourceRuntimeRevision: id,
  sourceSnapshotDigest: digest,
  digestAlgorithm: z.literal('sha256'),
  exportGeneration: integer.min(1),
  perKindCounts: z.record(kind, integer.max(65536)),
  rowCount: integer.max(65536),
  sourceValuesDigest: digest,
  rowsFileDigest: digest,
  sourceManifestFileDigest: digest,
  effectiveEnabled: z.literal(false),
  consumerContract: text.min(1),
});
const envelopeSchema = z.strictObject({
  formatVersion: z.literal(1),
  snapshotId: id,
  exportGeneration: integer.min(1),
  rows: z.array(rowSchema).max(65536),
});
export const protectedByteDigest = (value: Uint8Array): string =>
  createHash('sha256').update(value).digest('hex');
const hashObject = (value: unknown) => protectedByteDigest(Buffer.from(canonical(value)));
function parseBytes(bytes: Uint8Array, maximum: number): unknown {
  if (bytes.byteLength === 0 || bytes.byteLength > maximum) throw new ProtectedImportUnavailable();
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

/** Immutable protected bytes must be selected by operator configuration, never caller input. */
export interface ProtectedHandoffInput {
  readonly manifestBytes: Uint8Array;
  readonly rowsBytes: Uint8Array;
  readonly valuesBytes: Uint8Array;
  readonly expectedManifestDigest: string;
  readonly expectedSnapshotId: string;
  readonly expectedGeneration: number;
}

/** Reference-only verification. No raw protected value leaves this function. */
export function captureProtectedHandoff(input: ProtectedHandoffInput) {
  try {
    if (
      !digest.safeParse(input.expectedManifestDigest).success ||
      protectedByteDigest(input.manifestBytes) !== input.expectedManifestDigest
    )
      throw new ProtectedImportUnavailable();
    const manifest = manifestSchema.parse(parseBytes(input.manifestBytes, 65536));
    if (
      manifest.snapshotId !== input.expectedSnapshotId ||
      manifest.exportGeneration !== input.expectedGeneration ||
      protectedByteDigest(input.rowsBytes) !== manifest.rowsFileDigest ||
      protectedByteDigest(input.valuesBytes) !== manifest.sourceValuesDigest
    )
      throw new ProtectedImportUnavailable();
    const envelope = envelopeSchema.parse(parseBytes(input.rowsBytes, 16777216));
    if (
      envelope.snapshotId !== manifest.snapshotId ||
      envelope.exportGeneration !== manifest.exportGeneration ||
      envelope.rows.length !== manifest.rowCount
    )
      throw new ProtectedImportUnavailable();
    const values = z
      .record(z.string(), z.record(z.string(), z.unknown()))
      .parse(parseBytes(input.valuesBytes, 16777216));
    // The established values export is exact canonical UTF8 with no newline.
    if (!Buffer.from(canonical(values)).equals(Buffer.from(input.valuesBytes)))
      throw new ProtectedImportUnavailable();
    const rows = envelope.rows;
    const keys = new Set<string>();
    const identities = new Set<string>();
    const counts = new Map<string, number>();
    const valueKeys = new Set<string>();
    for (const row of rows) {
      const key = JSON.stringify([row.sourceKind, row.sourceId]);
      if (keys.has(key) || row.sourceRevision !== manifest.sourceRuntimeRevision)
        throw new ProtectedImportUnavailable();
      keys.add(key);
      counts.set(row.sourceKind, (counts.get(row.sourceKind) ?? 0) + 1);
      const allowed = metadataFields[row.sourceKind];
      if (
        allowed.length === 0 ||
        Object.keys(row.metadata).length !== allowed.length ||
        allowed.some((field) => !Object.hasOwn(row.metadata, field))
      )
        throw new ProtectedImportUnavailable();
      if (row.metadata.id !== undefined) {
        if (!integer.safeParse(row.metadata.id).success || row.sourceId !== String(row.metadata.id))
          throw new ProtectedImportUnavailable();
        const identity = JSON.stringify([row.sourceKind, row.metadata.id]);
        if (identities.has(identity)) throw new ProtectedImportUnavailable();
        identities.add(identity);
      }
      if (
        row.metadata.enabled !== undefined &&
        ((row.metadata.enabled !== 0 && row.metadata.enabled !== 1) ||
          row.sourceEnabled !== (row.metadata.enabled === 1))
      )
        throw new ProtectedImportUnavailable();
      if (
        row.sourceKind === 'api_keys' &&
        (row.metadata.routeReady !== false || row.credentialRef === null)
      )
        throw new ProtectedImportUnavailable();
      if (row.sourceKind !== 'api_keys' && row.credentialRef !== null)
        throw new ProtectedImportUnavailable();
      const { sourceRowDigest, credentialRef, ...original } = row;
      // Original canonical evidence precedes HANDOFF renaming. Do not hash the renamed row.
      if (hashObject({ ...original, secretRef: credentialRef }) !== sourceRowDigest)
        throw new ProtectedImportUnavailable();
      let expectedKey: string | undefined;
      if (row.sourceKind === 'api_keys') expectedKey = `credential-${row.sourceId}`;
      else if (['settings', 'profiles', 'quirks'].includes(row.sourceKind))
        expectedKey = `${row.sourceKind}-${protectedByteDigest(Buffer.from(row.sourceId)).slice(0, 20)}`;
      if (expectedKey === undefined) {
        if (row.sourceValueRef !== null || row.sourceValueHash !== null)
          throw new ProtectedImportUnavailable();
      } else {
        if (
          row.sourceValueRef !== `source-value:${expectedKey}` ||
          row.sourceValueHash === null ||
          valueKeys.has(expectedKey) ||
          !Object.hasOwn(values, expectedKey) ||
          hashObject(values[expectedKey]) !== row.sourceValueHash
        )
          throw new ProtectedImportUnavailable();
        valueKeys.add(expectedKey);
      }
    }
    if (
      Object.keys(values).length !== valueKeys.size ||
      kinds.some((name) => (counts.get(name) ?? 0) !== manifest.perKindCounts[name])
    )
      throw new ProtectedImportUnavailable();
    const hasId = (name: string, value: unknown, nullable = false) =>
      (nullable && value === null) ||
      (integer.safeParse(value).success && identities.has(JSON.stringify([name, value])));
    for (const row of rows) {
      if (
        ['models', 'embedding_models', 'media_models', 'key_monthly_usage'].includes(
          row.sourceKind,
        ) &&
        !hasId('api_keys', row.metadata.key_id, row.sourceKind !== 'key_monthly_usage')
      )
        throw new ProtectedImportUnavailable();
      if (
        ['fallback_config', 'profile_models'].includes(row.sourceKind) &&
        !hasId('models', row.metadata.model_db_id)
      )
        throw new ProtectedImportUnavailable();
      if (row.sourceKind === 'profile_models' && !hasId('profiles', row.metadata.profile_id))
        throw new ProtectedImportUnavailable();
      if (row.sourceKind === 'quirk_targets' && !hasId('quirks', row.metadata.quirk_id))
        throw new ProtectedImportUnavailable();
      Object.freeze(row.metadata);
      Object.freeze(row);
    }
    Object.freeze(rows);
    Object.freeze(manifest.perKindCounts);
    Object.freeze(manifest);
    return Object.freeze({ manifest, manifestDigest: input.expectedManifestDigest, rows });
  } catch {
    throw new ProtectedImportUnavailable();
  }
}
export type CapturedProtectedHandoff = ReturnType<typeof captureProtectedHandoff>;
