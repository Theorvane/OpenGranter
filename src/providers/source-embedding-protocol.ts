// Embedding framing adapted from FreeLLMAPI cd65d648, Copyright (c) 2026
// Tashfeen Ahmed, MIT; see licenses/FreeLLMAPI-MIT.txt. No source estimates/retries/errors.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';

export const SOURCE_EMBEDDING_ROWS_SHA256 =
  '054770a8c0b72130a0dc143c52f49e3f4e3e1d6f688f965c374b90420f5a8e08';
const sourceRevision = 'cd65d6485788dfc7828f06c1147cdea207b28322';
const id = z.string().regex(/^[1-9][0-9]*$/u);
const rowSchema = z.strictObject({
  rowRef: z.string().regex(/^embedding-row-[1-9][0-9]*$/u),
  sourceId: id,
  family: z.string().min(1),
  platform: z.enum([
    'cloudflare',
    'sealion',
    'jamai',
    'electronhub',
    'cohere',
    'google',
    'inferbase',
    'nvidia',
    'openrouter',
  ]),
  model_id: z.string().min(1),
  dimensions: z.number().int().min(1).max(65536),
  max_input_tokens: z.number().int().min(1).nullable(),
  priority: z.number().int().min(0),
  enabled: z.union([z.literal(0), z.literal(1)]),
  keyRowRefOrNull: z.null(),
  aliasResolutionEvidenceOrUnknown: z.record(z.string(), z.unknown()),
  endpoint: z.strictObject({ status: z.string(), origin: z.string().url(), path: z.string() }),
  auth: z.strictObject({
    scheme: z.string(),
    headerNames: z.array(z.string()),
    conditionalOmission: z.union([z.string(), z.literal(false)]),
  }),
  dimensionTransform: z.string(),
  sourceEnabledOnly: z.literal(true),
  liveValidity: z.literal('not-tested'),
  destinationRouteReady: z.literal(false),
});
const ledgerSchema = z.strictObject({
  format: z.literal('deployment347-embedding-source-evidence-v1'),
  sourceRevision: z.literal(sourceRevision),
  rows: z.array(rowSchema).length(37),
});
export type SourceEmbeddingRowV1 = z.infer<typeof rowSchema> & { readonly matrixRowRef: string };
const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-embedding-protocol-v1'),
  sourceId: id,
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxWireBytes: byteBound,
    maxResponseBytes: byteBound,
    maxInputs: z.number().int().min(1).max(128),
    maxVectorValues: z.number().int().min(1).max(1048576),
  }),
});
export type SourceEmbeddingProfileV1 = z.infer<typeof profileSchema>;
const inputSchema = z.strictObject({
  model: z.string().min(1).max(512),
  input: z.array(z.string().min(1).max(1048576)).min(1).max(128),
  dimensions: z.number().int().min(1).max(65536).optional(),
});
export class InvalidSourceEmbeddingProtocol extends Error {
  constructor() {
    super('Invalid source embedding protocol');
    this.name = 'InvalidSourceEmbeddingProtocol';
  }
}
function fail(): never {
  throw new InvalidSourceEmbeddingProtocol();
}
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}
function sha(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}
function fingerprint(value: unknown): string {
  return sha(canonical(value));
}
function plain(value: unknown): Record<string, unknown> {
  return object(JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value))));
}
const ledgerBrand: unique symbol = Symbol('source-embedding-ledger');
export interface SourceEmbeddingLedger {
  readonly [ledgerBrand]: true;
  readonly rows: readonly SourceEmbeddingRowV1[];
}
const ledgers = new WeakMap<object, ReadonlyMap<string, SourceEmbeddingRowV1>>();
/** Exact public source-data integrity only: never permission, key selection or an active registry. */
export function captureSourceEmbeddingLedger(input: Uint8Array): SourceEmbeddingLedger {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (sha(bytes) !== SOURCE_EMBEDDING_ROWS_SHA256) return fail();
    const data = ledgerSchema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
    const rows = data.rows.map((row) => ({
      ...row,
      matrixRowRef: `embedding_models-${row.sourceId}`,
    }));
    if (
      new Set(rows.map((row) => row.sourceId)).size !== 37 ||
      rows.some((row) => row.rowRef !== `embedding-row-${row.sourceId}`)
    )
      return fail();
    const ledger: SourceEmbeddingLedger = freeze({ [ledgerBrand]: true as const, rows });
    ledgers.set(ledger, new Map(rows.map((row) => [row.sourceId, row])));
    return ledger;
  } catch {
    return fail();
  }
}
const requestBrand: unique symbol = Symbol('source-embedding-request');
export interface SourceEmbeddingRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof inputSchema>;
  readonly wire: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly sourceMaxInputTokens: number | null;
  readonly inputTokenCompliance: 'not-measured';
}
const requests = new WeakMap<
  object,
  {
    readonly profile: SourceEmbeddingProfileV1;
    readonly row: SourceEmbeddingRowV1;
    readonly count: number;
  }
