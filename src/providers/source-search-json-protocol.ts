// Search framing/normalization adapted from FreeLLMAPI cd65d648, Copyright
// (c) 2026 Tashfeen Ahmed, MIT; see licenses/FreeLLMAPI-MIT.txt. No estimates/retries/raw errors.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const bytesBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-search-json-v1'),
  sourceId: z.enum(['23', '24', '25']),
  clientEngineAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  bounds: z.strictObject({
    maxInputBytes: bytesBound,
    maxWireBytes: bytesBound,
    maxResponseBytes: bytesBound,
    maxProjectionBytes: bytesBound,
    maxQueryBytes: z.number().int().min(1).max(65536),
    maxResults: z.number().int().min(1).max(20),
    maxTitleCharacters: z.number().int().min(1).max(4096),
    maxContentCharacters: z.number().int().min(1).max(1500),
    maxAnswerCharacters: z.number().int().min(1).max(65536),
    maxUrlCharacters: z.number().int().min(1).max(8192),
  }),
});
export type SourceSearchJsonProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  engine: z.string().min(1).max(512),
  query: z
    .string()
    .min(1)
    .max(65536)
    .refine((value) => value.trim().length > 0),
  maxResults: z.number().int().min(1).max(20),
  topic: z.enum(['general', 'news']).optional(),
  includeAnswer: z.boolean().optional(),
});
const targets = {
  '23': {
    origin: 'https://api.tavily.com',
    path: '/search',
    method: 'POST',
    authScheme: 'bearer',
    headerNames: ['Authorization', 'Content-Type'],
  },
  '24': {
    origin: 'https://api.exa.ai',
    path: '/search',
    method: 'POST',
    authScheme: 'x-api-key',
    headerNames: ['x-api-key', 'Content-Type'],
  },
  '25': {
    origin: 'https://api.firecrawl.dev',
    path: '/v2/search',
    method: 'POST',
    authScheme: 'bearer',
    headerNames: ['Authorization', 'Content-Type'],
  },
} as const;
const identities = {
  '23': { platform: 'tavily', model: 'tavily-search' },
  '24': { platform: 'exa', model: 'exa-search' },
  '25': { platform: 'firecrawl', model: 'firecrawl-search' },
} as const;
export class InvalidSourceSearchProtocol extends Error {
  constructor() {
    super('Invalid source search protocol');
    this.name = 'InvalidSourceSearchProtocol';
  }
}
function fail(): never {
  throw new InvalidSourceSearchProtocol();
}
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function plain(value: unknown): Record<string, unknown> {
  return object(JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value))));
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
    const code = character.codePointAt(0);
    if (code !== undefined && code >= 0xd800 && code <= 0xdfff) return fail();
  }
  return value;
}
function text(value: unknown): string {
  return typeof value === 'string' ? unicode(value) : '';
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
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (raw: string, entity: string) => {
    if (entity.startsWith('#')) {
      const hex = entity[1]?.toLowerCase() === 'x';
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : raw;
    }
    return named[entity.toLowerCase()] ?? raw;
  });
}
function clip(value: string, max: number): { value: string; truncated: boolean } {
  if (value.length <= max) return { value, truncated: false };
  let end = max;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return { value: `${value.slice(0, end)}…`, truncated: true };
}
const brand: unique symbol = Symbol('source-search-request');
export interface SourceSearchRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly target: (typeof targets)[keyof typeof targets];
  readonly upstreamContentCharacters: number | null;
}
const captures = new WeakMap<
  object,
  { readonly profile: SourceSearchJsonProfileV1; readonly request: z.infer<typeof requestSchema> }
