// Adapted from MIT FreeLLMAPI cd65d648 media.ts/freeai.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(20971520);
const profileSchema = z.strictObject({
  version: z.literal('source-freeai-kokoro-v1'),
  sourceId: z.literal('19'),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto'),
  nativeVoice: z.literal('af_heart'),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxTextBytes: byteBound,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxWireBytes: byteBound,
    maxMetadataBytes: byteBound,
    maxMetadataNodes: z.number().int().min(1).max(20000),
    maxMetadataDepth: z.number().int().min(1).max(64),
    maxUrlBytes: byteBound,
    maxAudioBytes: byteBound,
    maxWaveChunks: z.number().int().min(1).max(1000),
    maxProjectionBytes: byteBound,
  }),
});
export type KokoroSpeechProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  input: z.string().min(1).max(1000000),
  voice: z.string().min(1).max(512),
  format: z.literal('wav'),
});
const standardVoices = new Set([
  'alloy',
  'ash',
  'ballad',
  'coral',
  'echo',
  'fable',
  'nova',
  'onyx',
  'sage',
  'shimmer',
  'verse',
  'marin',
  'cedar',
]);
export class InvalidKokoroMediaProtocol extends Error {
  constructor() {
    super('Invalid Kokoro media protocol');
    this.name = 'InvalidKokoroMediaProtocol';
  }
}
function fail(): never {
  throw new InvalidKokoroMediaProtocol();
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
  for (const ch of value) {
    const point = ch.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) fail();
  }
}
const target = freeze({
  origin: 'https://api.free.ai',
  path: '/v1/tts/',
  method: 'POST',
  authScheme: 'bearer',
  headerNames: ['Content-Type', 'Authorization'],
} as const);
const brand: unique symbol = Symbol('source-kokoro-request');
export interface KokoroSpeechRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const requests = new WeakMap<object, { profile: KokoroSpeechProfileV1 }>();
/** Pure framing, never credential health, an anonymous grant or live route admission. */
export function captureKokoroSpeechRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): KokoroSpeechRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId);
    if (
      row.modality !== 'audio' ||
      row.platform !== 'freeai' ||
      row.model_id !== 'kokoro' ||
      row.enabled !== 1
    )
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const body = freeze(requestSchema.parse(raw));
    for (const value of [body.model, body.input, body.voice, profile.clientModelAlias])
      unicode(value);
    const nativeVoice = standardVoices.has(body.voice.toLowerCase()) ? 'af_heart' : body.voice;
    if (
      body.model !== profile.clientModelAlias ||
      !body.input.trim() ||
      body.input.length > profile.bounds.maxTextCharacters ||
      Buffer.byteLength(body.input) > profile.bounds.maxTextBytes ||
      nativeVoice !== profile.nativeVoice
    )
      return fail();
    const wire = JSON.stringify({ model: 'kokoro', text: body.input, voice: nativeVoice });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const capture = freeze({
      [brand]: true as const,
      body,
      target,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(body),
      profileFingerprint: hash({
        profile,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        mediaModuleSha256: 'd1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f',
        providerModuleSha256: '8c75a8418c8a60f5a7c6950a41cdc397ce4438d186161ca237cfb26b38cd79f9',
      }),
    });
    requests.set(capture, { profile });
    return capture;
  } catch {
    return fail();
  }
}
function requestState(capture: unknown) {
  const state = capture !== null && typeof capture === 'object' ? requests.get(capture) : undefined;
  if (!state) return fail();
  return state;
}
const artifactBrand: unique symbol = Symbol('source-kokoro-artifact');
export interface KokoroUnfetchedArtifact {
  readonly [artifactBrand]: true;
  readonly url: string;
  readonly state: 'unfetched-untrusted-data';
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
const artifacts = new WeakMap<object, { capture: unknown }>();
export type KokoroSpeechMetadata =
  | { readonly state: 'queued'; readonly usage: 'unknown' }
  | {
      readonly state: 'unfetched-artifact';
      readonly artifact: KokoroUnfetchedArtifact;
      readonly usage: 'unknown';
    };
function project<T>(value: T, max: number): T {
  if (Buffer.byteLength(JSON.stringify(value)) > max) return fail();
  return freeze(value);
}
export function decodeKokoroSpeechMetadata(
  capture: unknown,
  input: Uint8Array,
): KokoroSpeechMetadata {
  try {
    const { profile } = requestState(capture),
      bounds = profile.bounds;
    if (!(input instanceof Uint8Array) || input.byteLength > bounds.maxMetadataBytes) return fail();
    const data = object(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input))),
    );
    let nodes = 0;
    function visit(value: unknown, depth: number): void {
      if (++nodes > bounds.maxMetadataNodes || depth > bounds.maxMetadataDepth) fail();
      if (typeof value === 'number' && !Number.isFinite(value)) fail();
      if (value !== null && typeof value === 'object')
        for (const part of Object.values(value)) visit(part, depth + 1);
    }
    visit(data, 0);
    if (
      (data.error !== undefined && data.error !== null) ||
      (data.errors !== undefined && data.errors !== null) ||
      (data.queued !== undefined && typeof data.queued !== 'boolean')
    )
      return fail();
    if (data.queued === true)
      return project({ state: 'queued', usage: 'unknown' } as const, bounds.maxProjectionBytes);
    if (
      typeof data.audio_url !== 'string' ||
      Buffer.byteLength(data.audio_url) > bounds.maxUrlBytes
    )
      return fail();
    const raw = data.audio_url;
    if (!/^[\x21-\x7e]+$/u.test(raw)) return fail();
    // Explicit hierarchical authority and exact source path BEFORE WHATWG normalization.
    if (!/^https:\/\/api\.free\.ai(?::443)?\/static\/outputs\/[0-9a-f-]{36}\.wav$/iu.test(raw))
      return fail();
    const url = new URL(raw);
    if (
      url.origin !== 'https://api.free.ai' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return fail();
    const request = capture as KokoroSpeechRequest;
    const artifact: KokoroUnfetchedArtifact = freeze({
      [artifactBrand]: true as const,
      url: url.href,
      state: 'unfetched-untrusted-data',
      requestDigest: request.requestDigest,
      profileFingerprint: request.profileFingerprint,
    });
    const result = project(
      { state: 'unfetched-artifact', artifact, usage: 'unknown' } as const,
      bounds.maxProjectionBytes,
    );
    artifacts.set(artifact, { capture });
    return result;
  } catch {
    return fail();
  }
}
export interface KokoroWaveObservation {
  readonly container: 'wav';
  readonly audioBytes: number;
  readonly pcmBytes: number;
  readonly channels: number;
  readonly sampleRate: number;
  readonly bitsPerSample: 16;
  readonly audioSha256: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly usage: 'unknown';
  readonly quality: 'not-measured';
}
/** Supplied finalized PCM16 WAV data only; this never downloads, plays or acknowledges an inference. */
export function decodeKokoroWave(
  capture: unknown,
  artifact: unknown,
  input: Uint8Array,
): KokoroWaveObservation {
  try {
    const { profile } = requestState(capture),
      state =
        artifact !== null && typeof artifact === 'object' ? artifacts.get(artifact) : undefined;
    if (
      !state ||
      state.capture !== capture ||
      !(input instanceof Uint8Array) ||
      input.byteLength > profile.bounds.maxAudioBytes
    )
      return fail();
    const audio = Buffer.from(input);
    if (
      audio.length <= 44 ||
      audio.toString('latin1', 0, 4) !== 'RIFF' ||
      audio.toString('latin1', 8, 12) !== 'WAVE' ||
      audio.readUInt32LE(4) !== audio.length - 8
    )
      return fail();
    let offset = 12,
      chunks = 0,
      fmt: Buffer | undefined,
      data: Buffer | undefined;
    while (offset < audio.length) {
      if (++chunks > profile.bounds.maxWaveChunks || offset + 8 > audio.length) return fail();
      const id = audio.toString('latin1', offset, offset + 4),
        size = audio.readUInt32LE(offset + 4),
        end = offset + 8 + size;
      if (end > audio.length) return fail();
      if (id === 'fmt ') {
        if (fmt) return fail();
        fmt = audio.subarray(offset + 8, end);
      }
      if (id === 'data') {
        if (data) return fail();
        data = audio.subarray(offset + 8, end);
      }
      offset = end + (size % 2);
      if (offset > audio.length) return fail();
    }
    if (
      offset !== audio.length ||
      !fmt ||
      ![16, 18].includes(fmt.length) ||
      (fmt.length === 18 && fmt.readUInt16LE(16) !== 0) ||
      !data?.length ||
      fmt.readUInt16LE(0) !== 1 ||
      fmt.readUInt16LE(14) !== 16
    )
      return fail();
    const channels = fmt.readUInt16LE(2),
      sampleRate = fmt.readUInt32LE(4),
      alignment = fmt.readUInt16LE(12);
    if (
      ![1, 2].includes(channels) ||
      sampleRate === 0 ||
      alignment !== channels * 2 ||
      data.length % alignment !== 0 ||
      fmt.readUInt32LE(8) !== sampleRate * alignment
    )
      return fail();
    const request = capture as KokoroSpeechRequest;
    return project(
      {
        container: 'wav',
        audioBytes: audio.length,
        pcmBytes: data.length,
        channels,
        sampleRate,
        bitsPerSample: 16,
        audioSha256: createHash('sha256').update(audio).digest('hex'),
        requestDigest: request.requestDigest,
        profileFingerprint: request.profileFingerprint,
        usage: 'unknown',
        quality: 'not-measured',
      } as const,
      profile.bounds.maxProjectionBytes,
    );
  } catch {
    return fail();
  }
}
