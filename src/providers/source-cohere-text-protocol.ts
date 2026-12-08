// Adapted from FreeLLMAPI cd65d648 Cohere/content/sampling modules, MIT.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';

export const COHERE_SOURCE_CONTRACT_SHA256 =
  'dca31b13598a20a4701a23374ceb8a6f8e2cd3a22cb6af363bb8d22fc7201991';
const modelSchema = z
  .object({
    rowRef: z.string(),
    platform: z.literal('cohere'),
    sourceModelId: z.string(),
    sourceEnabled: z.boolean(),
    keyRow: z.null(),
    endpointScope: z.string().nullable(),
    endpointScopeSource: z.string(),
    modality: z.enum(['chat', 'embedding', 'transcription']),
  })
  .passthrough();
const evidenceSchema = z
  .object({
    kind: z.literal('derived-sanitized-source-cohere-contract-v1'),
    sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
    sourceMatrixSha256: z.literal(
      '9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a',
    ),
    credential: z
      .object({
        rowRef: z.literal('credential-row-15'),
        platform: z.literal('cohere'),
        sourceEnabled: z.literal(true),
        destinationEnabled: z.literal(false),
      })
      .passthrough(),
    models: z.array(modelSchema).length(26),
    operationallyApproved: z.literal(false),
    liveAccepted: z.literal(false),
  })
  .passthrough();
