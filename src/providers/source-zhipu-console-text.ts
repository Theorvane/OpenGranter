// Adapted from MIT FreeLLMAPI cd65d648 zhipu.ts/openai-compat.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';
export const SOURCE_ZHIPU_EVIDENCE_SHA256 =
  '543d04d33e7bf09e569258e2c7db61d054d87bc2b62bcb06815ec1e9044291aa';
const models = {
  'models-23': 'glm-4.5-flash',
  'models-80': 'glm-4.7-flash',
  'models-149': 'glm-4.6v-flash',
} as const;
export type ZhipuSourceModelRef = keyof typeof models;
export type ZhipuConsole = 'domestic' | 'global';
const modelRef = z.enum(['models-23', 'models-80', 'models-149']);
const modelSchema = z.strictObject({
  rowRef: modelRef,
  platform: z.literal('zhipu'),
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
const credentialSchema = z.strictObject({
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
  format: z.literal('source-zhipu-console-evidence-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  moduleSha256: z.strictObject({
    zhipu: z.literal('4b1af85a25293f21d918f0bd29335793d3e8bee3203e00c3fdb249f3a1a1d628'),
    openaiCompat: z.literal('ff4f8cd985d7ebae66fda504efd1600f544af81f2eac8aecbf736ad9d9946b60'),
  }),
  models: z.array(modelSchema).length(3),
  sourceCredentialRecord: z.record(z.string(), z.unknown()),
  credentialRows: z.array(credentialSchema).length(68),
  consoleEvidence: z.strictObject({
    historicalDefault: z.literal('domestic'),
    validationCache: z.literal('not-exported-unknown'),
    actualCredentialConsole: z.literal('unknown'),
  }),
});
export class InvalidZhipuConsoleProtocol extends Error {
  constructor() {
    super('Invalid Zhipu console source protocol');
    this.name = 'InvalidZhipuConsoleProtocol';
  }
}
function fail(): never {
  throw new InvalidZhipuConsoleProtocol();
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
    const p = ch.codePointAt(0);
    if (p !== undefined && p >= 55296 && p <= 57343) fail();
  }
}
const evidenceBrand: unique symbol = Symbol('zhipu-source-console-evidence');
export interface ZhipuEvidence {
  readonly [evidenceBrand]: true;
  readonly modelCount: 3;
  readonly credentialRowCount: 68;
  readonly actualCredentialConsole: 'unknown';
  readonly historicalDefaultConsole: 'domestic';
}
const evidenceStates = new WeakMap<object, z.infer<typeof evidenceSchema>>();
/** Source default/cache metadata is DATA, never this credential's actual console or health verdict. */
export function captureZhipuEvidence(input: Uint8Array): ZhipuEvidence {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (sha(bytes) !== SOURCE_ZHIPU_EVIDENCE_SHA256) return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(bytes.toString('utf8'))));
    if (
      new Set(data.models.map((r) => r.rowRef)).size !== 3 ||
      data.models.some((r) => models[r.rowRef] !== r.sourceModelId) ||
      new Set(data.credentialRows.map((r) => r.rowRef)).size !== 68 ||
      data.credentialRows.find((r) => r.platform === 'zhipu')?.rowRef !== 'credential-row-55' ||
      data.sourceCredentialRecord.rowRef !== 'credential-row-55' ||
      data.sourceCredentialRecord.platform !== 'zhipu' ||
      data.sourceCredentialRecord.destinationEnabled !== false ||
      object(data.sourceCredentialRecord.sourceScope).form !== 'unrestricted-or-unspecified-source'
    )
      return fail();
    const result: ZhipuEvidence = freeze({
      [evidenceBrand]: true as const,
      modelCount: 3,
      credentialRowCount: 68,
      actualCredentialConsole: 'unknown',
      historicalDefaultConsole: 'domestic',
    });
    evidenceStates.set(result, data);
    return result;
  } catch {
    return fail();
  }
}
const byte = z.number().int().min(1).max(16777216),
  text = z.string().min(1).max(1000000);
const profileSchema = z.strictObject({
  version: z.literal('source-zhipu-console-text-v1'),
  sourceModelRef: modelRef,
  console: z.enum(['domestic', 'global']),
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
export type ZhipuConsoleTextProfileV1 = z.infer<typeof profileSchema>;
const bodySchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(z.strictObject({ role: z.enum(['system', 'user', 'assistant']), content: text }))
    .min(1)
    .max(1024),
  maxTokens: z.number().int().min(1).max(1000000),
  stream: z.literal(false),
  stop: z.union([text, z.array(text).min(1).max(32)]).optional(),
});
const origins = { domestic: 'https://open.bigmodel.cn', global: 'https://api.z.ai' } as const;
/** Two static public proposals are not an authenticated console/credential binding or region grant. */
export interface ZhipuUnverifiedConsoleTargetV1 {
  readonly console: ZhipuConsole;
  readonly origin: (typeof origins)[ZhipuConsole];
  readonly path: '/api/paas/v4/chat/completions';
  readonly method: 'POST';
  readonly authScheme: 'bearer';
  readonly headerNames: readonly ['Authorization', 'Content-Type'];
  readonly credentialConsoleBinding: 'unknown';
  readonly routable: false;
}
const requestBrand: unique symbol = Symbol('zhipu-console-text-data');
export interface ZhipuConsoleTextRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof bodySchema>;
  readonly sourceModelRef: ZhipuSourceModelRef;
  readonly sourceModelId: string;
  readonly samePlatformCredentialRowRef: 'credential-row-55';
  readonly keyBinding: 'unassigned-null-source-key';
  readonly sourceScopeForm: 'unrestricted-or-unspecified-source';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly processingRegion: 'unknown-unapproved';
  readonly target: ZhipuUnverifiedConsoleTargetV1;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<
  object,
  { profile: ZhipuConsoleTextProfileV1; model: string; ref: ZhipuSourceModelRef }
