// Source-derived from FreeLLMAPI cd65d648 media-rime.ts, MIT Copyright (c) 2026
// Tashfeen Ahmed. See licenses/FreeLLMAPI-MIT.txt. Pure data codec, no invocation.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import {
  type BoundedPcm16WaveLimitsV1,
  inspectBoundedPcm16Wave,
  validateBoundedPcm16WaveLimits,
} from './bounded-pcm16-wave.ts';

const version = 'source-rime-wav-speech-v1' as const;
const models = z.enum(['coda', 'mistv3']);
const boundsSchema = z.strictObject({
  maxInputBytes: z.number().int().min(1).max(65536),
  maxTextBytes: z.number().int().min(1).max(4096),
  maxVoiceBytes: z.number().int().min(1).max(1024),
  maxWireBytes: z.number().int().min(1).max(65536),
  maxResponseBytes: z.number().int().min(1).max(16777216),
  maxEncodedAudioBytes: z.number().int().min(1).max(22369624),
  maxProjectionBytes: z.number().int().min(1).max(24000000),
});
const profileSchema = z.strictObject({
  version: z.literal(version),
  nativeModel: models,
  clientModelAlias: z.string().min(1).max(256),
  speaker: z.string().min(1).max(1024),
  language: z.literal('en'),
  format: z.literal('wav'),
  output: z.unknown(),
  bounds: boundsSchema,
});
const inputSchema = z.strictObject({
  model: z.string(),
  input: z.string(),
  voice: z.string(),
  language: z.literal('en'),
  format: z.literal('wav'),
});
const remapped = new Set([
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
export class InvalidRimeWavSpeech extends Error {
  constructor() {
    super('Invalid bounded Rime WAV speech data');
    this.name = 'InvalidRimeWavSpeech';
  }
}
function fail(): never {
  throw new InvalidRimeWavSpeech();
}
function size(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}
function text(value: string, maximum: number): string {
  if (size(value) > maximum || Buffer.from(value).toString('utf8') !== value) return fail();
  for (const char of value) {
    const n = char.codePointAt(0) ?? 0;
    if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127) return fail();
  }
  return value;
}
function label(value: string, maximum: number): string {
  text(value, maximum);
  if (!value.trim() || value.trim() !== value) return fail();
  for (const char of value) if ((char.codePointAt(0) ?? 0) < 32) return fail();
  return value;
}
function snapshot(value: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value)));
}
function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export interface RimeWavSpeechCapture {
  readonly version: typeof version;
  readonly nativeModel: 'coda' | 'mistv3';
  readonly clientModelAlias: string;
  readonly sourceCatalogModel: 'absent';
  readonly samePlatformCredentialRowRef: 'credential-row-38';
  readonly keyBinding: 'unknown-not-assigned';
  readonly target: Readonly<{
    origin: 'https://coda.api.rime.ai' | 'https://mist.api.rime.ai';
    path: '/';
    method: 'POST';
    routable: false;
    authScheme: 'bearer';
    headerNames: readonly ['Authorization', 'Content-Type', 'Accept'];
  }>;
  readonly wire: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly outputProfileAuthority: 'proposed-acceptance-guard-only';
}
interface Context {
  readonly output: BoundedPcm16WaveLimitsV1;
  readonly bounds: Readonly<z.infer<typeof boundsSchema>>;
}
const captures = new WeakMap<object, Context>();
const typedArrayPrototype: object = Object.getPrototypeOf(Uint8Array.prototype);
const byteLengthGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')?.get;
const byteOffsetGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')?.get;
const bufferGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')?.get;
const backingLengthGetter = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  'byteLength',
)?.get;
function boundedByteSnapshot(input: Uint8Array, ctx: Context): Buffer {
  // Native internal-slot getters avoid caller shadow properties, iterators and
  // accessors. Reject proxies, detached/shared/non-byte views before allocation.
  if (!(input instanceof Uint8Array)) return fail();
  const length: unknown = byteLengthGetter?.call(input);
  const offset: unknown = byteOffsetGetter?.call(input);
  const backing: unknown = bufferGetter?.call(input);
  const backingLength: unknown = backingLengthGetter?.call(backing);
  if (
    typeof length !== 'number' ||
    !Number.isSafeInteger(length) ||
    length <= 44 ||
    length > ctx.bounds.maxResponseBytes ||
    length > ctx.output.maxBytes ||
    4 * Math.ceil(length / 3) > ctx.bounds.maxEncodedAudioBytes ||
    typeof offset !== 'number' ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    typeof backingLength !== 'number' ||
    !Number.isSafeInteger(offset + length) ||
    offset + length > backingLength
  )
    return fail();
  return Buffer.from(new Uint8Array(backing as ArrayBuffer, offset, length));
}
/** Validates proposal DATA only. No credential input, admission brand, key namespace or authority. */
export function captureRimeWavSpeechRequest(
  proposal: unknown,
  input: unknown,
): RimeWavSpeechCapture {
  try {
    const p = profileSchema.parse(snapshot(proposal));
    const output = validateBoundedPcm16WaveLimits(p.output);
    const b = Object.freeze({ ...p.bounds });
    const data = snapshot(input);
    if (size(JSON.stringify(data)) > b.maxInputBytes) return fail();
    const r = inputSchema.parse(data);
    label(p.clientModelAlias, 256);
    label(p.speaker, b.maxVoiceBytes);
    if (
      remapped.has(p.speaker.toLowerCase()) ||
      r.model !== p.clientModelAlias ||
      r.voice !== p.speaker
    )
      return fail();
    text(r.input, b.maxTextBytes);
    if (!r.input.trim() || r.input.length > 1000) return fail();
    const wire = JSON.stringify({
      text: r.input,
      speaker: p.speaker,
      lang: 'en',
      samplingRate: 24000,
    });
    if (size(wire) > b.maxWireBytes) return fail();
    const target = Object.freeze({
      origin:
        p.nativeModel === 'coda'
          ? ('https://coda.api.rime.ai' as const)
          : ('https://mist.api.rime.ai' as const),
      path: '/' as const,
      method: 'POST' as const,
      routable: false as const,
      authScheme: 'bearer' as const,
      headerNames: Object.freeze(['Authorization', 'Content-Type', 'Accept'] as const),
    });
    const capture: RimeWavSpeechCapture = Object.freeze({
      version,
      nativeModel: p.nativeModel,
      clientModelAlias: p.clientModelAlias,
      sourceCatalogModel: 'absent',
      samePlatformCredentialRowRef: 'credential-row-38',
      keyBinding: 'unknown-not-assigned',
      target,
      wire,
      requestDigest: digest({ wire }),
      profileFingerprint: digest({ ...p, output, target }),
      outputProfileAuthority: 'proposed-acceptance-guard-only',
    });
    captures.set(capture, Object.freeze({ output, bounds: b }));
    return capture;
  } catch {
    return fail();
  }
}
/** Supplied finalized bytes only: no fetch, repair, resampling, quality or billed settlement evidence. */
export function decodeRimeWavSpeechResponse(capture: RimeWavSpeechCapture, input: Uint8Array) {
  try {
    const ctx = captures.get(capture);
    if (!ctx) return fail();
    const bytes = boundedByteSnapshot(input, ctx);
    const wave = inspectBoundedPcm16Wave(bytes, ctx.output);
    const metadata = {
      version,
      nativeModel: capture.nativeModel,
      clientModelAlias: capture.clientModelAlias,
      modelIdentity: 'request-bound-not-returned' as const,
      contentType: 'audio/wav' as const,
      audioBase64: '',
      wave,
      usage: 'unknown' as const,
      nativeUsage: 'absent' as const,
      quality: 'not-measured' as const,
      completion: 'not-established' as const,
      outputProfileAuthority: 'proposed-acceptance-guard-only' as const,
    };
    // Canonical base64 is ASCII without JSON escapes; exact projected length
    // can be checked before allocating its string, including all metadata.
    if (
      size(JSON.stringify(metadata)) + 4 * Math.ceil(bytes.length / 3) >
      ctx.bounds.maxProjectionBytes
    )
      return fail();
    return Object.freeze({ ...metadata, audioBase64: bytes.toString('base64') });
  } catch {
    return fail();
  }
}
