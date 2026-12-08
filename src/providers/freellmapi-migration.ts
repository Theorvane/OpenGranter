import { z } from 'zod';

// This is a metadata boundary, never a route registration or a secret sanitizer.
const text = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[^\p{Cc}]+$/u);
const id = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u);
const credentialRef = z.string().regex(/^credential-row-[1-9][0-9]*$/u);
const modelRef = z.string().regex(/^(models|embedding_models|media_models)-[1-9][0-9]*$/u);
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const priority = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const modality = z.enum([
  'chat',
  'embedding',
  'image',
  'audio',
  'search',
  'decision',
  'transcription',
]);
const endpoint = z.strictObject({
  origin: text.refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.origin === value && !url.username && !url.password;
    } catch {
      return false;
    }
  }),
  path: text.refine(
    (value) =>
      /^\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/u.test(value) &&
      !/%(?:0[0-9a-f]|1[0-9a-f]|7f|3f|23|5c)/iu.test(value),
  ),
  evidence: z.literal('static-source-literal; not verified effective request URL'),
});
const sourceRow = z.strictObject({
  rowRef: credentialRef,
  platform: id,
  sourceEnabled: z.boolean(),
  destinationEnabled: z.literal(false),
  sourceScope: z.strictObject({ form: z.literal('unrestricted-or-unspecified-source') }),
  sourceEndpointPresent: z.boolean(),
  endpointSemantics: text,
  sourceModule: text.nullable(),
  sourceClass: id.nullable(),
  staticEndpointEvidence: z.array(endpoint).max(128),
  headerNames: z
    .array(
      z
        .string()
        .min(1)
        .max(256)
        .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u),
    )
    .max(128),
  linkedModelRefs: z.array(modelRef).max(16384),
  modalities: z.array(modality).max(7),
  sourceCodeEvidence: z.strictObject({
    mentionsStream: z.boolean(),
    mentionsTools: z.boolean(),
    evidenceLimit: z.literal('textual implementation indicators, not a support/acceptance claim'),
  }),
  customConstraints: z.array(text).max(128),
  destinationAvailability: z.enum([
    'unavailable-current-fixed-origin-adapter',
    'potential-fixed-origin-match; blocked scope/health/approval',
    'source-disabled',
  ]),
});
const modelRow = z.strictObject({
  rowRef: modelRef,
  platform: id,
  sourceModelId: text.nullable(),
  sourceAliasStatus: z.literal(
    'model_id preserved; display label omitted; client alias resolution requires router review',
  ),
  sourceEnabled: z.boolean(),
  keyRow: credentialRef.nullable(),
  // Empty, database null, withheld nonempty and absent column are distinct source facts.
  endpointScope: z.union([z.literal(''), z.null()]),
  endpointScopeSource: z.enum([
    'database-empty-string',
    'database-null',
    'database-nonempty-string',
    'column-absent',
  ]),
  modality,
  declaredTools: z.boolean().nullable(),
  declaredVision: z.boolean().nullable(),
  priority: priority.nullable(),
  fallback: z.array(z.strictObject({ priority, enabled: z.boolean() })).max(16384),
  profileOrder: z
    .array(z.strictObject({ profileRef: id, priority, enabled: z.boolean() }))
    .max(16384),
});
const matrixSchema = z.strictObject({
  sourceBuild: z.string().regex(/^[a-f0-9]{40}$/u),
  sourceVersion: text.nullable(),
  snapshot: z.string().regex(/^[0-9]{8}T[0-9]{6}Z$/u),
  credentialCount: count,
  platformCount: count,
  rows: z.array(sourceRow).max(16384),
  models: z.array(modelRow).max(65536),
  sourceEvidence: z.array(text).max(128),
  sharedTransforms: z.array(text).max(128),
  fallbackEvidence: z.strictObject({
    chatEntries: count,
    profileEntries: count,
    ordering: text,
    source: text,
  }),
  offlineFixtures: z.strictObject({
    archivedTestsPresent: z.literal(false),
    usableInputs: text,
    acceptance: text,
  }),
  unknowns: z.array(text).max(128),
});
const manifestSchema = z.strictObject({
  sourceBuild: matrixSchema.shape.sourceBuild,
  snapshot: matrixSchema.shape.snapshot,
  credentialRowRefs: z.array(credentialRef).max(16384),
  platformCount: count,
  sourceEnabledCount: count,
  customCount: count,
  chatCount: count,
  embeddingCount: count,
  mediaCount: count,
  fallbackCount: count,
  profileEntryCount: count,
});