>();
/** Caller console selection is an explicit proposal, not source cache inference or admission authority. */
export function captureZhipuConsoleTextRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): ZhipuConsoleTextRequest {
  try {
    const source =
      evidence !== null && typeof evidence === 'object' ? evidenceStates.get(evidence) : undefined;
    if (!source) return fail();
    const p = freeze(profileSchema.parse(plain(proposal))),
      b = p.bounds,
      row = source.models.find((r) => r.rowRef === p.sourceModelRef);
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
    for (const m of body.messages) {
      unicode(m.content);
      if (Buffer.byteLength(m.content) > b.maxTextBytes || m.content.length > b.maxTextCharacters)
        return fail();
    }
    if (body.stop !== undefined) {
      const values = typeof body.stop === 'string' ? [body.stop] : body.stop;
      if (values.length > b.maxStopSequences) return fail();
      let size = 0;
      for (const v of values) {
        unicode(v);
        size += Buffer.byteLength(v);
      }
      if (!Number.isSafeInteger(size) || size > b.maxStopBytes) return fail();
    }
    const target: ZhipuUnverifiedConsoleTargetV1 = freeze({
      console: p.console,
      origin: origins[p.console],
      path: '/api/paas/v4/chat/completions',
      method: 'POST',
      authScheme: 'bearer',
      headerNames: ['Authorization', 'Content-Type'],
      credentialConsoleBinding: 'unknown',
      routable: false,
    } as const);
    const wire = JSON.stringify({
      model: row.sourceModelId,
      messages: body.messages,
      max_tokens: body.maxTokens,
      ...(body.stop === undefined ? {} : { stop: body.stop }),
      stream: false,
    });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const result: ZhipuConsoleTextRequest = freeze({
      [requestBrand]: true as const,
      body,
      sourceModelRef: p.sourceModelRef,
      sourceModelId: row.sourceModelId,
      samePlatformCredentialRowRef: 'credential-row-55',
      keyBinding: 'unassigned-null-source-key',
      sourceScopeForm: 'unrestricted-or-unspecified-source',
      finalInferenceProvider: 'unknown-unapproved',
      processingRegion: 'unknown-unapproved',
      target,
      wire,
      wireDigest: sha(wire),
      requestDigest: sha(canonical(body)),
      profileFingerprint: sha(
        canonical({
          profile: p,
          target,
          row,
          sourceCredentialRecord: source.sourceCredentialRecord,
          sourceConsoleEvidence: source.consoleEvidence,
          evidence: SOURCE_ZHIPU_EVIDENCE_SHA256,
        }),
      ),
    });
    requests.set(result, { profile: p, model: row.sourceModelId, ref: p.sourceModelRef });
    return result;
  } catch {
    return fail();
  }
}
export interface ZhipuConsoleTextObservation {
  readonly kind: 'zhipu-unverified-console-text-observation';
  readonly sourceModelRef: ZhipuSourceModelRef;
  readonly sourceModelId: string;
  readonly proposedConsole: ZhipuConsole;
  readonly credentialConsoleBinding: 'unknown';
  readonly routable: false;
  readonly content: string;
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-match';
  readonly finishReason: 'stop' | 'length';
  readonly truncated: boolean;
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly processingRegion: 'unknown-unapproved';
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly tokenCompliance: 'not-measured';
  readonly completion: 'not-established';
  readonly providerByteProvenance: 'not-established';
}
function usage(input: unknown): ZhipuConsoleTextObservation['nativeUsage'] {
  if (input === undefined) return { state: 'absent' };
  if (input === null) return { state: 'null' };
  const raw = object(input),
    counts: Record<string, number> = {};
  for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return fail();
    counts[key] = value;
  }
  return {
    state:
      Object.keys(raw).length === 0
        ? 'empty'
        : Object.keys(counts).length === 3
          ? 'reported'
          : 'partial',
    ...(Object.keys(counts).length ? { tokenCounts: counts } : {}),
  };
}
/** Parsing never probes/updates key health/cache, retries a console or acknowledges actual accounting. */
export function decodeZhipuConsoleTextResponse(
  capture: unknown,
  input: Uint8Array,
): ZhipuConsoleTextObservation {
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
    for (const key of ['error', 'errors', 'detail'])
      if (data[key] !== undefined && data[key] !== null) return fail();
    for (const key of ['partial', 'status', 'truncated'])
      if (data[key] !== undefined) return fail();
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
    const result: ZhipuConsoleTextObservation = {
      kind: 'zhipu-unverified-console-text-observation',
      sourceModelRef: state.ref,
      sourceModelId: state.model,
      proposedConsole: state.profile.console,
      credentialConsoleBinding: 'unknown',
      routable: false,
      content,
      modelIdentity: data.model === undefined ? 'request-bound-not-returned' : 'returned-match',
      finishReason: choice.finish_reason === 'length' ? 'length' : 'stop',
      truncated: choice.finish_reason === 'length',
      finalInferenceProvider: 'unknown-unapproved',
      processingRegion: 'unknown-unapproved',
      usage: 'unknown',
      nativeUsage: usage(data.usage),
      tokenCompliance: 'not-measured',
      completion: 'not-established',
      providerByteProvenance: 'not-established',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