>();
/** Pure protocol data only. Fixed source target metadata is not an administrator route grant. */
export function captureSourceSearchRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): SourceSearchRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId),
      identity = identities[profile.sourceId];
    if (
      row.modality !== 'search' ||
      row.platform !== identity.platform ||
      row.model_id !== identity.model ||
      row.enabled !== 1
    )
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const request = freeze(requestSchema.parse(raw));
    unicode(request.query);
    if (
      request.engine !== profile.clientEngineAlias ||
      Buffer.byteLength(request.query) > profile.bounds.maxQueryBytes ||
      request.maxResults > profile.bounds.maxResults
    )
      return fail();
    if (request.includeAnswer === true && profile.sourceId !== '23') return fail();
    let body: Record<string, unknown>;
    if (profile.sourceId === '23')
      body = {
        query: request.query,
        max_results: request.maxResults,
        ...(request.topic === undefined ? {} : { topic: request.topic }),
        ...(request.includeAnswer === undefined ? {} : { include_answer: request.includeAnswer }),
      };
    else if (profile.sourceId === '24')
      body = {
        query: request.query,
        numResults: request.maxResults,
        type: 'auto',
        contents: { text: { maxCharacters: 1500 } },
        ...(request.topic === 'news' ? { category: 'news' } : {}),
      };
    else
      body = {
        query: request.query,
        limit: request.maxResults,
        sources: [request.topic === 'news' ? 'news' : 'web'],
      };
    const wire = JSON.stringify(body);
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const target = freeze(targets[profile.sourceId]),
      upstreamContentCharacters = profile.sourceId === '24' ? 1500 : null;
    const capture: SourceSearchRequest = freeze({
      [brand]: true as const,
      body: request,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash({ version: 'source-search-request-v1', request }),
      profileFingerprint: hash({
        profile,
        row,
        target,
        upstreamContentCharacters,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        sourceModuleSha256: 'c6db90b1ec62a6439cd5542d95f74b110929a4f01df99ca1f0e0dc64f45a59e5',
      }),
      target,
      upstreamContentCharacters,
    });
    captures.set(capture, { profile, request });
    return capture;
  } catch {
    return fail();
  }
}
export interface SourceSearchHit {
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly contentTruncated: boolean;
  readonly score: number;
  readonly scoreSource: 'provider' | 'source-rank-proxy';
}
export interface SourceSearchResponse {
  readonly clientEngineAlias: string;
  readonly query: string;
  readonly provider: string;
  readonly engine: string;
  readonly answer?: string;
  readonly results: readonly SourceSearchHit[];
  readonly usage: 'unknown';
  readonly links: 'unfetched-untrusted-data';
}
/** No links are fetched, probed, resolved or executed; this is bounded untrusted response data. */
export function decodeSourceSearchResponse(
  capture: unknown,
  input: Uint8Array,
): SourceSearchResponse {
  try {
    const state =
      typeof capture === 'object' && capture !== null ? captures.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const { profile, request } = state,
      data = object(
        JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input))),
      );
    if ((data.error !== undefined && data.error !== null) || data.success === false) return fail();
    let values: unknown;
    if (profile.sourceId === '25') {
      const source = request.topic === 'news' ? 'news' : 'web';
      values = Array.isArray(data.data) ? data.data : object(data.data)[source];
    } else values = data.results;
    if (!Array.isArray(values) || values.length > request.maxResults) return fail();
    const hits: { title: string; url: string; content: string; score?: number }[] = [];
    for (const value of values) {
      const row = object(value),
        url = text(row.url);
      if (!url) continue;
      if (url.length > profile.bounds.maxUrlCharacters || /[\s\p{Cc}]/u.test(url)) return fail();
      // WHATWG URL normalizes missing authorities and raw backslashes.
      // Require explicit URI authority syntax before accepting display data.
      const authority = /^https?:\/\/([^/?#]+)/iu.exec(url)?.[1];
      if (!authority || authority.includes('@') || url.includes('\\')) return fail();
      const parsed = new URL(url);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password
      )
        return fail();
      const title = entities(text(row.title));
      if (title.length > profile.bounds.maxTitleCharacters) return fail();
      let content: string;
      if (profile.sourceId === '24')
        content =
          text(row.text) ||
          text(row.summary) ||
          (Array.isArray(row.highlights)
            ? row.highlights
                .filter((part): part is string => typeof part === 'string')
                .map(unicode)
                .join(' … ')
            : '');
      else if (profile.sourceId === '25')
        content = text(row.description) || text(row.snippet) || text(row.markdown);
      else content = text(row.content);
      const score =
        profile.sourceId === '23' && typeof row.score === 'number' ? row.score : undefined;
      if (score !== undefined && !Number.isFinite(score)) return fail();
      hits.push({
        title,
        url,
        content: entities(content),
        ...(score === undefined ? {} : { score }),
      });
    }
    const results = hits.map((hit, index) => {
      const projected = clip(hit.content, profile.bounds.maxContentCharacters);
      return {
        title: hit.title,
        url: hit.url,
        content: projected.value,
        contentTruncated: projected.truncated,
        score: hit.score ?? Number((1 - index / Math.max(hits.length, 1)).toFixed(3)),
        scoreSource:
          hit.score === undefined ? ('source-rank-proxy' as const) : ('provider' as const),
      };
    });
    let answer: string | undefined;
    if (profile.sourceId === '23' && data.answer !== undefined && data.answer !== null) {
      if (typeof data.answer !== 'string') return fail();
      answer = unicode(data.answer);
      if (answer.length > profile.bounds.maxAnswerCharacters) return fail();
    }
    const response: SourceSearchResponse = freeze({
      query: request.query,
      clientEngineAlias: profile.clientEngineAlias,
      provider: identities[profile.sourceId].platform,
      engine: identities[profile.sourceId].model,
      ...(answer === undefined ? {} : { answer }),
      results,
      usage: 'unknown',
      links: 'unfetched-untrusted-data',
    });
    if (Buffer.byteLength(JSON.stringify(response)) > profile.bounds.maxProjectionBytes)
      return fail();
    return response;
  } catch {
    return fail();
  }
}