export type FreeLlmApiMigrationMatrix = z.infer<typeof matrixSchema>;

export class InvalidFreeLlmApiMigration extends Error {
  constructor() {
    super('Invalid FreeLLMAPI migration inventory');
    this.name = 'InvalidFreeLlmApiMigration';
  }
}

/** Reconcile sanitized metadata only. No result grants destination or credential authority. */
export function reconcileFreeLlmApiMigration(input: unknown, expected: unknown) {
  const parsed = matrixSchema.safeParse(input);
  const manifest = manifestSchema.safeParse(expected);
  if (!parsed.success || !manifest.success) throw new InvalidFreeLlmApiMigration();
  const matrix = parsed.data;
  const target = manifest.data;
  const rowRefs = new Set(matrix.rows.map((row) => row.rowRef));
  const expectedRefs = new Set(target.credentialRowRefs);
  const modelRefs = new Map(matrix.models.map((model) => [model.rowRef, model]));
  const fallbackCount = matrix.models.reduce((sum, model) => sum + model.fallback.length, 0);
  const profileEntryCount = matrix.models.reduce(
    (sum, model) => sum + model.profileOrder.length,
    0,
  );
  if (
    matrix.sourceBuild !== target.sourceBuild ||
    matrix.snapshot !== target.snapshot ||
    expectedRefs.size !== target.credentialRowRefs.length ||
    rowRefs.size !== matrix.rows.length ||
    rowRefs.size !== expectedRefs.size ||
    matrix.rows.some((row) => !expectedRefs.has(row.rowRef)) ||
    matrix.credentialCount !== matrix.rows.length ||
    matrix.platformCount !== target.platformCount ||
    new Set(matrix.rows.map((row) => row.platform)).size !== target.platformCount ||
    matrix.rows.filter((row) => row.sourceEnabled).length !== target.sourceEnabledCount ||
    matrix.rows.filter((row) => row.platform === 'custom').length !== target.customCount ||
    modelRefs.size !== matrix.models.length ||
    matrix.models.filter((model) => model.rowRef.startsWith('models-')).length !==
      target.chatCount ||
    matrix.models.filter((model) => model.rowRef.startsWith('embedding_models-')).length !==
      target.embeddingCount ||
    matrix.models.filter((model) => model.rowRef.startsWith('media_models-')).length !==
      target.mediaCount ||
    fallbackCount !== target.fallbackCount ||
    matrix.fallbackEvidence.chatEntries !== fallbackCount ||
    profileEntryCount !== target.profileEntryCount ||
    matrix.fallbackEvidence.profileEntries !== profileEntryCount
  )
    throw new InvalidFreeLlmApiMigration();

  const linkedRefs = new Set<string>();
  for (const row of matrix.rows) {
    if (new Set(row.linkedModelRefs).size !== row.linkedModelRefs.length)
      throw new InvalidFreeLlmApiMigration();
    for (const ref of row.linkedModelRefs) {
      const model = modelRefs.get(ref);
      if (
        !model ||
        model.platform !== row.platform ||
        (model.keyRow !== null && model.keyRow !== row.rowRef) ||
        !row.modalities.includes(model.modality)
      )
        throw new InvalidFreeLlmApiMigration();
      linkedRefs.add(ref);
    }
  }
  for (const model of matrix.models) {
    if (
      (model.endpointScopeSource === 'database-empty-string') !== (model.endpointScope === '') ||
      model.rowRef.startsWith('embedding_models-') !==
        (model.endpointScopeSource === 'column-absent')
    )
      throw new InvalidFreeLlmApiMigration();
    if (model.keyRow !== null) {
      const row = matrix.rows.find((row) => row.rowRef === model.keyRow);
      if (!row?.linkedModelRefs.includes(model.rowRef)) throw new InvalidFreeLlmApiMigration();
    }
  }
  return {
    matrix,
    unboundModelRefs: matrix.models
      .filter((model) => !linkedRefs.has(model.rowRef))
      .map((model) => model.rowRef),
    rows: matrix.rows.map((row) => ({
      rowRef: row.rowRef,
      inventoryPreserved: 'metadata-reconciled' as const,
      contractMatched: false as const,
      offlineTested: false as const,
      operationallyApproved: false as const,
      liveAccepted: false as const,
      authScheme: 'unknown' as const,
      clientAlias: 'unknown' as const,
      effectiveEndpoint: row.sourceEndpointPresent ? ('redacted' as const) : ('unknown' as const),
    })),
  };
}
