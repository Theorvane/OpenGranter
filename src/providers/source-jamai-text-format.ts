// Adapted from MIT FreeLLMAPI cd65d648 providers/jamai.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';

export const SOURCE_JAMAI_EVIDENCE_SHA256 =
  '6725a356f45f8922e94b1793c499e0cc560c0dc796e394a6629261d88547ba8e';
const models = {
  'models-840': 'ellm/Qwen/Qwen3.6-35B-A3B',
  'models-841': 'ellm/google/gemma-4-26B-A4B-it',
  'models-842': 'ellm/Qwen/Qwen-2-Audio-7B',
  'models-843': 'ellm/tencent/hunyuan-ocr',
} as const;
export type JamaiSourceModelRef = keyof typeof models;
export type JamaiSamePlatformCredentialRowRef = 'credential-row-36';
const refSchema = z.enum(['models-840', 'models-841', 'models-842', 'models-843']);
const modelSchema = z.strictObject({
  rowRef: refSchema,
  platform: z.literal('jamai'),
  sourceModelId: z.string(),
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
  format: z.literal('source-jamai-text-evidence-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  providerModuleSha256: z.literal(
    'd1f2be33f46074c370f39b51e1a7b84d97fd1ffc6823821d4ac2a11b03beb1bf',
  ),
  models: z.array(modelSchema).length(4),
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
  otherModalityReferences: z
    .array(
      z.strictObject({
        rowRef: z.literal('embedding_models-47'),
        modality: z.literal('embedding'),
        implementationOwner: z.literal('THE-83/prior-37-row-source-codec'),
        destinationEnabled: z.literal(false),
      }),
    )
    .length(1),
});
type EvidenceData = z.infer<typeof evidenceSchema>;
export class InvalidJamaiProtocol extends Error {
  constructor() {
    super('Invalid JamAI source protocol');
    this.name = 'InvalidJamaiProtocol';
  }
}
function fail(): never {
  throw new InvalidJamaiProtocol();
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
    const p = ch.codePointAt(0);
    if (p !== undefined && p >= 55296 && p <= 57343) fail();
  }
}
const evidenceBrand: unique symbol = Symbol('source-jamai-evidence-data');
export interface JamaiEvidence {
  readonly [evidenceBrand]: true;
  readonly chatModelCount: 4;
  readonly credentialRowCount: 68;
  readonly otherModalityReferences: readonly ['embedding_models-47'];
}
const evidenceStates = new WeakMap<object, EvidenceData>();
/** Source inventory DATA only. No key assignment, native validity or source-enabled permission. */
export function captureJamaiEvidence(input: Uint8Array): JamaiEvidence {
  try {
    if (
      !(input instanceof Uint8Array) ||
      input.byteLength > 1048576 ||
      sha(input) !== SOURCE_JAMAI_EVIDENCE_SHA256
    )
      return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(Buffer.from(input).toString('utf8'))));
    if (
      new Set(data.models.map((row) => row.rowRef)).size !== 4 ||
      new Set(data.credentialRows.map((row) => row.rowRef)).size !== 68 ||
      data.models.some((row) => row.sourceModelId !== models[row.rowRef]) ||
      data.credentialRows.find((row) => row.platform === 'jamai')?.rowRef !== 'credential-row-36'
    )
      return fail();
    const result: JamaiEvidence = freeze({
      [evidenceBrand]: true as const,
      chatModelCount: 4,
      credentialRowCount: 68,
      otherModalityReferences: ['embedding_models-47'] as const,
    });
    evidenceStates.set(result, data);
    return result;
  } catch {
    return fail();
  }
}
const authByteBound = z.number().int().min(1).max(65536);
const authLimitsSchema = z.strictObject({
  maxCompoundBytes: authByteBound,
  maxProjectBytes: authByteBound,
  maxPatBytes: authByteBound,
  maxFormattedHeaderBytes: authByteBound,
});
export type JamaiSourceAuthLimits = z.infer<typeof authLimitsSchema>;
export type JamaiTransientFormattedHeaders = Readonly<{
  Authorization: string;
  'X-PROJECT-ID': string;
  'Content-Type': 'application/json';
}>;
/**
 * PURE source syntax encoding, exercised ONLY with generated disposable MOCKs here.
 * No real input/access/resolver/refs/issuer/principal/approval/ports/network. Never log,
 * serialize or retain material output in public captures/profiles/manifests/authority.
 * Future real-ref use requires separately permitted trusted Backend integration.
 */
