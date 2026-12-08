// Adapted from MIT FreeLLMAPI cd65d648 cloudflare.ts/content.ts/think-tags.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';
export const SOURCE_CLOUDFLARE_EVIDENCE_SHA256 =
  '1746e20a852e21983eba197a9b9d72d16657e1973404a784974f9f10438b2717';
const refs = [
  'models-21',
  'models-60',
  'models-61',
  'models-62',
  'models-84',
  'models-121',
  'models-156',
  'models-188',
  'models-189',
  'models-190',
  'models-191',
  'models-192',
  'models-193',
  'models-200',
  'models-240',
  'models-241',
  'models-263',
  'models-583',
] as const;
export type CloudflareChatSourceModelRef = (typeof refs)[number];
const refSchema = z.enum(refs);
const chatRow = z.strictObject({
  rowRef: refSchema,
  platform: z.literal('cloudflare'),
  sourceModelId: z.string().min(1),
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
const credential = z.strictObject({
  rowRef: z.string(),
  sourceId: z.string(),
  platform: z.string(),
  sourceEnabled: z.boolean(),
  effectiveEnabled: z.literal(false),
  disposition: z.string(),
  reason: z.string(),
  sourceModule: z.string(),
  modalities: z.array(z.string()),
  customIdentity: z.string().nullable(),
  sourceFamily: z.string(),
});
const evidenceSchema = z.strictObject({
  format: z.literal('source-cloudflare-unbound-model-evidence-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  moduleSha256: z.strictObject({
    cloudflare: z.literal('1ebac7c1d759136cfa55d0665bcf1894561f7b432d548b27d01d40de2f53c7c5'),
    content: z.literal('3c6a83ed99423262256f10088e1be4b3effed5230187c7b954db94e314b7b45d'),
    thinkTags: z.literal('af7e8027575f6fa899f55af37d589ef4321fde19155d83b4fafda26a2ff24e14'),
  }),
  sourceModelRowCount: z.literal(785),
  sourceCredentialRowCount: z.literal(68),
  cloudflareModelRows: z.array(z.record(z.string(), z.unknown())).length(41),
  credentialRows: z.array(credential).length(68),
});
export class InvalidCloudflareProtocol extends Error {
  constructor() {
    super('Invalid nonroutable Cloudflare source protocol');
    this.name = 'InvalidCloudflareProtocol';
  }
}
function fail(): never {
  throw new InvalidCloudflareProtocol();
}
function sha(v: string | Uint8Array): string {
  return createHash('sha256').update(v).digest('hex');
}
function plain(v: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(v)));
}
function object(v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail();
  return v as Record<string, unknown>;
}
function freeze<T>(v: T): T {
  if (v !== null && typeof v === 'object') {
    for (const part of Object.values(v)) freeze(part);
    Object.freeze(v);
  }
  return v;
}
function unicode(v: string): void {
  for (const ch of v) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp >= 55296 && cp <= 57343) fail();
  }
}
const evidenceBrand: unique symbol = Symbol('cloudflare-unbound-source-evidence');
export interface CloudflareEvidence {
  readonly [evidenceBrand]: true;
  readonly cloudflareChatModelCount: 18;
  readonly cloudflareModelRowCount: 41;
  readonly cloudflareCredentialRowCount: 0;
  readonly credentialRowCount: 68;
}
const evidenceStates = new WeakMap<
  object,
  { rows: z.infer<typeof chatRow>[]; data: z.infer<typeof evidenceSchema> }
>();
/** Snapshot inventory only. No Cloudflare key/account exists in this source credential inventory. */
export function captureCloudflareEvidence(input: Uint8Array): CloudflareEvidence {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (sha(bytes) !== SOURCE_CLOUDFLARE_EVIDENCE_SHA256) return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(bytes.toString('utf8'))));
    const rows = data.cloudflareModelRows
      .filter((r) => r.modality === 'chat')
      .map((r) => chatRow.parse(r));
    const counts: Record<string, number> = {};
    for (const row of data.cloudflareModelRows) {
      if (row.platform !== 'cloudflare' || row.keyRow !== null || typeof row.modality !== 'string')
        return fail();
      counts[row.modality] = (counts[row.modality] ?? 0) + 1;
    }
    if (
      rows.length !== 18 ||
      new Set(rows.map((r) => r.rowRef)).size !== 18 ||
      new Set(data.credentialRows.map((r) => r.rowRef)).size !== 68 ||
      data.credentialRows.some((r) => r.platform === 'cloudflare') ||
      canonical(counts) !==
        canonical({ chat: 18, embedding: 7, image: 6, audio: 3, decision: 4, transcription: 3 })
    )
      return fail();
    const result: CloudflareEvidence = freeze({
      [evidenceBrand]: true as const,
      cloudflareChatModelCount: 18,
      cloudflareModelRowCount: 41,
      cloudflareCredentialRowCount: 0,
      credentialRowCount: 68,
    });
    evidenceStates.set(result, { rows: freeze(rows), data });
    return result;
  } catch {
    return fail();
  }
}
const byte = z.number().int().min(1).max(16777216),
  text = z.string().min(1).max(1000000);
