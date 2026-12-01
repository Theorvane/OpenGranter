// Adapted from MIT FreeLLMAPI cd65d648 services/decision.ts (sanitized export).
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-decision-choice-noul-v1'),
  sourceId: z.enum(['53', '54', '55', '56']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxWireBytes: byteBound,
    maxResponseBytes: byteBound,
    maxProjectionBytes: byteBound,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxQuestions: z.number().int().min(1).max(64),
    maxIdentifierBytes: byteBound,
    maxIdentifierCharacters: z.number().int().min(1).max(100),
    maxLabels: z.number().int().min(1).max(64),
    maxLabelBytes: byteBound,
    maxLabelCharacters: z.number().int().min(1).max(1000),
    maxStateBytes: byteBound,
    maxInstructionsBytes: byteBound,
    maxCriteriaBytes: byteBound,
    maxModelVersionBytes: byteBound,
  }),
});
export type SourceDecisionProfileV1 = z.infer<typeof profileSchema>;
const present = z.unknown().refine((v) => v !== undefined && v !== null && v !== '');
const questionSchema = z.strictObject({
  type: z.enum(['choice', 'noul']),
  instructions: present,
  criteria: z.unknown().optional(),
});
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  state: present,
  questions: z.record(z.string().min(1).max(100), questionSchema),
});
const specs = {
  '53': {
    platform: 'halx',
    model: 'THX-01',
    origin: 'https://api.hal-x.ai',
    path: '/v1/systemone',
  },
  '54': {
    platform: 'aisense',
    model: 'clef',
    origin: 'https://aisenseapi.com',
    path: '/services/v1/decide',
  },
  '55': {
    platform: 'aisense',
    model: 'nimble',
    origin: 'https://aisenseapi.com',
    path: '/services/v1/decide',
  },
  '56': {
    platform: 'aisense',
    model: 'tev1',
    origin: 'https://aisenseapi.com',
    path: '/services/v1/decide',
  },
} as const;
export class InvalidSourceDecisionProtocol extends Error {
  constructor() {
    super('Invalid source decision protocol');
    this.name = 'InvalidSourceDecisionProtocol';
  }
}
function fail(): never {
  throw new InvalidSourceDecisionProtocol();
}
function object(v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail();
  return v as Record<string, unknown>;
}
function plain(v: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(v)));
}
function freeze<T>(v: T): T {
  if (v !== null && typeof v === 'object') {
    for (const part of Object.values(v)) freeze(part);
    Object.freeze(v);
  }
  return v;
}
function hash(v: unknown): string {
  return createHash('sha256').update(canonical(v)).digest('hex');
}
function unicode(v: string): string {
  for (const ch of v) {
    const point = ch.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) return fail();
  }
  return v;
}
function bytes(v: unknown): number {
  return Buffer.byteLength(JSON.stringify(v));
}
function shape(
  v: unknown,
  depth: number,
  budget: { nodes: number },
  b: SourceDecisionProfileV1['bounds'],
): void {
  if (++budget.nodes > b.maxJsonNodes || depth > b.maxJsonDepth) fail();
  if (typeof v === 'string') unicode(v);
  if (typeof v === 'number' && !Number.isFinite(v)) fail();
  if (v !== null && typeof v === 'object') {
    for (const [key, part] of Object.entries(v)) {
      unicode(key);
      if (++budget.nodes > b.maxJsonNodes) fail();
      shape(part, depth + 1, budget, b);
    }
  }
}
/** Bounded JSON lexer preserves duplicate decoded member detection before object normalization. */
function nativeJson(
  text: string,
  b: Pick<SourceDecisionProfileV1['bounds'], 'maxJsonDepth' | 'maxJsonNodes'>,
): Record<string, unknown> {
  let at = 0,
    nodes = 0;
  function space() {
    while ([' ', '\t', '\r', '\n'].includes(text[at] ?? '!')) at++;
  }
  function string(): string {
    if (text[at] !== '"') return fail();
    const start = at++;
    while (at < text.length) {
      const ch = text[at++];
      if (ch === '\\') {
        at++;
        continue;
      }
      if (ch === '"') return unicode(JSON.parse(text.slice(start, at)) as string);
    }
    return fail();
  }
  function value(depth: number): unknown {
    if (++nodes > b.maxJsonNodes || depth > b.maxJsonDepth) return fail();
    space();
    const ch = text[at];
    if (ch === '"') return string();
    if (ch === '{') {
      at++;
      space();
      const result: Record<string, unknown> = Object.create(null),
        keys = new Set<string>();
      if (text[at] === '}') {
        at++;
        return result;
      }
      while (true) {
        space();
        const key = string();
        if (keys.has(key) || ++nodes > b.maxJsonNodes) return fail();
        keys.add(key);
        space();
        if (text[at++] !== ':') return fail();
        result[key] = value(depth + 1);
        space();
        const next = text[at++];
        if (next === '}') return result;
        if (next !== ',') return fail();
      }
    }
    if (ch === '[') {
      at++;
      space();
      const parts: unknown[] = [];
      if (text[at] === ']') {
        at++;
        return parts;
      }
      while (true) {
        parts.push(value(depth + 1));
        space();
        const next = text[at++];
        if (next === ']') return parts;
        if (next !== ',') return fail();
      }
    }
    for (const [literal, result] of [
      ['true', true],
      ['false', false],
      ['null', null],
    ] as const) {
      if (text.startsWith(literal, at)) {
        at += literal.length;
        return result;
      }
    }
    const match = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/uy;
    match.lastIndex = at;
    const token = match.exec(text);
    if (!token) return fail();
    at = match.lastIndex;
    const number = Number(token[0]);
    if (!Number.isFinite(number)) return fail();
    return number;
  }
  const result = value(0);
  space();
  if (at !== text.length) return fail();
  return object(result);
}
const jsonLimitsSchema = profileSchema.shape.bounds.pick({
  maxResponseBytes: true,
  maxJsonDepth: true,
  maxJsonNodes: true,
});
/** Raw duplicate-aware bounded JSON data only, not model/schema/approval validation. */
export function decodeSourceDecisionJson(
  input: Uint8Array,
  proposal: unknown,
): Readonly<Record<string, unknown>> {
  try {
    const limits = jsonLimitsSchema.parse(plain(proposal));
    if (!(input instanceof Uint8Array) || input.byteLength > limits.maxResponseBytes) return fail();
    return freeze(
      nativeJson(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input)), limits),
    );
  } catch {
    return fail();
  }
}
function only(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some((key) => !keys.includes(key))) fail();
}
const brand: unique symbol = Symbol('source-decision-request');
export interface SourceDecisionRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly sourceModelId: string;
  readonly sourcePlatform: 'halx' | 'aisense';
  readonly target: {
    readonly origin: string;
    readonly path: string;
    readonly method: 'POST';
    readonly authScheme: 'none-in-source-protocol';
    readonly headerNames: readonly ['Content-Type'];
  };
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const captures = new WeakMap<
  object,
  {
    profile: SourceDecisionProfileV1;
    request: z.infer<typeof requestSchema>;
    spec: (typeof specs)[keyof typeof specs];
  }
