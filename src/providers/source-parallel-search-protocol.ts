// Adapted from FreeLLMAPI cd65d648 services/search.ts, MIT.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-parallel-search-v1'),
  sourceId: z.literal('27'),
  clientEngineAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  mode: z.enum(['rest', 'mcp']),
  syntheticSessionId: z
    .string()
    .regex(/^freellmapi-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu)
    .optional(),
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
    maxSseEvents: z.number().int().min(1).max(1000),
    maxFrameBytes: byteBound,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxNestedContentBytes: byteBound,
    maxContentParts: z.number().int().min(1).max(1000),
  }),
});
export type ParallelSearchProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  engine: z.string().min(1).max(512),
  query: z.string().min(1).max(100000),
  topic: z.literal('general'),
  maxResults: z.number().int().min(1).max(20),
  includeAnswer: z.literal(false),
});
export class InvalidParallelSearchProtocol extends Error {
  constructor() {
    super('Invalid Parallel search protocol');
    this.name = 'InvalidParallelSearchProtocol';
  }
}
function fail(): never {
  throw new InvalidParallelSearchProtocol();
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
function targetFor(mode: 'rest' | 'mcp') {
  return freeze({
    origin: mode === 'rest' ? 'https://api.parallel.ai' : 'https://search.parallel.ai',
    path: mode === 'rest' ? '/v1/search' : '/mcp',
    method: 'POST',
    authScheme: mode === 'rest' ? 'api-key' : 'anonymous',
    headerNames: mode === 'rest' ? ['x-api-key', 'Content-Type'] : ['Content-Type', 'Accept'],
    publicHeaderValues: mode === 'mcp' ? { Accept: 'application/json, text/event-stream' } : {},
  } as const);
}
const brand: unique symbol = Symbol('source-parallel-search');
export interface ParallelSearchRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly target: ReturnType<typeof targetFor>;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<
  object,
  { readonly profile: ParallelSearchProfileV1; readonly request: z.infer<typeof requestSchema> }
>();
/** Pure source framing only. Explicit source mode is a proposal, never inferred from protected credential values. */
export function captureParallelSearchRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): ParallelSearchRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId);
    if (
      row.modality !== 'search' ||
      row.platform !== 'parallel' ||
      row.model_id !== 'parallel-search' ||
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
      (profile.mode === 'mcp') !== (profile.syntheticSessionId !== undefined) ||
      request.engine !== profile.clientEngineAlias ||
      !request.query.trim() ||
      request.maxResults > profile.bounds.maxResults ||
      Buffer.byteLength(request.query) > profile.bounds.maxQueryBytes ||
      request.query.length > profile.bounds.maxQueryCharacters
    )
      return fail();
    const target = targetFor(profile.mode);
    const args = { objective: request.query, search_queries: [request.query] };
    const wire = JSON.stringify(
      profile.mode === 'rest'
        ? { ...args, mode: 'fast', advanced_settings: { max_results: request.maxResults } }
        : {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'web_search',
              arguments: { ...args, session_id: profile.syntheticSessionId },
            },
          },
    );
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
        providerModuleSha256: '9e7500e638b18adc0fd5a0395389d0c92d6e3a9c3e6f7ca67fc21b849673b5fa',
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
export interface ParallelSearchHit {
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly score: number;
  readonly scoreKind: 'source-rank-proxy';
  readonly titleClipped: boolean;
  readonly contentClipped: boolean;
}
export interface ParallelSearchResponse {
  readonly engine: string;
  readonly sourceModelId: 'parallel-search';
  readonly mode: 'rest' | 'mcp';
  readonly results: readonly ParallelSearchHit[];
  readonly collectionState: CollectionState;
  readonly usage: 'unknown';
  readonly links: 'unfetched-untrusted-data';
}
function boundedJson(
  text: string,
  bounds: ParallelSearchProfileV1['bounds'],
  budget: { nodes: number },
): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text);

  function visit(value: unknown, depth: number): void {
    if (++budget.nodes > bounds.maxJsonNodes || depth > bounds.maxJsonDepth) fail();
    if (typeof value === 'number' && !Number.isFinite(value)) fail();
    if (value !== null && typeof value === 'object')
      for (const part of Object.values(value)) visit(part, depth + 1);
  }
  visit(parsed, 0);
  return object(parsed);
}
function excerptText(value: unknown, max: number): string {
  if (!Array.isArray(value)) return fail();
  const parts = value.filter((part): part is string => typeof part === 'string');
  for (const part of parts) field(part, max);
  const joined = parts.join(' … ');
  return field(joined, max);
}
/** Native observations only, not completeness, billing, approval or contact. */
export function decodeParallelSearchResponse(
  capture: unknown,
  input: Uint8Array,
  format: 'json' | 'sse',
): ParallelSearchResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const profile = state.profile,
      bounds = profile.bounds;
    if (format !== 'json' && format !== 'sse') return fail();
    if (profile.mode === 'rest' && format !== 'json') return fail();
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input));
    let selected = text;
    const budget = { nodes: 0 };
    let selectedRecord: Record<string, unknown> | undefined;
    if (format === 'sse') {
      const frames = text.split(/\r?\n\r?\n/u).filter((frame) => frame.trim() !== '');
      if (frames.length > bounds.maxSseEvents) return fail();
      let last: string | undefined;
      for (const frame of frames) {
        if (Buffer.byteLength(frame) > bounds.maxFrameBytes) return fail();
        const lines = frame.split(/\r?\n/u),
          data: string[] = [];
        for (const line of lines) {
          if (line === ' ' || line === '') continue;
          if (line.startsWith('data:')) {
            const value = line.slice(5).trim();
            if (value) data.push(value);
          } else if (!line.startsWith(':')) return fail();
        }
        if (data.length > 1) return fail();
        if (data[0] !== undefined) {
          last = data[0];
          selectedRecord = boundedJson(data[0], bounds, budget);
        }
      }
      if (last === undefined) return fail();
      selected = last;
    }
    let data = selectedRecord ?? boundedJson(selected, bounds, budget);
    if (profile.mode === 'mcp') {
      if (
        data.jsonrpc !== '2.0' ||
        data.id !== 1 ||
        (data.error !== undefined && data.error !== null)
      )
        return fail();
      const result = object(data.result);
      if (result.isError !== undefined && result.isError !== false) return fail();
      if (!Array.isArray(result.content) || result.content.length > bounds.maxContentParts)
        return fail();
      let first: string | undefined;
      for (const part of result.content) {
        const item = object(part);
        if (item.type === 'text') {
          if (typeof item.text !== 'string') return fail();
          if (Buffer.byteLength(item.text) > bounds.maxNestedContentBytes) return fail();
          if (first === undefined) first = item.text;
        }
      }
      if (!first) return fail();
      data = boundedJson(first, bounds, budget);
    }
    if (
      (data.error !== undefined && data.error !== null) ||
      (data.errors !== undefined && data.errors !== null)
    )
      return fail();
    const native = collection(data.results, bounds.maxRawResults),
      valid: Array<{ title: string; url: string; content: string }> = [];
    for (const entry of native.rows.slice(0, state.request.maxResults)) {
      const row = object(entry);
      const url = field(row.url, Math.min(bounds.maxFieldBytes, bounds.maxUrlBytes)),
        title = field(row.title, bounds.maxFieldBytes) || url,
        content = row.excerpts === undefined ? '' : excerptText(row.excerpts, bounds.maxFieldBytes);
      if (!url) continue;
      resultUrl(url);
      valid.push({ title: entities(title), url, content: entities(content) });
    }
    const result: ParallelSearchResponse = freeze({
      engine: profile.clientEngineAlias,
      sourceModelId: 'parallel-search',
      mode: profile.mode,
      collectionState: native.state,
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