export class InvalidCohereTextProtocol extends Error {
  constructor() {
    super('Invalid Cohere text protocol');
    this.name = 'InvalidCohereTextProtocol';
  }
}
function fail(): never {
  throw new InvalidCohereTextProtocol();
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function hash(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value)));
}
function text(value: string): void {
  for (const scalar of value) {
    const point = scalar.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) fail();
  }
}
const evidenceBrand: unique symbol = Symbol('source-cohere-evidence');
type ModelRow = z.infer<typeof modelSchema>;
export interface CohereSourceEvidence {
  readonly [evidenceBrand]: true;
  readonly models: readonly ModelRow[];
  readonly credential: z.infer<typeof evidenceSchema>['credential'];
}
const evidenceRecords = new WeakMap<object, z.infer<typeof evidenceSchema>>();
/** Exact inert source bytes only. This never authenticates approval or selects a secret. */
export function captureCohereSourceEvidence(input: Uint8Array): CohereSourceEvidence {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (createHash('sha256').update(bytes).digest('hex') !== COHERE_SOURCE_CONTRACT_SHA256)
      return fail();
    const record = freeze(
      evidenceSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))),
    );
    const evidence = freeze({
      [evidenceBrand]: true as const,
      models: record.models,
      credential: record.credential,
    });
    evidenceRecords.set(evidence, record);
    return evidence;
  } catch {
    return fail();
  }
}
const bytes = z.number().int().min(1).max(16777216);
const tokens = z.number().int().min(1).max(1000000);
const profileSchema = z.strictObject({
  version: z.literal('source-cohere-text-v1'),
  sourceModelRef: z.string().regex(/^models-[1-9][0-9]*$/u),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: bytes,
    maxWireBytes: bytes,
    maxResponseBytes: bytes,
    maxProjectionBytes: bytes,
    maxMessages: z.number().int().min(1).max(256),
    maxTextBytes: bytes,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxOutputTokens: tokens,
    maxReportedTokens: tokens,
  }),
});
export type CohereTextProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().max(1000000),
      }),
    )
    .min(1)
    .max(256),
  max_tokens: tokens,
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  stop: z
    .union([z.string().min(1).max(256), z.array(z.string().min(1).max(256)).min(1).max(4)])
    .optional(),
});
const target = freeze({
  origin: 'https://api.cohere.ai',
  path: '/compatibility/v1/chat/completions',
  method: 'POST',
  authScheme: 'bearer',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const requestBrand: unique symbol = Symbol('source-cohere-text-capture');
export interface CohereTextCapture {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly target: typeof target;
}
const requests = new WeakMap<
  object,
  { profile: CohereTextProfileV1; request: z.infer<typeof requestSchema>; model: ModelRow }
>();
/** Pure historical native subset. Unsupported caller intent denies instead of source-style stripping. */
export function captureCohereTextRequest(
  source: unknown,
  proposal: unknown,
  input: unknown,
): CohereTextCapture {
  try {
    const evidence =
      source !== null && typeof source === 'object' ? evidenceRecords.get(source) : undefined;
    if (!evidence) return fail();
    const profile = freeze(profileSchema.parse(plain(proposal)));
    const model = evidence.models.find((row) => row.rowRef === profile.sourceModelRef);
    if (model?.modality !== 'chat' || !model.sourceEnabled || model.endpointScope !== '')
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const request = freeze(requestSchema.parse(raw));
    text(request.model);
    text(profile.clientModelAlias);
    if (
      request.model !== profile.clientModelAlias ||
      request.max_tokens > profile.bounds.maxOutputTokens ||
      request.messages.length > profile.bounds.maxMessages
    )
      return fail();
    let textBytes = 0,
      characters = 0;
    for (const message of request.messages) {
      text(message.content);
      textBytes += Buffer.byteLength(message.content);
      characters += message.content.length;
    }
    for (const stop of typeof request.stop === 'string' ? [request.stop] : (request.stop ?? []))
      text(stop);
    if (textBytes > profile.bounds.maxTextBytes || characters > profile.bounds.maxTextCharacters)
      return fail();
    const wire = JSON.stringify({ ...request, model: model.sourceModelId });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const capture = freeze({
      [requestBrand]: true as const,
      body: request,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(request),
      profileFingerprint: hash({
        profile,
        model,
        target,
        sourceContractSha256: COHERE_SOURCE_CONTRACT_SHA256,
      }),
      target,
    });
    requests.set(capture, { profile, request, model });
    return capture;
  } catch {
    return fail();
  }
}
const nativeUsageSchema = z
  .object({
    prompt_tokens: z.number().int().nonnegative().max(1000000).optional(),
    completion_tokens: z.number().int().nonnegative().max(1000000).optional(),
    total_tokens: z.number().int().nonnegative().max(1000000).optional(),
  })
  .passthrough();
const responseSchema = z
  .object({
    id: z.string().min(1).max(512),
    object: z.literal('chat.completion'),
    created: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    model: z.string().min(1).max(512),
    error: z.undefined().optional(),
    choices: z
      .array(
        z.strictObject({
          index: z.literal(0),
          message: z.strictObject({
            role: z.literal('assistant'),
            content: z.string().max(1000000),
          }),
          finish_reason: z.enum(['stop', 'length']),
          logprobs: z.null().optional(),
        }),
      )
      .length(1),
    usage: nativeUsageSchema.optional(),
  })
  .passthrough();
export type CohereObservedUsage =
  | { readonly kind: 'unknown' }
  | {
      readonly kind: 'observed';
      readonly inputTokens?: number;
      readonly outputTokens?: number;
      readonly totalTokens?: number;
    };
export interface CohereTextResponse {
  readonly id: string;
  readonly created: number;
  readonly clientModelAlias: string;
  readonly modelId: string;
  readonly content: string;
  readonly finishReason: 'stop' | 'length';
  readonly usage: CohereObservedUsage;
  readonly tokenCompliance: 'not-measured';
}
/** Native observations only: missing usage is not zero, settlement or measured input-token compliance. */
export function decodeCohereTextResponse(capture: unknown, input: Uint8Array): CohereTextResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const data = responseSchema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input))),
    );
    if (data.model !== state.model.sourceModelId) return fail();
    const choice = data.choices[0];
    if (!choice) return fail();
    text(data.id);
    text(choice.message.content);
    if (
      choice.message.content.length > state.profile.bounds.maxTextCharacters ||
      Buffer.byteLength(choice.message.content) > state.profile.bounds.maxTextBytes
    )
      return fail();
    const u = data.usage;
    let usage: CohereObservedUsage = { kind: 'unknown' };
    if (
      u &&
      (u.prompt_tokens !== undefined ||
        u.completion_tokens !== undefined ||
        u.total_tokens !== undefined)
    ) {
      const i = u.prompt_tokens,
        o = u.completion_tokens,
        t = u.total_tokens;
      if (
        [i, o, t].some(
          (value) => value !== undefined && value > state.profile.bounds.maxReportedTokens,
        ) ||
        (o !== undefined && o > state.request.max_tokens) ||
        (t !== undefined && ((i !== undefined && t < i) || (o !== undefined && t < o))) ||
        (i !== undefined && o !== undefined && t !== undefined && i + o !== t)
      )
        return fail();
      usage = {
        kind: 'observed',
        ...(i === undefined ? {} : { inputTokens: i }),
        ...(o === undefined ? {} : { outputTokens: o }),
        ...(t === undefined ? {} : { totalTokens: t }),
      };
    }
    const result = freeze({
      id: data.id,
      created: data.created,
      clientModelAlias: state.profile.clientModelAlias,
      modelId: state.model.sourceModelId,
      content: choice.message.content,
      finishReason: choice.finish_reason,
      usage,
      tokenCompliance: 'not-measured' as const,
    });
    if (Buffer.byteLength(JSON.stringify(result)) > state.profile.bounds.maxProjectionBytes)
      return fail();
    return result;
  } catch {
    return fail();
  }
}
