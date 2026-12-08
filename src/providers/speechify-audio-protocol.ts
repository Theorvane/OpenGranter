// Speechify framing and MP3/WAV guards adapted from FreeLLMAPI cd65d648,
// Copyright (c) 2026 Tashfeen Ahmed, MIT; see licenses/FreeLLMAPI-MIT.txt.
// Container recognition does not execute/decode audio or authenticate approval.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const formats = ['mp3', 'wav', 'ogg', 'aac'] as const;
const formatSchema = z.enum(formats);
const voice = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const byteBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-speechify-audio-v1'),
  sourceId: z.enum(['12', '13', '49']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value !== 'auto'),
  allowedVoiceInputs: z.array(voice).min(1).max(32),
  allowedFormats: z.array(formatSchema).min(1).max(4),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxTextBytes: byteBound,
    maxTextCharacters: z.number().int().min(1).max(100000),
    maxWireBytes: byteBound,
    maxResponseBytes: byteBound,
    maxAudioBytes: byteBound,
    maxProjectionBytes: byteBound,
  }),
});
export type SpeechifyAudioProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  input: z
    .string()
    .min(1)
    .max(100000)
    .refine((value) => value.trim().length > 0),
  voice,
  format: formatSchema,
});
const models = { '12': 'simba-3.2', '13': 'simba-3.0', '49': 'simba-3.5' } as const;
const aliases = new Set([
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
const target = {
  origin: 'https://api.speechify.ai',
  path: '/v1/audio/speech',
  method: 'POST',
  authScheme: 'bearer',
  headerNames: ['Authorization', 'Content-Type', 'Speechify-Version'],
  apiVersion: '2026-09-08',
} as const;
const mime = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac' } as const;
export class InvalidSpeechifyAudioProtocol extends Error {
  constructor() {
    super('Invalid Speechify audio protocol');
    this.name = 'InvalidSpeechifyAudioProtocol';
  }
}
function fail(): never {
  throw new InvalidSpeechifyAudioProtocol();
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
function unicode(value: string): void {
  for (const character of value) {
    const code = character.codePointAt(0);
    if (code !== undefined && code >= 0xd800 && code <= 0xdfff) fail();
  }
}
function b(audio: Buffer, offset: number): number {
  return audio.readUInt8(offset);
}
function wav(audio: Buffer): void {
  if (
    audio.length <= 44 ||
    audio.toString('latin1', 0, 4) !== 'RIFF' ||
    audio.toString('latin1', 8, 12) !== 'WAVE' ||
    audio.readUInt32LE(4) !== audio.length - 8
  )
    fail();
  let offset = 12,
    formatSeen = false,
    dataSeen = false,
    align = 0,
    chunks = 0;
  while (offset < audio.length) {
    if (++chunks > 128 || offset + 8 > audio.length) fail();
    const id = audio.toString('latin1', offset, offset + 4),
      size = audio.readUInt32LE(offset + 4),
      start = offset + 8,
      end = start + size;
    if (end > audio.length) fail();
    if (id === 'fmt ') {
      if (formatSeen || size < 16) fail();
      const encoding = audio.readUInt16LE(start),
        channels = audio.readUInt16LE(start + 2),
        rate = audio.readUInt32LE(start + 4),
        byteRate = audio.readUInt32LE(start + 8),
        bits = audio.readUInt16LE(start + 14);
      align = audio.readUInt16LE(start + 12);
      if (
        !channels ||
        !rate ||
        !align ||
        !(
          (encoding === 1 && [8, 16, 24, 32].includes(bits)) ||
          (encoding === 3 && [32, 64].includes(bits))
        ) ||
        align !== (channels * bits) / 8 ||
        byteRate !== rate * align
      )
        fail();
      formatSeen = true;
    }
    if (id === 'data') {
      if (!formatSeen || dataSeen || !size || size % align !== 0) fail();
      dataSeen = true;
    }
    offset = end + (size % 2);
    if (offset > audio.length) fail();
  }
  if (!formatSeen || !dataSeen || offset !== audio.length) fail();
}
/** Complete Layer III framing extends the MIT FreeTTS guard rather than trusting ID3 alone. */
function mp3(audio: Buffer): void {
  let offset = 0,
    frames = 0,
    tags = 0;
  while (offset < audio.length) {
    if (audio.toString('latin1', offset, offset + 3) === 'ID3') {
      if (++tags > 128 || offset + 10 > audio.length || ![2, 3, 4].includes(b(audio, offset + 3)))
        fail();
      const sizes = [
        b(audio, offset + 6),
        b(audio, offset + 7),
        b(audio, offset + 8),
        b(audio, offset + 9),
      ];
      if (sizes.some((value) => value > 127)) fail();
      const size =
        (b(audio, offset + 6) << 21) |
        (b(audio, offset + 7) << 14) |
        (b(audio, offset + 8) << 7) |
        b(audio, offset + 9);
      const footer = b(audio, offset + 3) === 4 && (b(audio, offset + 5) & 16) !== 0 ? 10 : 0;
      offset += 10 + size + footer;
      if (offset > audio.length) fail();
      continue;
    }
    if (audio.length - offset === 128 && audio.toString('latin1', offset, offset + 3) === 'TAG') {
      offset = audio.length;
      break;
    }
    if (
      offset + 4 > audio.length ||
      b(audio, offset) !== 255 ||
      (b(audio, offset + 1) & 224) !== 224
    )
      fail();
    const version = (b(audio, offset + 1) >> 3) & 3,
      layer = (b(audio, offset + 1) >> 1) & 3,
      bitrateIndex = b(audio, offset + 2) >> 4,
      sampleIndex = (b(audio, offset + 2) >> 2) & 3;
    if (
      version === 1 ||
      layer !== 1 ||
      bitrateIndex === 0 ||
      bitrateIndex === 15 ||
      sampleIndex === 3
    )
      fail();
    const rates =
      version === 3
        ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const bitrate = rates[bitrateIndex],
      base = [44100, 48000, 32000][sampleIndex];
    if (bitrate === undefined || base === undefined) fail();
    const rate = base / (version === 3 ? 1 : version === 2 ? 2 : 4),
      size =
        Math.floor(((version === 3 ? 144 : 72) * bitrate * 1000) / rate) +
        ((b(audio, offset + 2) >> 1) & 1);
    if (size < 4 || offset + size > audio.length) fail();
    offset += size;
    frames++;
  }
  if (frames < 2 || offset !== audio.length) fail();
}
function aac(audio: Buffer): void {
  let offset = 0,
    frames = 0;
  while (offset < audio.length) {
    if (
      offset + 7 > audio.length ||
      b(audio, offset) !== 255 ||
      (b(audio, offset + 1) & 246) !== 240 ||
      ((b(audio, offset + 2) >> 2) & 15) >= 13
    )
      fail();
    const header = (b(audio, offset + 1) & 1) !== 0 ? 7 : 9,
      size =
        ((b(audio, offset + 3) & 3) << 11) |
        (b(audio, offset + 4) << 3) |
        (b(audio, offset + 5) >> 5);
    if (size <= header || offset + size > audio.length) fail();
    offset += size;
    frames++;
  }
  if (!frames || offset !== audio.length) fail();
}
function ogg(audio: Buffer): void {
  let offset = 0,
    sequence = 0,
    serial: number | undefined,
    ended = false,
    pending = 0,
    packets = 0,
    codec: 'opus' | 'vorbis' | undefined;
  let prefix = Buffer.alloc(0);
  while (offset < audio.length) {
    if (
      ended ||
      offset + 27 > audio.length ||
      audio.toString('latin1', offset, offset + 4) !== 'OggS' ||
      b(audio, offset + 4) !== 0
    )
      fail();
    const flags = b(audio, offset + 5),
      pageSerial = audio.readUInt32LE(offset + 14),
      pageSequence = audio.readUInt32LE(offset + 18),
      segments = b(audio, offset + 26);
    if (
      (flags & 248) !== 0 ||
      pageSequence !== sequence ||
      ((flags & 1) !== 0) !== pending > 0 ||
      !segments ||
      offset + 27 + segments > audio.length
    )
      fail();
    if (sequence === 0) {
      if ((flags & 2) === 0) fail();
      serial = pageSerial;
    } else if ((flags & 2) !== 0 || pageSerial !== serial) fail();
    const header = offset + 27 + segments;
    let body = 0;
    for (let i = 0; i < segments; i++) body += b(audio, offset + 27 + i);
    const end = header + body;
    if (end > audio.length) fail();
    let crc = 0;
    for (let i = offset; i < end; i++) {
      crc ^= (i >= offset + 22 && i < offset + 26 ? 0 : b(audio, i)) << 24;
      for (let bit = 0; bit < 8; bit++)
        crc = (crc & 2147483648) !== 0 ? ((crc << 1) ^ 79764919) >>> 0 : (crc << 1) >>> 0;
    }
    if (crc >>> 0 !== audio.readUInt32LE(offset + 22)) fail();
    let cursor = header;
    for (let i = 0; i < segments; i++) {
      const length = b(audio, offset + 27 + i);
      if (prefix.length < 64)
        prefix = Buffer.concat([
          prefix,
          audio.subarray(cursor, cursor + Math.min(length, 64 - prefix.length)),
        ]);
      pending += length;
      cursor += length;
      if (length < 255) {
        if (!pending) fail();
        if (packets === 0) {
          if (prefix.toString('latin1', 0, 8) === 'OpusHead' && pending >= 19) codec = 'opus';
          else if (
            b(prefix, 0) === 1 &&
            prefix.toString('latin1', 1, 7) === 'vorbis' &&
            pending >= 30
          )
            codec = 'vorbis';
          else fail();
        } else if (
          codec === 'opus' &&
          packets === 1 &&
          prefix.toString('latin1', 0, 8) !== 'OpusTags'
        )
          fail();
        else if (
          codec === 'vorbis' &&
          packets === 1 &&
          (b(prefix, 0) !== 3 || prefix.toString('latin1', 1, 7) !== 'vorbis')
        )
          fail();
        else if (
          codec === 'vorbis' &&
          packets === 2 &&
          (b(prefix, 0) !== 5 || prefix.toString('latin1', 1, 7) !== 'vorbis')
        )
          fail();
        packets++;
        pending = 0;
        prefix = Buffer.alloc(0);
      }
    }
    if ((flags & 4) !== 0) {
      if (pending) fail();
      ended = true;
    }
    offset = end;
    sequence++;
  }
  if (!ended || pending || !codec || packets < (codec === 'opus' ? 3 : 4)) fail();
}
function audioBytes(value: unknown, max: number): Buffer {
  if (typeof value !== 'string' || !value.length || value.length % 4 !== 0) return fail();
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0,
    length = (value.length / 4) * 3 - padding;
  if (!length || length > max) return fail();
  for (let i = 0; i < value.length - padding; i++) {
    const c = value.charCodeAt(i);
    if (
      !(
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) ||
        c === 43 ||
        c === 47
      )
    )
      return fail();
  }
  for (let i = value.length - padding; i < value.length; i++) if (value[i] !== '=') return fail();
  const audio = Buffer.from(value, 'base64');
  if (audio.length !== length || audio.toString('base64') !== value) return fail();
  return audio;
}
const brand: unique symbol = Symbol('speechify-audio-capture');
export interface SpeechifyAudioCapture {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly target: typeof target;
  readonly voiceId: string;
}
const captures = new WeakMap<
  object,
  {
    readonly profile: SpeechifyAudioProfileV1;
    readonly request: z.infer<typeof requestSchema>;
    readonly modelId: string;
    readonly voiceId: string;
  }
>();
/** Pure native framing. A source-data/parser context is never admission, HMAC or credential authority. */
export function captureSpeechifyAudioRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): SpeechifyAudioCapture {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, profile.sourceId);
    if (
      row.modality !== 'audio' ||
      row.platform !== 'speechify' ||
      row.model_id !== models[profile.sourceId] ||
      row.enabled !== 1 ||
      new Set(profile.allowedVoiceInputs).size !== profile.allowedVoiceInputs.length ||
      new Set(profile.allowedFormats).size !== profile.allowedFormats.length
    )
      return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > profile.bounds.maxInputBytes) return fail();
    const request = freeze(requestSchema.parse(raw));
    unicode(request.input);
    if (
      request.model !== profile.clientModelAlias ||
      !profile.allowedVoiceInputs.includes(request.voice) ||
      !profile.allowedFormats.includes(request.format) ||
      request.input.length > profile.bounds.maxTextCharacters ||
      Buffer.byteLength(request.input) > profile.bounds.maxTextBytes
    )
      return fail();
    const voiceId = aliases.has(request.voice.toLowerCase()) ? 'alec' : request.voice,
      wire = JSON.stringify({
        model: row.model_id,
        input: request.input,
        voice_id: voiceId,
        audio_format: request.format,
      });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const capture: SpeechifyAudioCapture = freeze({
      [brand]: true as const,
      body: request,
      wire,
      voiceId,
      target: freeze(target),
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash({ version: 'source-speechify-request-v1', request }),
      profileFingerprint: hash({
        profile,
        row,
        target,
        voiceId,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        sourceModuleSha256: 'd1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f',
        providerModuleSha256: '3fa331821a438ece24763d67a397b9af50f3299646e242b23656012cad3660de',
      }),
    });
    captures.set(capture, { profile, request, modelId: row.model_id, voiceId });
    return capture;
  } catch {
    return fail();
  }
}
export interface SpeechifyAudioResponse {
  readonly clientModelAlias: string;
  readonly modelId: string;
  readonly voiceId: string;
  readonly format: z.infer<typeof formatSchema>;
  readonly audioBase64: string;
  readonly audioBytes: number;
  readonly contentType: (typeof mime)[keyof typeof mime];
  readonly usage: 'unknown';
  readonly modelScopeEvidence: 'request-bound-native-audio';
}
/** Structural parsing only, never playback/current provider validity or monetary settlement. */
export function decodeSpeechifyAudioResponse(
  capture: unknown,
  input: Uint8Array,
): SpeechifyAudioResponse {
  try {
    const state =
      typeof capture === 'object' && capture !== null ? captures.get(capture) : undefined;
    if (
      !state ||
      !(input instanceof Uint8Array) ||
      input.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const data = object(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(input))),
    );
    if (
      (data.error !== undefined && data.error !== null) ||
      data.audio_format !== state.request.format ||
      (data.model !== undefined && data.model !== state.modelId) ||
      (data.voice_id !== undefined && data.voice_id !== state.voiceId)
    )
      return fail();
    const audio = audioBytes(data.audio_data, state.profile.bounds.maxAudioBytes);
    switch (state.request.format) {
      case 'mp3':
        mp3(audio);
        break;
      case 'wav':
        wav(audio);
        break;
      case 'ogg':
        ogg(audio);
        break;
      case 'aac':
        aac(audio);
        break;
    }
    const result: SpeechifyAudioResponse = freeze({
      clientModelAlias: state.profile.clientModelAlias,
      modelId: state.modelId,
      voiceId: state.voiceId,
      format: state.request.format,
      audioBase64: audio.toString('base64'),
      audioBytes: audio.length,
      contentType: mime[state.request.format],
      usage: 'unknown',
      modelScopeEvidence: 'request-bound-native-audio',
    });
    if (Buffer.byteLength(JSON.stringify(result)) > state.profile.bounds.maxProjectionBytes)
      return fail();
    return result;
  } catch {
    return fail();
  }
}