export function formatJamaiSourceAuth(
  input: unknown,
  limits: unknown,
): JamaiTransientFormattedHeaders {
  try {
    const b = authLimitsSchema.parse(plain(limits));
    if (
      typeof input !== 'string' ||
      Buffer.byteLength(input) > b.maxCompoundBytes ||
      /[^\x20-\x7e]/u.test(input)
    )
      return fail();
    const normalized = input.trim(),
      match = /^(proj_[A-Za-z0-9_-]+):(jamai_pat_[A-Za-z0-9_-]+)$/u.exec(normalized);
    const project = match?.[1],
      pat = match?.[2];
    if (
      !project ||
      !pat ||
      match?.[0] !== normalized ||
      Buffer.byteLength(project) > b.maxProjectBytes ||
      Buffer.byteLength(pat) > b.maxPatBytes
    )
      return fail();
    const headers: JamaiTransientFormattedHeaders = freeze({
      Authorization: `Bearer ${pat}`,
      'X-PROJECT-ID': project,
      'Content-Type': 'application/json',
    });
    // Exact canonical three-header name: value CRLF representation, not total transport/TLS bytes.
    const size = Object.entries(headers).reduce(
      (n, [name, value]) => n + Buffer.byteLength(`${name}: ${value}\r\n`),
      0,
    );
    if (!Number.isSafeInteger(size) || size > b.maxFormattedHeaderBytes) return fail();
    return headers;
  } catch {
    return fail();
  }
}
const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-jamai-text-v1'),
  sourceModelRef: refSchema,
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => Boolean(v.trim()) && v !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxWireBytes: byteBound,
    maxHistoryBytes: byteBound,
    maxMessages: z.number().int().min(1).max(1024),
    maxBlocksPerMessage: z.number().int().min(1).max(64),
    maxTextBytes: byteBound,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxOutputTokens: z.number().int().min(1).max(1000000),
    maxStopSequences: z.number().int().min(1).max(32),
    maxStopBytes: byteBound,
    maxResponseBytes: byteBound,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxOutputBytes: byteBound,
    maxProjectionBytes: byteBound,
  }),
});
export type JamaiTextProfileV1 = z.infer<typeof profileSchema>;
const text = z.string().min(1).max(1000000);
const inputSchema = z.strictObject({
  model: z.string().min(1).max(512),
  stream: z.literal(false),
  maxTokens: z.number().int().min(1).max(1000000),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.union([
          text,
          z
            .array(z.union([text, z.strictObject({ type: z.literal('text'), text })]))
            .min(1)
            .max(64),
        ]),
      }),
    )
    .min(1)
    .max(1024),
  stop: z.union([text, z.array(text).min(1).max(32)]).optional(),
});
const target = freeze({
  origin: 'https://api.jamaibase.com',
  path: '/api/v1/chat/completions',
  method: 'POST',
  authScheme: 'project-pat-header-names-only',
  headerNames: ['Authorization', 'X-PROJECT-ID', 'Content-Type'],
} as const);
const requestBrand: unique symbol = Symbol('source-jamai-request-data');
export interface JamaiTextRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof inputSchema>;
  readonly sourceModelRef: JamaiSourceModelRef;
  readonly sourceModelId: string;
  readonly samePlatformCredentialRowRef: JamaiSamePlatformCredentialRowRef;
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
  { profile: JamaiTextProfileV1; model: string; sourceModelRef: JamaiSourceModelRef }
