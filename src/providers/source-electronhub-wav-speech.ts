// Adapted from MIT FreeLLMAPI cd65d648 services/media.ts ElectronHub speech.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import {
  type BoundedPcm16WaveLimitsV1,
  inspectBoundedPcm16Wave,
  type Pcm16WaveDescriptor,
  validateBoundedPcm16WaveLimits,
} from './bounded-pcm16-wave.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const models = {
  '16': 'gemini-3.8-flash-tts',
  '17': 'gemini-3.8-flash-lite-tts',
  '18': 'humain-tts',
} as const;
export type ElectronHubAudioSourceId = keyof typeof models;
export type ElectronHubCredentialRowRef = 'credential-row-40';
export class InvalidElectronHubWavSpeech extends Error {
  constructor() {
    super('Invalid ElectronHub WAV speech protocol');
    this.name = 'InvalidElectronHubWavSpeech';
  }
}
function fail(): never {
  throw new InvalidElectronHubWavSpeech();
}
function plain(v: unknown): unknown {
  return JSON.parse(JSON.stringify(snapshotBoundedJsonObject(v)));
}
function hash(v: unknown): string {
  return createHash('sha256').update(canonical(v)).digest('hex');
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
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp >= 55296 && cp <= 57343) fail();
  }
}
function forbiddenInputControl(v: string): boolean {
  for (const ch of v) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && ((cp < 32 && cp !== 9 && cp !== 10 && cp !== 13) || cp === 127))
      return true;
  }
  return false;
}
const voice = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9_-]+$/iu)
  .refine((v) => v !== 'alloy' && /^[\x21-\x7e]+$/u.test(v));
const byte = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-electronhub-wav-speech-v1'),
  sourceId: z.enum(['16', '17', '18']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => Boolean(v.trim()) && v !== 'auto'),
  voice,
  output: z.unknown(),
  bounds: z.strictObject({
    maxInputBytes: byte,
    maxTextBytes: byte,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxVoiceBytes: z.number().int().min(1).max(128),
    maxWireBytes: byte,
    maxResponseBytes: byte,
    maxEncodedAudioBytes: z.number().int().min(1).max(33554432),
    maxProjectionBytes: byte,
  }),
});
export type ElectronHubWavSpeechProfileV1 = Omit<z.infer<typeof profileSchema>, 'output'> & {
  readonly output: BoundedPcm16WaveLimitsV1;
};
const bodySchema = z.strictObject({
  model: z.string().min(1).max(512),
  input: z.string().min(1).max(1000000),
  voice,
  format: z.literal('wav'),
});
const target = freeze({
  origin: 'https://api.electronhub.ai',
  path: '/v1/audio/speech',
  method: 'POST',
  authScheme: 'bearer-header-name-only',
  headerNames: ['Authorization', 'Content-Type'],
} as const);
const brand: unique symbol = Symbol('electronhub-wav-source-data');
export interface ElectronHubWavSpeechRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof bodySchema>;
  readonly sourceId: ElectronHubAudioSourceId;
  readonly sourceRowRef: string;
  readonly sourceModelId: string;
  readonly samePlatformCredentialRowRef: ElectronHubCredentialRowRef;
  readonly keyBinding: 'unassigned-null-source-key';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly outputProfileAuthority: 'proposed-acceptance-guard-only';
}
const states = new WeakMap<
  object,
  {
    profile: ElectronHubWavSpeechProfileV1;
    sourceId: ElectronHubAudioSourceId;
    sourceModelId: string;
  }
