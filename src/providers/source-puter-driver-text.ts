// Adapted from MIT FreeLLMAPI cd65d648 providers/puter.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';

export const SOURCE_PUTER_EVIDENCE_SHA256 =
  '2ff52467657b1ebed125ce592c38d3bfc675bd6e6399f45c85ba0dfd100ea89d';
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
  format: z.literal('source-puter-static-wire-proposals-v1'),
  sourceBuild: z.literal('cd65d6485788dfc7828f06c1147cdea207b28322'),
  providerModuleSha256: z.literal(
    '04b668288b268e515676decd3396625b832bcaa46e8b7d209328dbc24c060c76',
  ),
  sourceMatrixSha256: z.literal('9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a'),
  familyInventorySha256: z.literal(
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  ),
  sourceCatalogModelRefs: z.array(z.never()).length(0),
  staticWireMap: z.record(z.string(), z.string().min(1)),
  credentialRows: z.array(credentialSchema).length(68),
});
export class InvalidPuterProtocol extends Error {
  constructor() {
    super('Invalid Puter source protocol');
    this.name = 'InvalidPuterProtocol';
  }
}
function fail(): never {
  throw new InvalidPuterProtocol();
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
const evidenceBrand: unique symbol = Symbol('puter-source-proposals');
export interface PuterEvidence {
  readonly [evidenceBrand]: true;
  readonly staticWireAliasCount: 41;
  readonly sourceCatalogModelCount: 0;
  readonly credentialRowCount: 68;
}
const sourceStates = new WeakMap<object, z.infer<typeof evidenceSchema>>();
/** Static wire DATA only. An empty catalog never mints signed catalog, key or routing authority. */
export function capturePuterEvidence(input: Uint8Array): PuterEvidence {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength > 1048576) return fail();
    const bytes = Buffer.from(input);
    if (sha(bytes) !== SOURCE_PUTER_EVIDENCE_SHA256) return fail();
    const data = freeze(evidenceSchema.parse(JSON.parse(bytes.toString('utf8'))));
    if (
      Object.keys(data.staticWireMap).length !== 41 ||
      new Set(data.credentialRows.map((r) => r.rowRef)).size !== 68 ||
      data.credentialRows.find((r) => r.platform === 'puter')?.rowRef !== 'credential-row-62'
    )
      return fail();
    const result: PuterEvidence = freeze({
      [evidenceBrand]: true as const,
      staticWireAliasCount: 41,
      sourceCatalogModelCount: 0,
      credentialRowCount: 68,
    });
    sourceStates.set(result, data);
    return result;
  } catch {
    return fail();
  }
}
const byte = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-puter-driver-text-v1'),
  staticSourceAlias: z.string().min(1).max(512),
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
    maxContentBlocks: z.number().int().min(1).max(64),
    maxOutputBytes: byte,
    maxProjectionBytes: byte,
  }),
});
export type PuterTextProfileV1 = z.infer<typeof profileSchema>;
const text = z.string().min(1).max(1000000);
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(z.strictObject({ role: z.enum(['system', 'user', 'assistant']), content: text }))
    .min(1)
    .max(1024),
  maxTokens: z.number().int().min(1).max(1000000),
  stream: z.literal(false),
  stop: z.union([text, z.array(text).min(1).max(32)]).optional(),
});
const target = freeze({
  origin: 'https://api.puter.com',
  path: '/drivers/call',
  method: 'POST',
  authScheme: 'bearer-header-name-only',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const captureBrand: unique symbol = Symbol('puter-text-data-context');
export interface PuterTextRequest {
  readonly [captureBrand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly staticSourceAlias: string;
  readonly sourceWireModel: string;
  readonly sourceCatalogBinding: 'absent-in-snapshot';
  readonly keyBinding: 'unassigned-no-source-model-row';
  readonly samePlatformCredentialRowRef: 'credential-row-62';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const states = new WeakMap<object, { profile: PuterTextProfileV1; wireModel: string }>();
/** Proposed bounded source wire only. Header names/private identities/digests never authenticate admission. */
export function capturePuterTextRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): PuterTextRequest {
  try {
    const source =
      evidence !== null && typeof evidence === 'object' ? sourceStates.get(evidence) : undefined;
    if (!source) return fail();
    const p = freeze(profileSchema.parse(plain(proposal))),
      b = p.bounds;
    if (!Object.hasOwn(source.staticWireMap, p.staticSourceAlias)) return fail();
    const wireModel = source.staticWireMap[p.staticSourceAlias];
    if (!wireModel) return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > b.maxInputBytes) return fail();
    const body = freeze(requestSchema.parse(raw));
    if (
      body.model !== p.clientModelAlias ||
      body.maxTokens > b.maxOutputTokens ||
      body.messages.length > b.maxMessages ||
      Buffer.byteLength(JSON.stringify(body.messages)) > b.maxHistoryBytes
    )
      return fail();
    unicode(body.model);
    unicode(p.clientModelAlias);
    for (const message of body.messages) {
      unicode(message.content);
      if (
        Buffer.byteLength(message.content) > b.maxTextBytes ||
        message.content.length > b.maxTextCharacters
      )
        return fail();
    }
    if (body.stop !== undefined) {
      const stops = typeof body.stop === 'string' ? [body.stop] : body.stop;
      let n = 0;
      if (stops.length > b.maxStopSequences) return fail();
      for (const stop of stops) {
        unicode(stop);
        n += Buffer.byteLength(stop);
      }
      if (!Number.isSafeInteger(n) || n > b.maxStopBytes) return fail();
    }
    const wire = JSON.stringify({
      interface: 'puter-chat-completion',
      driver: 'ai-chat',
      method: 'complete',
      args: {
        model: wireModel,
        messages: body.messages,
        stream: false,
        normalize: true,
        refusalFallback: false,
        max_tokens: body.maxTokens,
        ...(body.stop === undefined ? {} : { stop: body.stop }),
      },
    });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const result: PuterTextRequest = freeze({
      [captureBrand]: true as const,
      body,
      staticSourceAlias: p.staticSourceAlias,
      sourceWireModel: wireModel,
      sourceCatalogBinding: 'absent-in-snapshot',
      keyBinding: 'unassigned-no-source-model-row',
      samePlatformCredentialRowRef: 'credential-row-62',
      finalInferenceProvider: 'unknown-unapproved',
      target,
      wire,
      wireDigest: sha(wire),
      requestDigest: sha(canonical(body)),
      profileFingerprint: sha(
        canonical({
          profile: p,
          target,
          wireModel,
          evidence: SOURCE_PUTER_EVIDENCE_SHA256,
          catalogModelRefs: [],
          credentialRelationship: 'credential-row-62',
        }),
      ),
    });
    states.set(result, { profile: p, wireModel });
    return result;
  } catch {
    return fail();
  }
}
export interface PuterTextResponse {
  readonly kind: 'puter-text-observation';
  readonly content: string;
  readonly envelope: 'root' | 'result';
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-wire-match';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly finishReason: 'unknown' | 'stop' | 'length';
  readonly nativeFinishState: 'absent' | 'null' | 'reported';
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly tokenCounts?: Readonly<Record<string, number>>;
  };
  readonly completion: 'not-established';
  readonly quality: 'not-measured';
  readonly tokenCompliance: 'not-measured';
  readonly providerByteProvenance: 'not-established';
}
function rejectControls(v: Record<string, unknown>): void {
  for (const key of ['error', 'errors', 'detail'])
    if (v[key] !== undefined && v[key] !== null) fail();
  for (const key of [
    'partial',
    'status',
    'refusal_fallback',
    'refusalFallbackModel',
    'fallbackModel',
  ])
    if (v[key] !== undefined) fail();
  if (v.usageDetails !== undefined && v.usageDetails !== null) {
    const details = object(v.usageDetails);
    if (details.fallbackModel !== undefined && details.fallbackModel !== null) fail();
  }
}
function usage(v: unknown): PuterTextResponse['nativeUsage'] {
  if (v === undefined) return { state: 'absent' };
  if (v === null) return { state: 'null' };
  const raw = object(v),
    counts: Record<string, number> = {};
  for (const k of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    const x = raw[k];
    if (x === undefined) continue;
    if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) return fail();
    counts[k] = x;
  }
  return {
    state:
      Object.keys(raw).length === 0
        ? 'empty'
        : counts.prompt_tokens !== undefined && counts.completion_tokens !== undefined
          ? 'reported'
          : 'partial',
    ...(Object.keys(counts).length ? { tokenCounts: counts } : {}),
  };
}
/** Supplied native observation only; source defaults and fallback coercions confer no execution/accounting proof. */
export function decodePuterTextResponse(capture: unknown, input: Uint8Array): PuterTextResponse {
  try {
    const state = capture !== null && typeof capture === 'object' ? states.get(capture) : undefined;
    if (!state) return fail();
    const b = state.profile.bounds,
      root = decodeSourceDecisionJson(input, {
        maxResponseBytes: b.maxResponseBytes,
        maxJsonDepth: b.maxJsonDepth,
        maxJsonNodes: b.maxJsonNodes,
      });
    rejectControls(root);
    let selected = root,
      envelope: PuterTextResponse['envelope'] = 'root';
    if (Object.hasOwn(root, 'result')) {
      if (
        ['message', 'finish_reason', 'usage', 'usageDetails', 'model'].some((k) =>
          Object.hasOwn(root, k),
        )
      )
        return fail();
      selected = object(root.result);
      envelope = 'result';
      rejectControls(selected);
    }
    if (selected.model !== undefined && selected.model !== state.wireModel) return fail();
    const message = object(selected.message);
    if (Object.keys(message).some((k) => k !== 'content')) return fail();
    const raw = message.content;
    let content: string;
    if (typeof raw === 'string') content = raw;
    else if (Array.isArray(raw) && raw.length > 0 && raw.length <= b.maxContentBlocks) {
      let size = 0;
      const parts: string[] = [];
      for (const block of raw) {
        const part = object(block);
        if (
          Object.keys(part).length !== 1 ||
          typeof part.text !== 'string' ||
          part.text.length === 0
        )
          return fail();
        unicode(part.text);
        size += Buffer.byteLength(part.text);
        if (size > b.maxOutputBytes) return fail();
        parts.push(part.text);
      }
      content = parts.join('');
    } else return fail();
    unicode(content);
    if (!content.trim() || Buffer.byteLength(content) > b.maxOutputBytes) return fail();
    const finish = selected.finish_reason;
    if (
      finish !== undefined &&
      finish !== null &&
      (typeof finish !== 'string' || !['stop', 'length'].includes(finish))
    )
      return fail();
    const result: PuterTextResponse = {
      kind: 'puter-text-observation',
      content,
      envelope,
      modelIdentity:
        selected.model === undefined ? 'request-bound-not-returned' : 'returned-wire-match',
      finalInferenceProvider: 'unknown-unapproved',
      finishReason: finish === 'stop' ? 'stop' : finish === 'length' ? 'length' : 'unknown',
      nativeFinishState: finish === undefined ? 'absent' : finish === null ? 'null' : 'reported',
      usage: 'unknown',
      nativeUsage: usage(selected.usage),
      completion: 'not-established',
      quality: 'not-measured',
      tokenCompliance: 'not-measured',
      providerByteProvenance: 'not-established',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
