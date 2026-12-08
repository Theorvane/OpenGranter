// Adapted from MIT FreeLLMAPI cd65d648 providers/moondream.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';

export const SOURCE_MOONDREAM_EVIDENCE_SHA256 =
  'e5326fead226e6b42543d32132adb53e3fca3714ff810e10b158783ad956e78b';
const models = { 'models-438': 'moondream3.1-9B-A2B', 'models-439': 'moondream3-preview' } as const;
export type MoondreamSourceModelRef = keyof typeof models;
export type MoondreamSamePlatformCredentialRowRef = 'credential-row-17';
const modelSchema = z.strictObject({
  rowRef: z.enum(['models-438', 'models-439']),
  platform: z.literal('moondream'),
  sourceModelId: z.string(),
  sourceAliasStatus: z.string(),
  sourceEnabled: z.boolean(),
  keyRow: z.null(),
  endpointScope: z.literal(''),
  endpointScopeSource: z.literal('database-empty-string'),
  modality: z.literal('chat'),
  declaredTools: z.literal(false),
  declaredVision: z.literal(true),
  priority: z.number().nullable(),
  fallback: z.array(z.strictObject({ priority: z.number().int(), enabled: z.boolean() })),
  profileOrder: z.array(
    z.strictObject({ profileRef: z.string(), priority: z.number().int(), enabled: z.boolean() }),
  ),
});
const evidenceSchema = z.strictObject({
  format: z.literal('source-moondream-evidence-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  providerModuleSha256: z.literal(
    'ca9c5f2907725ba5a97ff9c6169400f04851a46176cfd018f9e36eabb5955f3a',
  ),
  models: z.array(modelSchema).length(2),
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
});
type EvidenceData = z.infer<typeof evidenceSchema>;
export class InvalidMoondreamProtocol extends Error {
  constructor() {
    super('Invalid Moondream source protocol');
    this.name = 'InvalidMoondreamProtocol';
  }
}
function fail(): never {
  throw new InvalidMoondreamProtocol();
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
const evidenceBrand: unique symbol = Symbol('source-moondream-evidence-data');
export interface MoondreamEvidence {
  readonly [evidenceBrand]: true;
  readonly modelCount: 2;
  readonly credentialRowCount: 68;
}
const evidenceStates = new WeakMap<object, EvidenceData>();
/** Source inventory DATA, not current model availability, key selection or permission. */
export function captureMoondreamEvidence(input: Uint8Array): MoondreamEvidence {
  try {
    if (
      !(input instanceof Uint8Array) ||
      input.byteLength > 1048576 ||
      sha(input) !== SOURCE_MOONDREAM_EVIDENCE_SHA256
    )
      return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(Buffer.from(input).toString('utf8'))));
    if (
      new Set(data.models.map((row) => row.rowRef)).size !== 2 ||
      new Set(data.credentialRows.map((row) => row.rowRef)).size !== 68 ||
      data.models.some((row) => row.sourceModelId !== models[row.rowRef]) ||
      data.credentialRows.find((row) => row.platform === 'moondream')?.rowRef !==
        'credential-row-17'
    )
      return fail();
    const result: MoondreamEvidence = freeze({
      [evidenceBrand]: true as const,
      modelCount: 2,
      credentialRowCount: 68,
    });
    evidenceStates.set(result, data);
    return result;
  } catch {
    return fail();
  }
}
const byteBound = z.number().int().min(1).max(16777216);
const commonBounds = z.strictObject({
  maxInputBytes: byteBound,
  maxWireBytes: byteBound,
  maxHistoryBytes: byteBound,
  maxMessages: z.number().int().min(1).max(1024),
  maxBlocksPerMessage: z.number().int().min(1).max(64),
  maxTextBytes: byteBound,
  maxTextCharacters: z.number().int().min(1).max(1000000),
  maxOutputTokens: z.number().int().min(1).max(1000000),
  maxResponseBytes: byteBound,
  maxJsonDepth: z.number().int().min(1).max(64),
  maxJsonNodes: z.number().int().min(1).max(20000),
  maxOutputBytes: byteBound,
  maxProjectionBytes: byteBound,
});
const commonProfile = {
  sourceModelRef: z.enum(['models-438', 'models-439']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => Boolean(v.trim()) && v !== 'auto'),
};
const profileSchema = z.discriminatedUnion('version', [
  z.strictObject({
    ...commonProfile,
    version: z.literal('source-moondream-text-v1'),
    bounds: commonBounds,
  }),
  z.strictObject({
    ...commonProfile,
    version: z.literal('source-moondream-inline-image-data-v1'),
    bounds: commonBounds.extend({
      maxImageEncodedBytes: byteBound,
      maxImageDecodedBytes: byteBound,
    }),
  }),
]);
export type MoondreamProfileV1 = z.infer<typeof profileSchema>;
const text = z.string().min(1).max(1000000);
const blockSchema = z.union([
  text,
  z.strictObject({ type: z.literal('text'), text }),
  z.strictObject({
    type: z.literal('image_url'),
    image_url: z.strictObject({ url: z.string().min(1).max(16777216) }),
  }),
]);
const inputSchema = z.strictObject({
  model: z.string().min(1).max(512),
  maxTokens: z.number().int().min(1).max(1000000),
  stream: z.literal(false),
  reasoningEffort: z.literal('none'),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.union([text, z.array(blockSchema).min(1).max(64)]),
      }),
    )
    .min(1)
    .max(1024),
});
export type MoondreamImageValidationEvidence =
  | { readonly state: 'not-present' }
  | {
      readonly state: 'not-validated';
      readonly bytesProvided: true;
      readonly declaredMime: 'image/png';
      readonly encodedBytes: number;
      readonly decodedBytes: number;
    };
