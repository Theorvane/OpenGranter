// Adapted from MIT FreeLLMAPI cd65d648 services/media.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const models = {
  '7': 'gemini-2.5-flash-preview-tts',
  '8': 'gemini-3.1-flash-tts-preview',
  '14': 'gemini-3.8-live',
  '15': 'gemini-3.8-live-extended-thinking',
  '20': 'gemini-3.8-flash-tts',
  '21': 'gemini-3.8-flash-lite-tts',
} as const;
export type GoogleAudioSourceId = keyof typeof models;
export type GoogleAudioSamePlatformCredentialRowRef = 'credential-row-7';
const GOOGLE_AUDIO_CREDENTIAL_ROW_REF: GoogleAudioSamePlatformCredentialRowRef = 'credential-row-7';
const voices = [
  'Zephyr',
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Leda',
  'Orus',
  'Aoede',
  'Callirrhoe',
  'Autonoe',
  'Enceladus',
  'Iapetus',
  'Umbriel',
  'Algieba',
  'Despina',
  'Erinome',
  'Algenib',
  'Rasalgethi',
  'Laomedeia',
  'Achernar',
  'Alnilam',
  'Schedar',
  'Gacrux',
  'Pulcherrima',
  'Achird',
  'Zubenelgenubi',
  'Vindemiatrix',
  'Sadachbia',
  'Sadaltager',
  'Sulafat',
] as const;
const bytes = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-google-inline-audio-v1'),
  sourceId: z.enum(['7', '8', '14', '15', '20', '21']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto'),
  voiceName: z.enum(voices),
  sampleRate: z.number().int().min(8000).max(192000),
  nativeOutput: z.enum(['pcm16-mono', 'wav-pcm16-mono']),
  bounds: z.strictObject({
    maxInputBytes: bytes,
    maxTextBytes: bytes,
    maxTextCharacters: z.number().int().min(1).max(1000000),
    maxWireBytes: bytes,
    maxResponseBytes: bytes,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxBase64Bytes: bytes,
    maxAudioBytes: bytes,
    maxWavBytes: bytes,
    maxSamples: z.number().int().min(1).max(8388608),
    maxDurationMillis: z.number().int().min(1).max(3600000),
    maxProjectionBytes: bytes,
  }),
});
export type GoogleAudioProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  input: z.string().min(1).max(1000000),
  voice: z.enum(voices),
  format: z.literal('wav'),
});
export class InvalidGoogleAudioProtocol extends Error {
  constructor() {
    super('Invalid Google inline audio protocol');
    this.name = 'InvalidGoogleAudioProtocol';
  }
}
function fail(): never {
  throw new InvalidGoogleAudioProtocol();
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
function sha(v: string | Uint8Array): string {
  return createHash('sha256').update(v).digest('hex');
}
function unicode(v: string): void {
  for (const ch of v) {
    const p = ch.codePointAt(0);
    if (p !== undefined && p >= 55296 && p <= 57343) fail();
  }
}
const brand: unique symbol = Symbol('source-google-inline-audio');
export interface GoogleAudioRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly sourceId: GoogleAudioSourceId;
  readonly sourceModelId: (typeof models)[GoogleAudioSourceId];
  readonly target: {
    readonly origin: 'https://generativelanguage.googleapis.com';
    readonly path: string;
    readonly method: 'POST';
    readonly headerNames: readonly string[];
  };
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly samePlatformCredentialRowRef: GoogleAudioSamePlatformCredentialRowRef;
  readonly keyBinding: 'unassigned-null-source-key';
}
const captures = new WeakMap<object, { profile: GoogleAudioProfileV1; model: string }>();
/** Historical source request DATA only, never native availability, credential selection or approval. */
export function captureGoogleAudioRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): GoogleAudioRequest {
  try {
    const p = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, p.sourceId),
      model = models[p.sourceId],
      raw = plain(input);
    if (
      row.platform !== 'google' ||
      row.modality !== 'audio' ||
      row.model_id !== model ||
      row.enabled !== 1 ||
      row.keyRef !== null
    )
      return fail();
    if (Buffer.byteLength(canonical(raw)) > p.bounds.maxInputBytes) return fail();
    const body = freeze(requestSchema.parse(raw));
    for (const text of [body.model, body.input, body.voice, p.clientModelAlias]) unicode(text);
    if (
      body.model !== p.clientModelAlias ||
      body.voice !== p.voiceName ||
      !body.input.trim() ||
      body.input.length > p.bounds.maxTextCharacters ||
      Buffer.byteLength(body.input) > p.bounds.maxTextBytes
    )
      return fail();
    const wire = JSON.stringify({
      contents: [{ parts: [{ text: body.input }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: body.voice } } },
      },
    });
    if (Buffer.byteLength(wire) > p.bounds.maxWireBytes) return fail();
    const c: GoogleAudioRequest = freeze({
      [brand]: true as const,
      body,
      sourceId: p.sourceId,
      sourceModelId: model,
      target: {
        origin: 'https://generativelanguage.googleapis.com',
        path: `/v1beta/models/${model}:generateContent`,
        method: 'POST',
        headerNames: ['Content-Type', 'x-goog-api-key'],
      },
      wire,
      wireDigest: sha(wire),
      requestDigest: sha(canonical(body)),
      profileFingerprint: sha(canonical({ profile: p, row, evidence: SOURCE_MEDIA_ROWS_SHA256 })),
      samePlatformCredentialRowRef: GOOGLE_AUDIO_CREDENTIAL_ROW_REF,
      keyBinding: 'unassigned-null-source-key',
    });
    captures.set(c, { profile: p, model });
    return c;
  } catch {
    return fail();
  }
}
function samples(size: number, p: GoogleAudioProfileV1): number {
  const count = size / 2,
    numerator = count * 1000,
    maxNumerator = p.bounds.maxDurationMillis * p.sampleRate;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > p.bounds.maxSamples ||
    size > p.bounds.maxAudioBytes ||
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(maxNumerator) ||
    numerator > maxNumerator
  )
    return fail();
  return count;
}
function wrapPcm(pcm: Buffer, p: GoogleAudioProfileV1): Buffer {
  samples(pcm.length, p);
  if (pcm.length + 44 > p.bounds.maxWavBytes || pcm.length + 36 > 4294967295) return fail();
  const h = Buffer.alloc(44);
  h.write('RIFF');
  h.writeUInt32LE(pcm.length + 36, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(p.sampleRate, 24);
  h.writeUInt32LE(p.sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
/** Narrow supplied WAV facet: exactly fmt16 or fmt18/zero extension followed by one data chunk. */
function wavSamples(wav: Buffer, p: GoogleAudioProfileV1): number {
  if (
    wav.length < 46 ||
    wav.length > p.bounds.maxWavBytes ||
    wav.toString('latin1', 0, 4) !== 'RIFF' ||
    wav.toString('latin1', 8, 12) !== 'WAVE' ||
    wav.readUInt32LE(4) + 8 !== wav.length ||
    wav.toString('latin1', 12, 16) !== 'fmt '
  )
    return fail();
  const fmt = wav.readUInt32LE(16),
    dataOffset = 20 + fmt;
  if (
    ![16, 18].includes(fmt) ||
    dataOffset + 8 > wav.length ||
    (fmt === 18 && wav.readUInt16LE(36) !== 0) ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt32LE(24) !== p.sampleRate ||
    wav.readUInt32LE(28) !== p.sampleRate * 2 ||
    wav.readUInt16LE(32) !== 2 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('latin1', dataOffset, dataOffset + 4) !== 'data'
  )
    return fail();
  const size = wav.readUInt32LE(dataOffset + 4);
  if (size + dataOffset + 8 !== wav.length) return fail();
  return samples(size, p);
}
export interface GoogleInlineAudioResponse {
  readonly kind: 'google-inline-audio-observation';
  readonly sourceId: string;
  readonly sourceModelId: string;
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-match';
  readonly audioBase64: string;
  readonly contentType: 'audio/wav';
  readonly audioSha256: string;
  readonly sampleRate: number;
  readonly samples: number;
  readonly framing: 'source-assumed-pcm16-mono-wrapped' | 'supplied-pcm16-mono-wav-preserved';
  readonly usage: 'unknown';
  readonly nativeUsage: {
    readonly state: 'absent' | 'null' | 'empty' | 'partial' | 'reported';
    readonly counts?: Readonly<Record<string, number>>;
  };
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly providerByteProvenance: 'not-established';
}
function usage(body: Record<string, unknown>): GoogleInlineAudioResponse['nativeUsage'] {
  if (body.usageMetadata === undefined) return { state: 'absent' };
  if (body.usageMetadata === null) return { state: 'null' };
  const raw = object(body.usageMetadata),
    counts: Record<string, number> = {};
  for (const key of ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount']) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return fail();
    counts[key] = value;
  }
  return {
    state:
      Object.keys(raw).length === 0
        ? 'empty'
        : Object.keys(counts).length === 3
          ? 'reported'
          : 'partial',
    counts,
  };
}
/** Supplied bytes only; STOP/identity/usage observations do not establish execution or billing. */
export function decodeGoogleInlineAudio(
  capture: unknown,
  input: Uint8Array,
): GoogleInlineAudioResponse {
  try {
    const state =
      capture !== null && typeof capture === 'object' ? captures.get(capture) : undefined;
    if (!state) return fail();
    const p = state.profile,
      b = p.bounds,
      body = decodeSourceDecisionJson(input, {
        maxResponseBytes: b.maxResponseBytes,
        maxJsonDepth: b.maxJsonDepth,
        maxJsonNodes: b.maxJsonNodes,
      });
    if (
      (body.error !== undefined && body.error !== null) ||
      (body.errors !== undefined && body.errors !== null) ||
      body.promptFeedback !== undefined ||
      body.status !== undefined ||
      body.partial !== undefined ||
      (body.model !== undefined && body.model !== state.model) ||
      (body.modelVersion !== undefined && body.modelVersion !== state.model) ||
      !Array.isArray(body.candidates) ||
      body.candidates.length !== 1
    )
      return fail();
    const candidate = object(body.candidates[0]),
      content = object(candidate.content);
    if (
      Object.keys(candidate).some((key) => !['content', 'index', 'finishReason'].includes(key)) ||
      Object.keys(content).some((key) => !['role', 'parts'].includes(key)) ||
      candidate.finishReason !== 'STOP' ||
      (candidate.index !== undefined && candidate.index !== 0) ||
      (content.role !== undefined && content.role !== 'model') ||
      !Array.isArray(content.parts) ||
      content.parts.length !== 1
    )
      return fail();
    const part = object(content.parts[0]);
    if (Object.keys(part).length !== 1 || part.inlineData === undefined) return fail();
    const inline = object(part.inlineData),
      encoded = inline.data,
      mime = inline.mimeType;
    if (
      Object.keys(inline).some((k) => !['data', 'mimeType'].includes(k)) ||
      typeof encoded !== 'string' ||
      !encoded ||
      Buffer.byteLength(encoded) > b.maxBase64Bytes ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded) ||
      typeof mime !== 'string'
    )
      return fail();
    const audio = Buffer.from(encoded, 'base64');
    if (
      audio.length > Math.max(b.maxAudioBytes, b.maxWavBytes) ||
      audio.toString('base64') !== encoded
    )
      return fail();
    let output: Buffer, count: number;
    if (p.nativeOutput === 'pcm16-mono') {
      const match = /^audio\/L16;(?:codec=pcm;)?rate=([1-9][0-9]{0,5})$/u.exec(mime);
      if (
        !match ||
        Number(match[1]) !== p.sampleRate ||
        (audio.length >= 12 &&
          audio.toString('latin1', 0, 4) === 'RIFF' &&
          audio.toString('latin1', 8, 12) === 'WAVE')
      )
        return fail();
      count = samples(audio.length, p);
      output = wrapPcm(audio, p);
    } else {
      if (!['audio/wav', 'audio/x-wav'].includes(mime)) return fail();
      count = wavSamples(audio, p);
      output = audio;
    }
    const result: GoogleInlineAudioResponse = {
      kind: 'google-inline-audio-observation',
      sourceId: p.sourceId,
      sourceModelId: state.model,
      modelIdentity:
        body.model === undefined && body.modelVersion === undefined
          ? 'request-bound-not-returned'
          : 'returned-match',
      audioBase64: output.toString('base64'),
      contentType: 'audio/wav',
      audioSha256: sha(output),
      sampleRate: p.sampleRate,
      samples: count,
      framing:
        p.nativeOutput === 'pcm16-mono'
          ? 'source-assumed-pcm16-mono-wrapped'
          : 'supplied-pcm16-mono-wav-preserved',
      usage: 'unknown',
      nativeUsage: usage(body),
      quality: 'not-measured',
      completion: 'not-established',
      providerByteProvenance: 'not-established',
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
