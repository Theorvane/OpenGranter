// Adapted from FreeLLMAPI cd65d648 services/search.ts, MIT.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-linkup-search-v1'),
  sourceId: z.literal('26'),
  clientEngineAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  mode: z.enum(['results', 'sourced-answer']),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxQueryBytes: byteBound,
    maxQueryCharacters: z.number().int().min(1).max(100000),
    maxWireBytes: byteBound,
    maxResponseBytes: byteBound,
    maxRawResults: z.number().int().min(1).max(1000),
    maxResults: z.number().int().min(1).max(20),
    maxFieldBytes: byteBound,
    maxTitleCharacters: z.number().int().min(1).max(4096),
    maxContentCharacters: z.number().int().min(1).max(1501),
    maxUrlBytes: byteBound,
    maxAnswerBytes: byteBound,
    maxAnswerCharacters: z.number().int().min(1).max(100000),
    maxProjectionBytes: byteBound,
  }),
});
export type LinkupSearchProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  engine: z.string().min(1).max(512),
  query: z.string().min(1).max(100000),
  topic: z.literal('general'),
  maxResults: z.number().int().min(1).max(20),
  includeAnswer: z.boolean(),
});
export class InvalidLinkupSearchProtocol extends Error {
  constructor() {
    super('Invalid Linkup search protocol');
    this.name = 'InvalidLinkupSearchProtocol';
  }
}
function fail(): never {
  throw new InvalidLinkupSearchProtocol();
}
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value)));
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}
function hash(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
function unicode(value: string): string {
  for (const character of value) {
    const point = character.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) return fail();
  }
  return value;
}
const target = freeze({
  origin: 'https://api.linkup.so',
  path: '/v1/search',
  method: 'POST',
  authScheme: 'bearer',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const brand: unique symbol = Symbol('source-linkup-search');
export interface LinkupSearchRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<
  object,
  { readonly profile: LinkupSearchProfileV1; readonly request: z.infer<typeof requestSchema> }
>();
/** Pure source framing only. Enabled model data never activates its disabled/unknown credential binding. */
export function captureLinkupSearchRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): LinkupSearchRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId);
    if (
      row.modality !== 'search' ||
      row.platform !== 'linkup' ||
      row.model_id !== 'linkup-search' ||
      row.enabled !== 1
    )
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const request = freeze(requestSchema.parse(raw));
    unicode(request.engine);
    unicode(request.query);
    unicode(profile.clientEngineAlias);
    if (
      request.engine !== profile.clientEngineAlias ||
      !request.query.trim() ||
      request.includeAnswer !== (profile.mode === 'sourced-answer') ||
      request.maxResults > profile.bounds.maxResults ||
      Buffer.byteLength(request.query) > profile.bounds.maxQueryBytes ||
      request.query.length > profile.bounds.maxQueryCharacters
    )
      return fail();
    const wire = JSON.stringify({
      q: request.query,
      depth: 'standard',
      outputType: profile.mode === 'results' ? 'searchResults' : 'sourcedAnswer',
      maxResults: request.maxResults,
    });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const capture = freeze({
      [brand]: true as const,
      body: request,
      target,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(request),
      profileFingerprint: hash({
        profile,
        row,
        target,
        sourceContentCharacters: 1500,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        sourceModuleSha256: 'c6db90b1ec62a6439cd5542d95f74b110929a4f01df99ca1f0e0dc64f45a59e5',
        providerModuleSha256: '294888dbbbf3499ef39eea4aac2aa9ded59647f57a696a99b35ed7b60f17a307',
      }),
    });
    requests.set(capture, { profile, request });
    return capture;
  } catch {
    return fail();
  }
}
const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
function entities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (match: string, entity: string) => {
    if (!entity.startsWith('#')) return named[entity.toLowerCase()] ?? match;
    const hexadecimal = entity[1]?.toLowerCase() === 'x',
      point = Number.parseInt(entity.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    return Number.isFinite(point) &&
      point > 0 &&
      point <= 1114111 &&
      !(point >= 55296 && point <= 57343)
      ? String.fromCodePoint(point)
      : match;
  });
}
function prefix(value: string, units: number): string {
  const result = value.slice(0, units),
    last = result.charCodeAt(result.length - 1);
  return last >= 55296 && last <= 56319 ? result.slice(0, -1) : result;
}
function clip(value: string, max: number): string {
  return value.length > max ? `${prefix(value, max - 1)}…` : value;
}
function field(value: unknown, maxBytes: number): string {
  if (value === undefined) return '';
  if (typeof value !== 'string' || Buffer.byteLength(value) > maxBytes) return fail();
  return unicode(value);
}
type CollectionState = 'absent' | 'null' | 'array';
type AnswerState = 'not-requested' | 'absent' | 'null' | 'text';
function collection(value: unknown, max: number): { state: CollectionState; rows: unknown[] } {
  if (value === undefined) return { state: 'absent', rows: [] };
  if (value === null) return { state: 'null', rows: [] };
  if (!Array.isArray(value) || value.length > max) return fail();
  return { state: 'array', rows: value };
}
function resultUrl(value: string): void {
  if (
    value.trim() !== value ||
    Array.from(value).some((character) => {
      const code = character.codePointAt(0);
      return code !== undefined && (code <= 32 || (code >= 127 && code <= 159));
    })
  )
    fail();
  const authority = /^https?:\/\/([^/?#]+)/iu.exec(value)?.[1];
  if (!authority || authority.includes('@') || value.includes('\\')) fail();
  const parsed = new URL(value);
  if (
    !['https:', 'http:'].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  )
    fail();
}
export interface LinkupSearchHit {
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly score: number;
  readonly scoreKind: 'source-rank-proxy';
  readonly titleClipped: boolean;
  readonly contentClipped: boolean;
}
export interface LinkupSearchResponse {
  readonly engine: string;
  readonly sourceModelId: 'linkup-search';
  readonly mode: 'results' | 'sourced-answer';
  readonly results: readonly LinkupSearchHit[];
  readonly answerState: AnswerState;
  readonly answer?: string;
  readonly collectionState: CollectionState;
  readonly omittedNonTextResults: number;
  readonly usage: 'unknown';
  readonly links: 'unfetched-untrusted-data';
}
/** Native observations only, not answer completeness, citation proof, billing, approval or contact. */
export function decodeLinkupSearchResponse(
  capture: unknown,
  input: Uint8Array,
): LinkupSearchResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const data = object(
        JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input))),
      ),
      profile = state.profile,
      bounds = profile.bounds;
    if (
      (data.error !== undefined && data.error !== null) ||
      (data.errors !== undefined && data.errors !== null)
    )
      return fail();
    // Match the source branches: project only the explicitly requested mode.
    // Extra native metadata never supplies a different answer/collection.
    let answerState: AnswerState = 'not-requested',
      answer: string | undefined;
    if (profile.mode === 'sourced-answer') {
      if (data.answer === undefined) answerState = 'absent';
      else if (data.answer === null) answerState = 'null';
      else {
        answer = field(data.answer, bounds.maxAnswerBytes);
        if (answer.length > bounds.maxAnswerCharacters) return fail();
        answerState = 'text';
      }
    }
    const native = collection(
        profile.mode === 'results' ? data.results : data.sources,
        bounds.maxRawResults,
      ),
      valid: Array<{ title: string; url: string; content: string }> = [];
    let omittedNonTextResults = 0;
    for (const entry of native.rows) {
      const row = object(entry);
      if (profile.mode === 'results' && row.type !== undefined && row.type !== 'text') {
        omittedNonTextResults++;
        continue;
      }
      const url = field(row.url, Math.min(bounds.maxFieldBytes, bounds.maxUrlBytes)),
        title = field(row.name, bounds.maxFieldBytes),
        content = field(
          profile.mode === 'results' ? row.content : row.snippet,
          bounds.maxFieldBytes,
        );
      if (!url) continue;
      resultUrl(url);
      valid.push({ title: entities(title), url, content: entities(content) });
    }
    const result: LinkupSearchResponse = freeze({
      engine: profile.clientEngineAlias,
      sourceModelId: 'linkup-search',
      mode: profile.mode,
      answerState,
      ...(answer === undefined ? {} : { answer }),
      collectionState: native.state,
      omittedNonTextResults,
      usage: 'unknown',
      links: 'unfetched-untrusted-data',
      results: valid.slice(0, state.request.maxResults).map((hit, index) => {
        const sourceContent =
            hit.content.length > 1500 ? `${prefix(hit.content, 1500)}…` : hit.content,
          title = clip(hit.title, bounds.maxTitleCharacters),
          content = clip(sourceContent, bounds.maxContentCharacters);
        return {
          title,
          url: hit.url,
          content,
          score: Number((1 - index / Math.max(valid.length, 1)).toFixed(3)),
          scoreKind: 'source-rank-proxy',
          titleClipped: title !== hit.title,
          contentClipped: content !== hit.content,
        };
      }),
    });
    if (Buffer.byteLength(JSON.stringify(result)) > bounds.maxProjectionBytes) return fail();
    return result;
  } catch {
    return fail();
  }
}
