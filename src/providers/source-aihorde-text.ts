// Adapted from MIT FreeLLMAPI cd65d648 providers/aihorde.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';

export const SOURCE_AIHORDE_EVIDENCE_SHA256 =
  '7a26cea32215f34864f8d8f31a707a946a1ba7fbc2ef02a55b5c5bc0f1e966c7';
export type AIHordeSourceModelRef = `models-${number}`;
export type AIHordeSamePlatformCredentialRowRef = 'credential-row-1';
const rowSchema = z.strictObject({
  rowRef: z.string().regex(/^models-[1-9][0-9]*$/u),
  platform: z.literal('aihorde'),
  sourceModelId: z.string().min(1).max(4096).nullable(),
  sourceAliasStatus: z.string(),
  sourceEnabled: z.boolean(),
  keyRow: z.null(),
  endpointScope: z.literal(''),
  endpointScopeSource: z.literal('database-empty-string'),
  modality: z.literal('chat'),
  declaredTools: z.boolean(),
  declaredVision: z.boolean(),
  priority: z.number().nullable(),
  fallback: z.array(z.strictObject({ priority: z.number().int(), enabled: z.boolean() })),
  profileOrder: z.array(
    z.strictObject({ profileRef: z.string(), priority: z.number().int(), enabled: z.boolean() }),
  ),
});
const evidenceSchema = z.strictObject({
  format: z.literal('source-aihorde-text-evidence-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  providerModuleSha256: z.literal(
    '5a8f1441c11ca04af3e2da20ec94e7b697c03763b69dce1d5c2a4d2860ed771e',
  ),
  credentialRows: z
    .array(
      z.strictObject({
        rowRef: z.string(),
        sourceId: z.string(),
        platform: z.string(),
        sourceEnabled: z.boolean(),
        effectiveEnabled: z.literal(false),
        customIdentity: z.string().nullable(),
      }),
    )
    .length(68),
  models: z.array(rowSchema).length(31),
  unknownModelIdentity: z.strictObject({
    rowRef: z.literal('models-363'),
    state: z.literal('null-versus-empty-source-provenance-unknown'),
    destinationEnabled: z.literal(false),
  }),
});
type EvidenceData = z.infer<typeof evidenceSchema>;
export class InvalidAIHordeTextProtocol extends Error {
  constructor() {
    super('Invalid AI Horde text protocol');
    this.name = 'InvalidAIHordeTextProtocol';
  }
}
function fail(): never {
  throw new InvalidAIHordeTextProtocol();
}
function sha(v: string | Uint8Array): string {
  return createHash('sha256').update(v).digest('hex');
}
function freeze<T>(v: T): T {
  if (v !== null && typeof v === 'object') {
    for (const part of Object.values(v)) freeze(part);
    Object.freeze(v);
  }
  return v;
}
function plain(v: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(v)));
}
function object(v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail();
  return v as Record<string, unknown>;
}
function unicode(v: string): void {
  for (const ch of v) {
    const n = ch.codePointAt(0);
    if (n !== undefined && n >= 55296 && n <= 57343) fail();
  }
}
const evidenceStates = new WeakMap<object, EvidenceData>();
const evidenceBrand: unique symbol = Symbol('source-aihorde-evidence-data');
export interface AIHordeEvidence {
  readonly [evidenceBrand]: true;
  readonly rowCount: 31;
  readonly knownModelCount: 30;
  readonly credentialRowCount: 68;
  readonly unknownModelRefs: readonly ['models-363'];
}
/** Exact source evidence DATA, never inventory-derived permission or credential health. */
export function captureAIHordeEvidence(input: Uint8Array): AIHordeEvidence {
  try {
    if (
      !(input instanceof Uint8Array) ||
      input.byteLength > 1048576 ||
      sha(input) !== SOURCE_AIHORDE_EVIDENCE_SHA256
    )
      return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(Buffer.from(input).toString('utf8'))));
    if (
      new Set(data.models.map((row) => row.rowRef)).size !== 31 ||
      new Set(data.credentialRows.map((row) => row.rowRef)).size !== 68 ||
      data.models.filter((row) => row.sourceModelId !== null).length !== 30 ||
      data.models.find((row) => row.rowRef === 'models-363')?.sourceModelId !== null ||
      data.credentialRows.find((row) => row.platform === 'aihorde')?.rowRef !== 'credential-row-1'
    )
      return fail();
    const result: AIHordeEvidence = freeze({
      [evidenceBrand]: true as const,
      rowCount: 31,
      knownModelCount: 30,
      credentialRowCount: 68,
      unknownModelRefs: ['models-363'] as const,
    });
    evidenceStates.set(result, data);
    return result;
  } catch {
    return fail();
  }
}
const bytes = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-aihorde-text-v1'),
  sourceModelRef: z.string().regex(/^models-[1-9][0-9]*$/u),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto' && Boolean(v.trim())),
  authProfile: z.literal('registered-bearer-header-names-only'),
  bounds: z.strictObject({
    maxInputBytes: bytes,
    maxWireBytes: bytes,
    maxResponseBytes: bytes,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxMessages: z.number().int().min(1).max(1024),
    maxMessageBytes: bytes,
    maxHistoryBytes: bytes,
    maxOutputTokens: z.number().int().min(16).max(1000000),
    maxStopSequences: z.number().int().min(1).max(32),
    maxStopBytes: bytes,
    maxOutputBytes: bytes,
    maxProjectionBytes: bytes,
  }),
});
export type AIHordeTextProfileV1 = z.infer<typeof profileSchema>;
const inputSchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1).max(1000000),
      }),
    )
    .min(1)
    .max(1024),
  stream: z.literal(false),
  maxTokens: z.number().int().min(16).max(1000000),
  stop: z
    .union([z.string().min(1).max(1000000), z.array(z.string().min(1).max(1000000)).min(1).max(32)])
    .optional(),
});
const target = freeze({
  origin: 'https://oai.aihorde.net',
  path: '/v1/chat/completions',
  method: 'POST',
  authScheme: 'registered-bearer',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const requestBrand: unique symbol = Symbol('source-aihorde-text-request-data');
export interface AIHordeTextRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof inputSchema>;
  readonly sourceModelRef: AIHordeSourceModelRef;
  readonly sourceModelId: string;
  readonly samePlatformCredentialRowRef: AIHordeSamePlatformCredentialRowRef;
  readonly keyBinding: 'unassigned-null-source-key';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requestStates = new WeakMap<
  object,
  { profile: AIHordeTextProfileV1; model: string; sourceModelRef: AIHordeSourceModelRef }
>();
/** No source floor/default/drop, anonymous identity selection, network or approval. */
export function captureAIHordeTextRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): AIHordeTextRequest {
  try {
    const source =
      evidence !== null && typeof evidence === 'object' ? evidenceStates.get(evidence) : undefined;
    if (!source) return fail();
    const p = freeze(profileSchema.parse(plain(proposal))),
      row = source.models.find((row) => row.rowRef === p.sourceModelRef);
    if (!row?.sourceEnabled || row.sourceModelId === null || !row.sourceModelId.trim())
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > p.bounds.maxInputBytes) return fail();
    const body = freeze(inputSchema.parse(raw));
    if (
      body.model !== p.clientModelAlias ||
      body.messages.length > p.bounds.maxMessages ||
      body.maxTokens > p.bounds.maxOutputTokens
    )
      return fail();
    let historyBytes = 0;
    for (const message of body.messages) {
      unicode(message.content);
      const size = Buffer.byteLength(message.content);
      historyBytes += size;
      if (
        !message.content.trim() ||
        size > p.bounds.maxMessageBytes ||
        !Number.isSafeInteger(historyBytes) ||
        historyBytes > p.bounds.maxHistoryBytes
      )
        return fail();
    }
    unicode(body.model);
    unicode(p.clientModelAlias);
    const stop = typeof body.stop === 'string' ? [body.stop] : body.stop;
    if (stop !== undefined) {
      if (stop.length > p.bounds.maxStopSequences) return fail();
      let stopBytes = 0;
      for (const text of stop) {
        unicode(text);
        stopBytes += Buffer.byteLength(text);
      }
      if (!Number.isSafeInteger(stopBytes) || stopBytes > p.bounds.maxStopBytes) return fail();
    }
    const wire = JSON.stringify({
      model: row.sourceModelId,
      messages: body.messages,
      max_tokens: body.maxTokens,
      ...(stop === undefined ? {} : { stop }),
    });
    if (Buffer.byteLength(wire) > p.bounds.maxWireBytes) return fail();
    const sourceModelRef = row.rowRef as AIHordeSourceModelRef;
    const result: AIHordeTextRequest = freeze({
      [requestBrand]: true as const,
      body,
      sourceModelRef,
      sourceModelId: row.sourceModelId,
      samePlatformCredentialRowRef: 'credential-row-1',
      keyBinding: 'unassigned-null-source-key',
      finalInferenceProvider: 'unknown-unapproved',
      target,
      wire,
      wireDigest: sha(wire),
      requestDigest: sha(canonical(body)),
      profileFingerprint: sha(
        canonical({
          profile: p,
          row,
          target,
          credentialRowRef: 'credential-row-1',
          evidence: SOURCE_AIHORDE_EVIDENCE_SHA256,
        }),
      ),
    });
    requestStates.set(result, { profile: p, model: row.sourceModelId, sourceModelRef });
    return result;
  } catch {
    return fail();
  }
}
export interface AIHordeTextResponse {
  readonly kind: 'aihorde-text-observation';
  readonly sourceModelRef: AIHordeSourceModelRef;
  readonly sourceModelId: string;
  readonly content: string;
  readonly finishReason: 'stop' | 'length';
  readonly truncated: boolean;
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly kudos?: number;
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly tokenCompliance: 'not-measured';
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly providerByteProvenance: 'not-established';
  readonly finalInferenceProvider: 'unknown-unapproved';
}
function usage(body: Record<string, unknown>): AIHordeTextResponse['nativeUsage'] {
  if (body.usage === undefined) return { state: 'absent' };
  if (body.usage === null) return { state: 'null' };
  const raw = object(body.usage),
    counts: Record<string, number> = {};
  const kudos = raw.kudos;
  if (
    kudos !== undefined &&
    (typeof kudos !== 'number' ||
      !Number.isFinite(kudos) ||
      kudos < 0 ||
      kudos > Number.MAX_SAFE_INTEGER)
  )
    return fail();
  for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return fail();
    counts[key] = value;
  }
  const state =
    Object.keys(raw).length === 0
      ? 'empty'
      : kudos !== undefined || Object.keys(counts).length === 3
        ? 'reported'
        : 'partial';
  return {
    state,
    ...(typeof kudos === 'number' ? { kudos } : {}),
    ...(Object.keys(counts).length ? { tokenCounts: counts } : {}),
  };
}
/** Supplied response DATA only; no token estimation, money, anonymous permission or worker identity inference. */
export function decodeAIHordeTextResponse(
  capture: unknown,
  input: Uint8Array,
): AIHordeTextResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requestStates.get(capture) : undefined;
    if (!state) return fail();
    const b = state.profile.bounds,
      body = decodeSourceDecisionJson(input, {
        maxResponseBytes: b.maxResponseBytes,
        maxJsonDepth: b.maxJsonDepth,
        maxJsonNodes: b.maxJsonNodes,
      });
    if (
      body.model !== state.model ||
      (body.error !== undefined && body.error !== null) ||
      (body.detail !== undefined && body.detail !== null) ||
      body.partial !== undefined ||
      body.status !== undefined ||
      !Array.isArray(body.choices) ||
      body.choices.length !== 1
    )
      return fail();
    const choice = object(body.choices[0]),
      message = object(choice.message),
      content = message.content;
    if (
      Object.keys(choice).some((key) => !['index', 'message', 'finish_reason'].includes(key)) ||
      Object.keys(message).some((key) => !['role', 'content'].includes(key)) ||
      choice.index !== 0 ||
      typeof choice.finish_reason !== 'string' ||
      !['stop', 'length'].includes(choice.finish_reason) ||
      message.role !== 'assistant' ||
      typeof content !== 'string' ||
      !content.trim() ||
      Buffer.byteLength(content) > b.maxOutputBytes
    )
      return fail();
    unicode(content);
    const result: AIHordeTextResponse = {
      kind: 'aihorde-text-observation',
      sourceModelRef: state.sourceModelRef,
      sourceModelId: state.model,
      content,
      finishReason: choice.finish_reason === 'length' ? 'length' : 'stop',
      truncated: choice.finish_reason === 'length',
      usage: 'unknown',
      nativeUsage: usage(body),
      tokenCompliance: 'not-measured',
      quality: 'not-measured',
      completion: 'not-established',
      providerByteProvenance: 'not-established',
      finalInferenceProvider: 'unknown-unapproved',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
