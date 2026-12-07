// Adapted from FreeLLMAPI cd65d648 services/search.ts, MIT.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-search-get-v1'),
  sourceId: z.enum(['28', '29']),
  clientEngineAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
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
    maxProjectionBytes: byteBound,
  }),
});
export type SourceSearchGetProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  engine: z.string().min(1).max(512),
  query: z.string().min(1).max(100000),
  topic: z.enum(['general', 'news']),
  maxResults: z.number().int().min(1).max(20),
  includeAnswer: z.literal(false).optional(),
});
export class InvalidSourceSearchGetProtocol extends Error {
  constructor() {
    super('Invalid source search GET protocol');
    this.name = 'InvalidSourceSearchGetProtocol';
  }
}
function fail(): never {
  throw new InvalidSourceSearchGetProtocol();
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
function unicode(value: string): void {
  for (const character of value) {
    const point = character.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) fail();
  }
}
const providers = {
  '28': {
    platform: 'serpsearch',
    model: 'serpsearch-search',
    origin: 'https://api.serpsearch.com',
    general: '/api/v1/search',
    news: '/api/v1/news',
    authScheme: 'bearer',
    headerNames: ['Authorization'],
    sourceModuleSha256: '86b4bb37f9b1650c9e67a514929c6f376540e4f35b4a864b8a9e66a259a000d9',
  },
  '29': {
    platform: 'brave',
    model: 'brave-search',
    origin: 'https://api.search.brave.com',
    general: '/res/v1/web/search',
    news: '/res/v1/news/search',
    authScheme: 'custom-header',
    headerNames: ['X-Subscription-Token', 'Accept'],
    sourceModuleSha256: '2c7f76e380b505a5e5f453a9ec60caa7b6b5687278ca0e631800569f125216ff',
  },
} as const;
const brand: unique symbol = Symbol('source-search-get');
export interface SourceSearchGetRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly target: {
    readonly origin: string;
    readonly path: string;
    readonly method: 'GET';
    readonly authScheme: string;
    readonly headerNames: readonly string[];
  };
  readonly wireUrl: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<
  object,
  { readonly profile: SourceSearchGetProfileV1; readonly request: z.infer<typeof requestSchema> }
>();
/** Fixed source metadata and pure serialization only: no approval, credential selection or contact. */
export function captureSourceSearchGetRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): SourceSearchGetRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId),
      provider = providers[profile.sourceId];
    if (
      row.modality !== 'search' ||
      row.platform !== provider.platform ||
      row.model_id !== provider.model ||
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
      Buffer.byteLength(request.query) > profile.bounds.maxQueryBytes ||
      request.query.length > profile.bounds.maxQueryCharacters ||
      request.maxResults > profile.bounds.maxResults
    )
      return fail();
    const target = freeze({
      origin: provider.origin,
      path: provider[request.topic],
      method: 'GET' as const,
      authScheme: provider.authScheme,
      headerNames: provider.headerNames,
    });
    const url = new URL(target.origin + target.path);
    url.searchParams.set(profile.sourceId === '28' ? 'query' : 'q', request.query);
    if (profile.sourceId === '29') {
      url.searchParams.set('count', String(request.maxResults));
      url.searchParams.set('text_decorations', 'false');
    }
    const wireUrl = url.toString();
    if (Buffer.byteLength(wireUrl) > profile.bounds.maxWireBytes) return fail();
    const capture = freeze({
      [brand]: true as const,
      body: request,
      target,
      wireUrl,
      wireDigest: createHash('sha256').update(wireUrl).digest('hex'),
      requestDigest: hash(request),
      profileFingerprint: hash({
        profile,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        sourceContentCharacters: 1500,
        sourceModuleSha256: provider.sourceModuleSha256,
        sharedModuleSha256: 'c6db90b1ec62a6439cd5542d95f74b110929a4f01df99ca1f0e0dc64f45a59e5',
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
function decode(value: string): string {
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
  unicode(value);
  return value;
}
function nativeArray(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) return fail();
  return value;
}
function envelope(value: unknown): Record<string, unknown> {
  const result = object(value);
  if (
    (result.error !== undefined && result.error !== null) ||
    (result.errors !== undefined && result.errors !== null)
  )
    return fail();
  return result;
}
function hits(
  value: unknown,
  state: { profile: SourceSearchGetProfileV1; request: z.infer<typeof requestSchema> },
): unknown[] {
  const max = state.profile.bounds.maxRawResults;
  if (state.profile.sourceId === '28') {
    if (state.request.topic === 'general') {
      const data = envelope(value);
      return data.organic_results === undefined ? [] : nativeArray(data.organic_results, max);
    }
    const result: unknown[] = [];
    for (const group of nativeArray(value, max)) {
      const articles = nativeArray(envelope(group).articles, max);
      if (result.length + articles.length > max) return fail();
      result.push(...articles);
    }
    return result;
  }
  const data = envelope(value);
  return nativeArray(
    state.request.topic === 'news' ? data.results : envelope(data.web).results,
    max,
  );
}
export interface SourceSearchGetHit {
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly score: number;
  readonly scoreKind: 'source-rank-proxy';
  readonly titleClipped: boolean;
  readonly contentClipped: boolean;
}
export interface SourceSearchGetResponse {
  readonly engine: string;
  readonly sourceModelId: string;
  readonly results: readonly SourceSearchGetHit[];
  readonly usage: 'unknown';
  readonly links: 'unfetched-untrusted-data';
}
/** Links remain data; these parsing functions never resolve/follow URLs or infer token/billed usage. */
export function decodeSourceSearchGetResponse(
  capture: unknown,
  input: Uint8Array,
): SourceSearchGetResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const data: unknown = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input)),
      ),
      bounds = state.profile.bounds;
    const valid: Array<{ title: string; url: string; content: string }> = [];
    for (const entry of hits(data, state)) {
      const row = envelope(entry),
        url = field(row.url, Math.min(bounds.maxFieldBytes, bounds.maxUrlBytes)),
        title = field(row.title, bounds.maxFieldBytes),
        content = field(row.description, bounds.maxFieldBytes);
      if (!url) continue;
      if (
        url.trim() !== url ||
        Array.from(url).some((character) => {
          const code = character.codePointAt(0);
          return code !== undefined && (code <= 32 || (code >= 127 && code <= 159));
        })
      )
        return fail();
      // WHATWG URL accepts authority-less HTTP spellings and treats raw
      // backslashes as slashes. Validate URI authority syntax before parsing.
      const authority = /^https?:\/\/([^/?#]+)/iu.exec(url)?.[1];
      if (!authority || authority.includes('@') || url.includes('\\')) return fail();
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password)
        return fail();
      valid.push({ title: decode(title), url, content: decode(content) });
    }
    const result: SourceSearchGetResponse = freeze({
      engine: state.profile.clientEngineAlias,
      sourceModelId: providers[state.profile.sourceId].model,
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