>();
/** Anonymous source wire metadata is not permission; these hashes never authenticate approval/HMAC. */
export function captureSourceDecisionRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): SourceDecisionRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      spec = specs[profile.sourceId],
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId),
      b = profile.bounds;
    if (
      row.modality !== 'decision' ||
      row.platform !== spec.platform ||
      row.model_id !== spec.model ||
      row.enabled !== 1
    )
      return fail();
    const raw = plain(input);
    if (bytes(raw) > b.maxInputBytes) return fail();
    shape(raw, 0, { nodes: 0 }, b);
    const request = freeze(requestSchema.parse(raw));
    if (
      request.model !== profile.clientModelAlias ||
      Object.keys(request.questions).length < 1 ||
      Object.keys(request.questions).length > b.maxQuestions ||
      bytes(request.state) > b.maxStateBytes
    )
      return fail();
    unicode(profile.clientModelAlias);
    if (Object.keys(request.questions).length !== Object.keys(object(object(raw).questions)).length)
      return fail();
    for (const [id, q] of Object.entries(request.questions)) {
      if (
        Buffer.byteLength(id) > b.maxIdentifierBytes ||
        id.length > b.maxIdentifierCharacters ||
        bytes(q.instructions) > b.maxInstructionsBytes
      )
        return fail();
      if (q.criteria !== undefined && bytes(q.criteria) > b.maxCriteriaBytes) return fail();
      if (q.type === 'choice') {
        const criteria = object(q.criteria),
          labels = Object.keys(criteria);
        if (
          labels.length < 1 ||
          labels.length > b.maxLabels ||
          labels.some(
            (label) =>
              !label ||
              Buffer.byteLength(label) > b.maxLabelBytes ||
              label.length > b.maxLabelCharacters,
          )
        )
          return fail();
      }
    }
    const target = freeze({
      origin: spec.origin,
      path: spec.path,
      method: 'POST',
      authScheme: 'none-in-source-protocol',
      headerNames: ['Content-Type'],
    } as const);
    const questions =
      spec.platform === 'halx'
        ? Object.fromEntries(
            Object.entries(request.questions).map(([id, q]) => [
              id,
              {
                type: q.type,
                question:
                  typeof q.instructions === 'string'
                    ? q.instructions
                    : JSON.stringify(q.instructions),
                ...(q.criteria === undefined ? {} : { criteria: q.criteria }),
              },
            ]),
          )
        : request.questions;
    const state =
      spec.platform === 'halx'
        ? typeof request.state === 'string'
          ? request.state
          : JSON.stringify(request.state)
        : request.state && typeof request.state === 'object' && !Array.isArray(request.state)
          ? request.state
          : { message: request.state };
    const wire = JSON.stringify({ model: spec.model, state, questions });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const capture = freeze({
      [brand]: true as const,
      body: request,
      sourceModelId: spec.model,
      sourcePlatform: spec.platform,
      target,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(request),
      profileFingerprint: hash({
        profile,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        decisionExportSha256: 'b370b36f4a1be6954df095b31769bae70cda83b3ce3b500d7a01cd1aa9c31a10',
        decisionOriginalSha256Producer:
          'c09bf36672b29b55e90349caeae100212060dd76274963d94db6e554c9b83956',
        proxyExportSha256: 'f69f8e977ffcb3a8582868b51a8f047292e1d5372f5321a9dd12dd66c7b76f94',
      }),
    });
    captures.set(capture, { profile, request, spec });
    return capture;
  } catch {
    return fail();
  }
}
export interface DecisionConfidenceObservation {
  readonly state: 'absent' | 'null' | 'reported';
  readonly value?: number;
}
export interface SourceDecisionAnswer {
  readonly type: 'choice' | 'noul';
  readonly value: string | number;
  readonly confidence: DecisionConfidenceObservation;
}
export interface DecisionUsageObservation {
  readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly monetaryCost: 'unknown';
}
export interface SourceDecisionResponse {
  readonly model: string;
  readonly sourceModelId: string;
  readonly sourcePlatform: 'halx' | 'aisense';
  readonly answers: Readonly<Record<string, SourceDecisionAnswer>>;
  readonly usage: DecisionUsageObservation;
  readonly modelVersion: {
    readonly state: 'absent' | 'null' | 'reported';
    readonly value?: string;
  };
  readonly calibration: 'unknown';
  readonly authority: 'non-authoritative-model-judgment';
}
function probability(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return fail();
  return v;
}
function confidence(raw: Record<string, unknown>): DecisionConfidenceObservation {
  if (raw.confidence === undefined) return { state: 'absent' };
  if (raw.confidence === null) return { state: 'null' };
  return { state: 'reported', value: probability(raw.confidence) };
}
function usage(raw: Record<string, unknown>): DecisionUsageObservation {
  if (raw.usage === undefined) return { state: 'absent', monetaryCost: 'unknown' };
  if (raw.usage === null) return { state: 'null', monetaryCost: 'unknown' };
  const value = object(raw.usage);
  only(value, ['input_tokens', 'output_tokens']);
  for (const count of Object.values(value))
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return fail();
  const input = value.input_tokens as number | undefined,
    output = value.output_tokens as number | undefined;
  return {
    state:
      input === undefined && output === undefined
        ? 'empty'
        : input !== undefined && output !== undefined
          ? 'reported'
          : 'partial',
    ...(input === undefined ? {} : { inputTokens: input }),
    ...(output === undefined ? {} : { outputTokens: output }),
    monetaryCost: 'unknown',
  };
}
/** Native judgment observations are never IAM, health, admission, billed settlement or safe-action authority. */
export function decodeSourceDecisionResponse(
  capture: unknown,
  input: Uint8Array,
): SourceDecisionResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? captures.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const b = state.profile.bounds,
      data = decodeSourceDecisionJson(input, {
        maxResponseBytes: b.maxResponseBytes,
        maxJsonDepth: b.maxJsonDepth,
        maxJsonNodes: b.maxJsonNodes,
      });
    only(data, ['model', 'answers', 'usage', 'model_version', 'error', 'errors']);
    if (
      data.model !== state.spec.model ||
      (data.error !== undefined && data.error !== null) ||
      (data.errors !== undefined && data.errors !== null)
    )
      return fail();
    const native = object(data.answers),
      ids = Object.keys(state.request.questions);
    if (
      Object.keys(native).length !== ids.length ||
      Object.keys(native).some((id) => !Object.hasOwn(state.request.questions, id))
    )
      return fail();
    const answers: Record<string, SourceDecisionAnswer> = Object.create(null);
    for (const id of ids) {
      const q = state.request.questions[id];
      if (!q) return fail();
      const answer = object(native[id]);
      only(
        answer,
        q.type === 'choice' ? ['type', 'choice', 'confidence'] : ['type', 'noul', 'confidence'],
      );
      if (answer.type !== q.type) return fail();
      let value: string | number;
      if (q.type === 'choice') {
        if (typeof answer.choice !== 'string' || !Object.hasOwn(object(q.criteria), answer.choice))
          return fail();
        value = answer.choice;
      } else value = probability(answer.noul);
      answers[id] = { type: q.type, value, confidence: confidence(answer) };
    }
    let modelVersion: SourceDecisionResponse['modelVersion'] = { state: 'absent' };
    if (data.model_version === null) modelVersion = { state: 'null' };
    else if (data.model_version !== undefined) {
      if (
        typeof data.model_version !== 'string' ||
        Buffer.byteLength(data.model_version) > b.maxModelVersionBytes
      )
        return fail();
      modelVersion = { state: 'reported', value: data.model_version };
    }
    const result: SourceDecisionResponse = {
      model: state.profile.clientModelAlias,
      sourceModelId: state.spec.model,
      sourcePlatform: state.spec.platform,
      answers,
      usage: usage(data),
      modelVersion,
      calibration: 'unknown',
      authority: 'non-authoritative-model-judgment',
    };
    if (bytes(result) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