>();
/** Public capture contains HEADER NAMES ONLY and never calls the isolated formatter. */
export function captureJamaiTextRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): JamaiTextRequest {
  try {
    const source =
      evidence !== null && typeof evidence === 'object' ? evidenceStates.get(evidence) : undefined;
    if (!source) return fail();
    const p = freeze(profileSchema.parse(plain(proposal))),
      row = source.models.find((row) => row.rowRef === p.sourceModelRef);
    if (!row?.sourceEnabled || row.sourceModelId !== models[p.sourceModelRef]) return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > p.bounds.maxInputBytes) return fail();
    const body = freeze(inputSchema.parse(raw));
    unicode(body.model);
    unicode(p.clientModelAlias);
    if (
      body.model !== p.clientModelAlias ||
      body.maxTokens > p.bounds.maxOutputTokens ||
      body.messages.length > p.bounds.maxMessages ||
      Buffer.byteLength(JSON.stringify(body.messages)) > p.bounds.maxHistoryBytes
    )
      return fail();
    const checkText = (value: string): string => {
      unicode(value);
      if (
        Buffer.byteLength(value) > p.bounds.maxTextBytes ||
        value.length > p.bounds.maxTextCharacters
      )
        return fail();
      return value;
    };
    const messages = body.messages.map((message) => {
      if (typeof message.content === 'string')
        return { role: message.role, content: checkText(message.content) };
      if (message.content.length > p.bounds.maxBlocksPerMessage) return fail();
      return {
        role: message.role,
        content: message.content.map((block) => ({
          type: 'text',
          text: checkText(typeof block === 'string' ? block : block.text),
        })),
      };
    });
    const stop = typeof body.stop === 'string' ? [body.stop] : body.stop;
    if (stop !== undefined) {
      if (stop.length > p.bounds.maxStopSequences) return fail();
      let size = 0;
      for (const value of stop) {
        unicode(value);
        size += Buffer.byteLength(value);
      }
      if (!Number.isSafeInteger(size) || size > p.bounds.maxStopBytes) return fail();
    }
    const wire = JSON.stringify({
      model: row.sourceModelId,
      messages,
      stream: false,
      max_tokens: body.maxTokens,
      ...(stop === undefined ? {} : { stop }),
    });
    if (Buffer.byteLength(wire) > p.bounds.maxWireBytes) return fail();
    const result: JamaiTextRequest = freeze({
      [requestBrand]: true as const,
      body,
      sourceModelRef: p.sourceModelRef,
      sourceModelId: row.sourceModelId,
      samePlatformCredentialRowRef: 'credential-row-36',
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
          credentialRowRef: 'credential-row-36',
          evidence: SOURCE_JAMAI_EVIDENCE_SHA256,
        }),
      ),
    });
    requestStates.set(result, {
      profile: p,
      model: row.sourceModelId,
      sourceModelRef: p.sourceModelRef,
    });
    return result;
  } catch {
    return fail();
  }
}
export interface JamaiTextResponse {
  readonly kind: 'jamai-text-observation';
  readonly sourceModelRef: JamaiSourceModelRef;
  readonly sourceModelId: string;
  readonly content: string;
  readonly finishReason: 'stop' | 'length';
  readonly truncated: boolean;
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly tokenCompliance: 'not-measured';
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly providerByteProvenance: 'not-established';
  readonly finalInferenceProvider: 'unknown-unapproved';
}
function usage(body: Record<string, unknown>): JamaiTextResponse['nativeUsage'] {
  if (body.usage === undefined) return { state: 'absent' };
  if (body.usage === null) return { state: 'null' };
  const raw = object(body.usage),
    tokenCounts: Record<string, number> = {};
  for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return fail();
    tokenCounts[key] = value;
  }
  return {
    state:
      Object.keys(raw).length === 0
        ? 'empty'
        : Object.keys(tokenCounts).length === 3
          ? 'reported'
          : 'partial',
    ...(Object.keys(tokenCounts).length ? { tokenCounts } : {}),
  };
}
/** Supplied text DATA, never a private-header echo, principal, invoice or runtime accounting acknowledgement. */
export function decodeJamaiTextResponse(capture: unknown, input: Uint8Array): JamaiTextResponse {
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
      (body.errors !== undefined && body.errors !== null) ||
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
      content.length === 0 ||
      Buffer.byteLength(content) > b.maxOutputBytes
    )
      return fail();
    unicode(content);
    const result: JamaiTextResponse = {
      kind: 'jamai-text-observation',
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