const target = freeze({
  origin: 'https://api.moondream.ai',
  path: '/v1/chat/completions',
  method: 'POST',
  authScheme: 'bearer-header-names-only',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const requestBrand: unique symbol = Symbol('source-moondream-request-data');
export interface MoondreamRequest {
  readonly [requestBrand]: true;
  readonly body: z.infer<typeof inputSchema>;
  readonly sourceModelRef: MoondreamSourceModelRef;
  readonly sourceModelId: string;
  readonly samePlatformCredentialRowRef: MoondreamSamePlatformCredentialRowRef;
  readonly keyBinding: 'unassigned-null-source-key';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly capabilityProposal: 'nonstream-text' | 'nonstream-one-inline-image-data';
  readonly imageValidationEvidence: MoondreamImageValidationEvidence;
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requestStates = new WeakMap<
  object,
  {
    profile: MoondreamProfileV1;
    model: string;
    sourceModelRef: MoondreamSourceModelRef;
    image: MoondreamImageValidationEvidence;
  }
>();
function opaqueImage(url: string, p: MoondreamProfileV1): MoondreamImageValidationEvidence {
  if (
    p.version !== 'source-moondream-inline-image-data-v1' ||
    Buffer.byteLength(url) > p.bounds.maxImageEncodedBytes
  )
    return fail();
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(url),
    encoded = match?.[1];
  if (!encoded || encoded.length % 4 !== 0) return fail();
  const expected =
    (encoded.length / 4) * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
  if (!Number.isSafeInteger(expected) || expected < 1 || expected > p.bounds.maxImageDecodedBytes)
    return fail();
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length !== expected || bytes.toString('base64') !== encoded) return fail();
  // Deliberately opaque: no PNG signature/chunk/raster/dimension or quality inference.
  return {
    state: 'not-validated',
    bytesProvided: true,
    declaredMime: 'image/png',
    encodedBytes: Buffer.byteLength(url),
    decodedBytes: bytes.length,
  };
}
/** Pure source protocol capture. Profiles/capability proposals are DATA, not permission or cost bounds. */
export function captureMoondreamRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): MoondreamRequest {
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
    let images = 0;
    let image: MoondreamImageValidationEvidence = { state: 'not-present' };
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
      const content = message.content.map((block) => {
        if (typeof block === 'string') return { type: 'text' as const, text: checkText(block) };
        if (block.type === 'text') return { type: 'text' as const, text: checkText(block.text) };
        if (message.role !== 'user' || ++images > 1) return fail();
        image = opaqueImage(block.image_url.url, p);
        return { type: 'image_url' as const, image_url: { url: block.image_url.url } };
      });
      return { role: message.role, content };
    });
    if (p.version === 'source-moondream-inline-image-data-v1' && images !== 1) return fail();
    const wire = JSON.stringify({
      model: row.sourceModelId,
      messages,
      stream: false,
      max_completion_tokens: body.maxTokens,
      reasoning: false,
    });
    if (Buffer.byteLength(wire) > p.bounds.maxWireBytes) return fail();
    const result: MoondreamRequest = freeze({
      [requestBrand]: true as const,
      body,
      sourceModelRef: p.sourceModelRef,
      sourceModelId: row.sourceModelId,
      samePlatformCredentialRowRef: 'credential-row-17',
      keyBinding: 'unassigned-null-source-key',
      finalInferenceProvider: 'unknown-unapproved',
      capabilityProposal:
        p.version === 'source-moondream-text-v1'
          ? 'nonstream-text'
          : 'nonstream-one-inline-image-data',
      imageValidationEvidence: image,
      target,
      wire,
      wireDigest: sha(wire),
      requestDigest: sha(canonical(body)),
      profileFingerprint: sha(
        canonical({
          profile: p,
          row,
          target,
          credentialRowRef: 'credential-row-17',
          evidence: SOURCE_MOONDREAM_EVIDENCE_SHA256,
        }),
      ),
    });
    requestStates.set(result, {
      profile: p,
      model: row.sourceModelId,
      sourceModelRef: p.sourceModelRef,
      image: freeze(image),
    });
    return result;
  } catch {
    return fail();
  }
}
export interface MoondreamResponse {
  readonly kind: 'moondream-text-observation';
  readonly sourceModelRef: MoondreamSourceModelRef;
  readonly sourceModelId: string;
  readonly content: string;
  readonly finishReason: 'stop' | 'length';
  readonly truncated: boolean;
  readonly imageValidationEvidence: MoondreamImageValidationEvidence;
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly tokenCompliance: 'not-measured';
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly visionTaskExecution: 'not-established';
  readonly providerByteProvenance: 'not-established';
  readonly finalInferenceProvider: 'unknown-unapproved';
}
function usage(body: Record<string, unknown>): MoondreamResponse['nativeUsage'] {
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
/** Supplied text observation, not evidence that a provider executed vision or settled a bill. */
export function decodeMoondreamResponse(capture: unknown, input: Uint8Array): MoondreamResponse {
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
      (content.length === 0 && choice.finish_reason === 'stop') ||
      Buffer.byteLength(content) > b.maxOutputBytes
    )
      return fail();
    unicode(content);
    const result: MoondreamResponse = {
      kind: 'moondream-text-observation',
      sourceModelRef: state.sourceModelRef,
      sourceModelId: state.model,
      content,
      finishReason: choice.finish_reason === 'length' ? 'length' : 'stop',
      truncated: choice.finish_reason === 'length',
      imageValidationEvidence: state.image,
      usage: 'unknown',
      nativeUsage: usage(body),
      tokenCompliance: 'not-measured',
      quality: 'not-measured',
      completion: 'not-established',
      visionTaskExecution: 'not-established',
      providerByteProvenance: 'not-established',
      finalInferenceProvider: 'unknown-unapproved',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