>();
/** Runnable pure protocol framing. Tight parser bounds and source flags do not establish admission or liability. */
export function captureSourceEmbeddingRequest(
  ledger: unknown,
  proposal: unknown,
  input: unknown,
): SourceEmbeddingRequest {
  try {
    const rows = typeof ledger === 'object' && ledger !== null ? ledgers.get(ledger) : undefined;
    if (!rows) return fail();
    const profile = freeze(profileSchema.parse(plain(proposal)));
    const row = rows.get(profile.sourceId);
    if (row?.enabled !== 1) return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const body = inputSchema.parse(raw);
    if (
      body.model !== profile.clientModelAlias ||
      body.input.length > profile.bounds.maxInputs ||
      body.input.length * row.dimensions > profile.bounds.maxVectorValues ||
      (body.dimensions !== undefined && body.dimensions !== row.dimensions)
    )
      return fail();
    let wire: string;
    if (row.platform === 'cohere')
      wire = JSON.stringify({
        model: row.model_id,
        texts: body.input,
        input_type: 'search_document',
        embedding_types: ['float'],
      });
    else
      wire = JSON.stringify({
        model: row.model_id,
        input: body.input,
        ...(row.platform === 'nvidia' ? { input_type: 'query' } : {}),
        ...(['electronhub', 'inferbase', 'jamai'].includes(row.platform)
          ? { encoding_format: 'float' }
          : {}),
        ...(row.platform === 'jamai' ? { type: 'document' } : {}),
        ...(body.dimensions === undefined || ['jamai', 'cloudflare'].includes(row.platform)
          ? {}
          : { dimensions: body.dimensions }),
      });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const capture: SourceEmbeddingRequest = freeze({
      [requestBrand]: true as const,
      body,
      wire,
      sourceMaxInputTokens: row.max_input_tokens,
      inputTokenCompliance: 'not-measured' as const,
      requestDigest: fingerprint({ version: 'source-embedding-request-v1', body }),
      profileFingerprint: fingerprint({
        profile,
        row,
        sourceRevision,
        sourceRowsSha256: SOURCE_EMBEDDING_ROWS_SHA256,
        sourceModuleSha256: 'ef14c99c4b1491b3561e85c08d54ffc1a41059ee67f498fa42dc37a6f44959fe',
      }),
    });
    requests.set(capture, { profile, row, count: body.input.length });
    return capture;
  } catch {
    return fail();
  }
}
export interface SourceEmbeddingUsage {
  readonly inputTokens?: number;
  readonly totalTokens?: number;
  readonly observation: 'openai-usage' | 'cohere-meta-billed-units';
}
function count(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return fail();
  return value;
}
function openAiUsage(value: unknown): SourceEmbeddingUsage | undefined {
  if (value === undefined || value === null) return undefined;
  const usage = object(value),
    inputTokens = count(usage.prompt_tokens),
    totalTokens = count(usage.total_tokens);
  return inputTokens === undefined && totalTokens === undefined
    ? undefined
    : {
        ...(inputTokens === undefined ? {} : { inputTokens }),
        ...(totalTokens === undefined ? {} : { totalTokens }),
        observation: 'openai-usage',
      };
}
function cohereUsage(value: unknown): SourceEmbeddingUsage | undefined {
  if (value === undefined || value === null) return undefined;
  const meta = object(value);
  if (meta.billed_units === undefined || meta.billed_units === null) return undefined;
  const inputTokens = count(object(meta.billed_units).input_tokens);
  return inputTokens === undefined
    ? undefined
    : { inputTokens, observation: 'cohere-meta-billed-units' };
}
export interface SourceEmbeddingResponse {
  readonly family: string;
  readonly modelId: string;
  readonly clientModelAlias: string;
  readonly dimensions: number;
  readonly vectors: readonly (readonly number[])[];
  readonly modelScopeEvidence: 'response-model-checked' | 'request-bound-native-protocol';
  readonly usage?: SourceEmbeddingUsage;
}
/** Bounded parsing only. A future admitted invoker must retain uncertainty on postcontact failure, never replay. */
export function decodeSourceEmbeddingResponse(
  capture: unknown,
  input: Uint8Array,
): SourceEmbeddingResponse {
  try {
    const state =
      typeof capture === 'object' && capture !== null ? requests.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const bytes = Buffer.from(input);
    const data = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    if (data.error !== undefined) return fail();
    const { row, count: inputCount } = state;
    let vectors: unknown[], usage: SourceEmbeddingUsage | undefined;
    const native = row.platform === 'cohere';
    if (native) {
      if (data.model !== undefined && data.model !== row.model_id) return fail();
      const values = object(data.embeddings).float;
      if (!Array.isArray(values)) return fail();
      vectors = values;
      usage = cohereUsage(data.meta);
    } else {
      if (
        data.model !== row.model_id ||
        !Array.isArray(data.data) ||
        data.data.length !== inputCount
      )
        return fail();
      const indexed = new Map<number, unknown>();
      for (const value of data.data) {
        const part = object(value),
          index = part.index;
        if (
          typeof index !== 'number' ||
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index >= inputCount ||
          indexed.has(index)
        )
          return fail();
        indexed.set(index, part.embedding);
      }
      vectors = Array.from({ length: inputCount }, (_, index) => indexed.get(index));
      usage = openAiUsage(data.usage);
    }
    if (
      vectors.length !== inputCount ||
      vectors.length * row.dimensions > state.profile.bounds.maxVectorValues
    )
      return fail();
    const result: number[][] = [];
    for (const vector of vectors) {
      if (
        !Array.isArray(vector) ||
        vector.length !== row.dimensions ||
        vector.some((value) => typeof value !== 'number' || !Number.isFinite(value))
      )
        return fail();
      result.push(
        vector.map((value) => {
          if (typeof value !== 'number') return fail();
          return value;
        }),
      );
    }
    return freeze({
      family: row.family,
      modelId: row.model_id,
      clientModelAlias: state.profile.clientModelAlias,
      dimensions: row.dimensions,
      vectors: result,
      modelScopeEvidence: native ? 'request-bound-native-protocol' : 'response-model-checked',
      ...(usage === undefined ? {} : { usage }),
    });
  } catch {
    return fail();
  }
}