const profileSchema = z.strictObject({
  version: z.literal('source-cloudflare-nonroutable-text-v1'),
  sourceModelRef: refSchema,
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => Boolean(v.trim()) && v !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: byte,
    maxWireBytes: byte,
    maxHistoryBytes: byte,
    maxMessages: z.number().int().min(1).max(1024),
    maxBlocksPerMessage: z.number().int().min(1).max(64),
    maxTextBytes: byte,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxOutputTokens: z.number().int().min(1).max(1000000),
    maxStopSequences: z.number().int().min(1).max(32),
    maxStopBytes: byte,
    maxResponseBytes: byte,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxOutputBytes: byte,
    maxProjectionBytes: byte,
  }),
});
export type CloudflareNonroutableTextProfileV1 = z.infer<typeof profileSchema>;
const bodySchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.union([
          text,
          z
            .array(z.union([text, z.strictObject({ type: z.literal('text').optional(), text })]))
            .min(1)
            .max(64),
        ]),
      }),
    )
    .min(1)
    .max(1024),
  maxTokens: z.number().int().min(1).max(1000000),
  stream: z.literal(false),
  stop: z.union([text, z.array(text).min(1).max(32)]).optional(),
});
/** Literal metadata deliberately has no concrete path/URL/account field and cannot be an admitted endpoint. */
export interface CloudflareUnknownAccountTargetV1 {
  readonly origin: 'https://api.cloudflare.com';
  readonly pathTemplate: '/client/v4/accounts/{UNKNOWN}/ai/v1/chat/completions';
  readonly accountSegmentState: 'unknown-not-exported';
  readonly authScheme: 'bearer';
  readonly routable: false;
  readonly method: 'POST';
  readonly headerNames: readonly ['Authorization', 'Content-Type'];
}
const target: CloudflareUnknownAccountTargetV1 = freeze({
  origin: 'https://api.cloudflare.com',
  pathTemplate: '/client/v4/accounts/{UNKNOWN}/ai/v1/chat/completions',
  accountSegmentState: 'unknown-not-exported',
  authScheme: 'bearer',
  routable: false,
  method: 'POST',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const requestBrand: unique symbol = Symbol('cloudflare-nonroutable-data-context');
export interface CloudflareNonroutableTextRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof bodySchema>;
  readonly sourceModelRef: CloudflareChatSourceModelRef;
  readonly sourceModelId: string;
  readonly keyBinding: 'unassigned-null-source-key';
  readonly sourceCredentialRelation: 'absent-in-snapshot';
  readonly credentialRowRefs: readonly [];
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly target: CloudflareUnknownAccountTargetV1;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<
  object,
  { profile: CloudflareNonroutableTextProfileV1; model: string; ref: CloudflareChatSourceModelRef }
>();
/** Pure body encoding, never route/key/account approval or an invoker destination. */
export function captureCloudflareNonroutableTextRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): CloudflareNonroutableTextRequest {
  try {
    const source =
      evidence !== null && typeof evidence === 'object' ? evidenceStates.get(evidence) : undefined;
    if (!source) return fail();
    const p = freeze(profileSchema.parse(plain(proposal))),
      b = p.bounds,
      row = source.rows.find((r) => r.rowRef === p.sourceModelRef);
    if (!row?.sourceEnabled) return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > b.maxInputBytes) return fail();
    const body = freeze(bodySchema.parse(raw));
    if (
      body.model !== p.clientModelAlias ||
      body.maxTokens > b.maxOutputTokens ||
      body.messages.length > b.maxMessages ||
      Buffer.byteLength(JSON.stringify(body.messages)) > b.maxHistoryBytes
    )
      return fail();
    unicode(body.model);
    unicode(p.clientModelAlias);
    function checked(value: string): string {
      unicode(value);
      if (Buffer.byteLength(value) > b.maxTextBytes || value.length > b.maxTextCharacters)
        return fail();
      return value;
    }
    const messages = body.messages.map((m) => {
      if (typeof m.content === 'string') return { role: m.role, content: checked(m.content) };
      if (m.content.length > b.maxBlocksPerMessage) return fail();
      let size = 0,
        units = 0;
      const parts: string[] = [];
      for (const block of m.content) {
        const value = checked(typeof block === 'string' ? block : block.text);
        size += Buffer.byteLength(value);
        units += value.length;
        if (size > b.maxTextBytes || units > b.maxTextCharacters) return fail();
        parts.push(value);
      }
      return { role: m.role, content: parts.join('') };
    });
    if (body.stop !== undefined) {
      const stop = typeof body.stop === 'string' ? [body.stop] : body.stop;
      if (stop.length > b.maxStopSequences) return fail();
      let size = 0;
      for (const value of stop) {
        unicode(value);
        size += Buffer.byteLength(value);
      }
      if (!Number.isSafeInteger(size) || size > b.maxStopBytes) return fail();
    }
    const wire = JSON.stringify({
      model: row.sourceModelId,
      messages,
      max_tokens: body.maxTokens,
      ...(body.stop === undefined ? {} : { stop: body.stop }),
    });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const result: CloudflareNonroutableTextRequest = freeze({
      [requestBrand]: true as const,
      body,
      sourceModelRef: p.sourceModelRef,
      sourceModelId: row.sourceModelId,
      keyBinding: 'unassigned-null-source-key',
      sourceCredentialRelation: 'absent-in-snapshot',
      credentialRowRefs: [] as const,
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
          evidence: SOURCE_CLOUDFLARE_EVIDENCE_SHA256,
          credentialRows: [],
        }),
      ),
    });
    requests.set(result, { profile: p, model: row.sourceModelId, ref: p.sourceModelRef });
    return result;
  } catch {
    return fail();
  }
}
export interface CloudflareTextObservation {
  readonly kind: 'cloudflare-nonroutable-text-observation';
  readonly sourceModelRef: CloudflareChatSourceModelRef;
  readonly sourceModelId: string;
  readonly content: string;
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-match';
  readonly finishReason: 'stop' | 'length';
  readonly truncated: boolean;
  readonly routable: false;
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly completion: 'not-established';
  readonly tokenCompliance: 'not-measured';
  readonly providerByteProvenance: 'not-established';
}
function usage(raw: unknown): CloudflareTextObservation['nativeUsage'] {
  if (raw === undefined) return { state: 'absent' };
  if (raw === null) return { state: 'null' };
  const v = object(raw),
    counts: Record<string, number> = {};
  for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    const x = v[key];
    if (x === undefined) continue;
    if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) return fail();
    counts[key] = x;
  }
  return {
    state:
      Object.keys(v).length === 0
        ? 'empty'
        : Object.keys(counts).length === 3
          ? 'reported'
          : 'partial',
    ...(Object.keys(counts).length ? { tokenCounts: counts } : {}),
  };
}
/** Supplied text only; no account, response success acknowledgement, neuron refund or billed accounting. */
export function decodeCloudflareTextResponse(
  capture: unknown,
  input: Uint8Array,
): CloudflareTextObservation {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
    if (!state) return fail();
    const b = state.profile.bounds,
      data = decodeSourceDecisionJson(input, {
        maxResponseBytes: b.maxResponseBytes,
        maxJsonDepth: b.maxJsonDepth,
        maxJsonNodes: b.maxJsonNodes,
      });
    if (data.model !== undefined && data.model !== state.model) return fail();
    for (const k of ['error', 'errors', 'detail'])
      if (data[k] !== undefined && data[k] !== null) return fail();
    for (const k of ['status', 'partial', 'truncated']) if (data[k] !== undefined) return fail();
    if (!Array.isArray(data.choices) || data.choices.length !== 1) return fail();
    const choice = object(data.choices[0]),
      message = object(choice.message),
      content = message.content;
    if (
      Object.keys(choice).some((k) => !['index', 'message', 'finish_reason'].includes(k)) ||
      Object.keys(message).some((k) => !['role', 'content'].includes(k)) ||
      choice.index !== 0 ||
      message.role !== 'assistant' ||
      typeof content !== 'string' ||
      content.length === 0 ||
      Buffer.byteLength(content) > b.maxOutputBytes ||
      typeof choice.finish_reason !== 'string' ||
      !['stop', 'length'].includes(choice.finish_reason)
    )
      return fail();
    unicode(content);
    if (content.trimStart().startsWith('<think>')) return fail();
    const result: CloudflareTextObservation = {
      kind: 'cloudflare-nonroutable-text-observation',
      sourceModelRef: state.ref,
      sourceModelId: state.model,
      content,
      modelIdentity: data.model === undefined ? 'request-bound-not-returned' : 'returned-match',
      finishReason: choice.finish_reason === 'length' ? 'length' : 'stop',
      truncated: choice.finish_reason === 'length',
      routable: false,
      finalInferenceProvider: 'unknown-unapproved',
      usage: 'unknown',
      nativeUsage: usage(data.usage),
      completion: 'not-established',
      tokenCompliance: 'not-measured',
      providerByteProvenance: 'not-established',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