>();
/** Exact source serialization DATA, never authenticated destination/capability/credential approval. */
export function captureElectronHubWavSpeechRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): ElectronHubWavSpeechRequest {
  try {
    const parsed = profileSchema.parse(plain(proposal)),
      p = freeze({ ...parsed, output: validateBoundedPcm16WaveLimits(parsed.output) }),
      b = p.bounds;
    const row = readSourceMediaEvidenceRow(evidence, p.sourceId),
      model = models[p.sourceId];
    if (
      row.modality !== 'audio' ||
      row.platform !== 'electronhub' ||
      row.model_id !== model ||
      row.enabled !== 1 ||
      row.keyRef !== null ||
      row.endpointScope.state !== 'empty' ||
      p.output.maxBytes > b.maxResponseBytes
    )
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > b.maxInputBytes) return fail();
    const body = freeze(bodySchema.parse(raw));
    unicode(body.model);
    unicode(p.clientModelAlias);
    unicode(body.input);
    if (
      body.model !== p.clientModelAlias ||
      body.voice !== p.voice ||
      !body.input.trim() ||
      forbiddenInputControl(body.input) ||
      Buffer.byteLength(body.input) > b.maxTextBytes ||
      body.input.length > b.maxTextCharacters ||
      Buffer.byteLength(body.voice) > b.maxVoiceBytes
    )
      return fail();
    const wire = JSON.stringify({
      model,
      input: body.input,
      voice: body.voice,
      response_format: 'wav',
    });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const result: ElectronHubWavSpeechRequest = freeze({
      [brand]: true as const,
      body,
      sourceId: p.sourceId,
      sourceRowRef: row.rowRef,
      sourceModelId: model,
      samePlatformCredentialRowRef: 'credential-row-40',
      keyBinding: 'unassigned-null-source-key',
      finalInferenceProvider: 'unknown-unapproved',
      target,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(body),
      profileFingerprint: hash({
        profile: p,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        mediaModuleSha256: 'd1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f',
        originModuleSha256: '40fc16832068bc50dcdfdc46cda6e3fb86759bd3d5b6e9f628ba285b2c9f92c2',
        credentialRelationship: 'credential-row-40',
      }),
      outputProfileAuthority: 'proposed-acceptance-guard-only',
    });
    states.set(result, { profile: p, sourceId: p.sourceId, sourceModelId: model });
    return result;
  } catch {
    return fail();
  }
}
const typedArrayPrototype: object = Object.getPrototypeOf(Uint8Array.prototype);
const byteLengthGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')?.get;
const byteOffsetGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')?.get;
const bufferGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')?.get;
const backingLengthGetter = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  'byteLength',
)?.get;
/** Intrinsic-slot extent and bounded copy; caller shadow properties, accessors and iterators never run. */
function boundedByteSnapshot(input: Uint8Array, maxBytes: number, maxEncoded: number): Buffer {
  if (!(input instanceof Uint8Array)) return fail();
  const length: unknown = byteLengthGetter?.call(input);
  const offset: unknown = byteOffsetGetter?.call(input);
  const backing: unknown = bufferGetter?.call(input);
  const backingLength: unknown = backingLengthGetter?.call(backing);
  if (
    typeof length !== 'number' ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > maxBytes ||
    4 * Math.ceil(length / 3) > maxEncoded ||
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
export interface ElectronHubWavSpeechResponse {
  readonly kind: 'electronhub-wav-observation';
  readonly sourceId: ElectronHubAudioSourceId;
  readonly sourceModelId: string;
  readonly modelIdentity: 'request-bound-not-returned';
  readonly finalInferenceProvider: 'unknown-unapproved';
  readonly audioBase64: string;
  readonly contentType: 'audio/wav';
  readonly wave: Pcm16WaveDescriptor;
  readonly usage: 'unknown';
  readonly nativeUsage: 'absent';
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly providerByteProvenance: 'not-established';
}
/** Validated supplied container bytes only. No format rescue, native playback, cost or completion proof. */
export function decodeElectronHubWavSpeechResponse(
  capture: unknown,
  input: Uint8Array,
): ElectronHubWavSpeechResponse {
  try {
    const state = capture !== null && typeof capture === 'object' ? states.get(capture) : undefined;
    if (!state) return fail();
    const p = state.profile,
      b = p.bounds;
    const bytes = boundedByteSnapshot(
        input,
        Math.min(b.maxResponseBytes, p.output.maxBytes),
        b.maxEncodedAudioBytes,
      ),
      encodedSize = 4 * Math.ceil(bytes.length / 3),
      wave = inspectBoundedPcm16Wave(bytes, p.output);
    const metadata: ElectronHubWavSpeechResponse = {
      kind: 'electronhub-wav-observation',
      sourceId: state.sourceId,
      sourceModelId: state.sourceModelId,
      modelIdentity: 'request-bound-not-returned',
      finalInferenceProvider: 'unknown-unapproved',
      audioBase64: '',
      contentType: 'audio/wav',
      wave,
      usage: 'unknown',
      nativeUsage: 'absent',
      quality: 'not-measured',
      completion: 'not-established',
      providerByteProvenance: 'not-established',
    };
    // Canonical base64 is ASCII without JSON escapes, so the complete projection
    // size is known exactly before the encoded string is allocated.
    if (Buffer.byteLength(JSON.stringify(metadata)) + encodedSize > b.maxProjectionBytes)
      return fail();
    const audioBase64 = bytes.toString('base64');
    if (Buffer.byteLength(audioBase64) !== encodedSize) return fail();
    const result: ElectronHubWavSpeechResponse = { ...metadata, audioBase64 };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
