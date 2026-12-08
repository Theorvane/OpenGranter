// Adapted from MIT FreeLLMAPI cd65d648 services/media.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const sourceCeiling = 26214400;
const fileBound = z.number().int().min(1).max(sourceCeiling),
  jsonBound = z.number().int().min(1).max(16777216);
const profileSchema = z.strictObject({
  version: z.literal('source-multipart-transcription-v1'),
  sourceId: z.enum(['33', '34', '38', '40', '41', '44']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto' && v !== 'whisper-1'),
  language: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/iu),
  boundary: z.string().regex(/^[a-z0-9_-]{12,60}$/iu),
  inputFacet: z.strictObject({
    version: z.literal('finalized-pcm16-wav-v1'),
    channels: z.union([z.literal(1), z.literal(2)]),
    sampleRate: z.number().int().min(1).max(384000),
  }),
  groqOptions: z
    .strictObject({
      allowPrompt: z.boolean(),
      minTemperature: z.number().min(-1000).max(1000),
      maxTemperature: z.number().min(-1000).max(1000),
    })
    .optional(),
  bounds: z.strictObject({
    maxInputBytes: fileBound,
    maxMetadataBytes: jsonBound,
    maxFileBytes: fileBound,
    maxWireBytes: fileBound,
    maxWaveChunks: z.number().int().min(1).max(1000),
    maxFilenameBytes: z.number().int().min(1).max(128),
    maxLanguageBytes: z.number().int().min(1).max(64),
    maxPromptBytes: jsonBound,
    maxPromptCharacters: z.number().int().min(1).max(1000000),
    maxResponseBytes: jsonBound,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxTranscriptBytes: jsonBound,
    maxTranscriptCharacters: z.number().int().min(1).max(10000000),
    maxResponseLanguageBytes: jsonBound,
    maxProjectionBytes: jsonBound,
  }),
});
export type MultipartTranscriptionProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  filename: z.string().regex(/^[a-z0-9._-]{1,128}$/iu),
  mimeType: z.literal('audio/wav'),
  language: z.string().min(1).max(64),
  responseFormat: z.enum(['json', 'text']),
  prompt: z.string().min(1).max(1000000).optional(),
  temperature: z.number().optional(),
});
const specs = {
  '33': {
    platform: 'groq',
    model: 'whisper-large-v3-turbo',
    origin: 'https://api.groq.com',
    path: '/openai/v1/audio/transcriptions',
    credentialRowRef: 'credential-row-5',
  },
  '34': {
    platform: 'groq',
    model: 'whisper-large-v3',
    origin: 'https://api.groq.com',
    path: '/openai/v1/audio/transcriptions',
    credentialRowRef: 'credential-row-5',
  },
  '38': {
    platform: 'cohere',
    model: 'cohere-transcribe-arabic-07-2026',
    origin: 'https://api.cohere.com',
    path: '/v2/audio/transcriptions',
    credentialRowRef: 'credential-row-15',
  },
  '44': {
    platform: 'cohere',
    model: 'cohere-transcribe-03-2026',
    origin: 'https://api.cohere.com',
    path: '/v2/audio/transcriptions',
    credentialRowRef: 'credential-row-15',
  },
  '40': {
    platform: 'ovh',
    model: 'whisper-large-v3',
    origin: 'https://oai.endpoints.kepler.ai.cloud.ovh.net',
    path: '/v1/audio/transcriptions',
    credentialRowRef: 'credential-row-3',
  },
  '41': {
    platform: 'ovh',
    model: 'whisper-large-v3-turbo',
    origin: 'https://oai.endpoints.kepler.ai.cloud.ovh.net',
    path: '/v1/audio/transcriptions',
    credentialRowRef: 'credential-row-3',
  },
} as const;
export class InvalidMultipartTranscriptionProtocol extends Error {
  constructor() {
    super('Invalid multipart transcription protocol');
    this.name = 'InvalidMultipartTranscriptionProtocol';
  }
}
function fail(): never {
  throw new InvalidMultipartTranscriptionProtocol();
}
function _object(v: unknown): Record<string, unknown> {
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
function unicode(v: string): void {
  for (const ch of v) {
    const point = ch.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) fail();
  }
}
function wave(file: Buffer, p: MultipartTranscriptionProfileV1): void {
  if (
    file.length <= 44 ||
    file.toString('latin1', 0, 4) !== 'RIFF' ||
    file.toString('latin1', 8, 12) !== 'WAVE' ||
    file.readUInt32LE(4) !== file.length - 8
  )
    fail();
  let offset = 12,
    chunks = 0,
    fmt: Buffer | undefined,
    data: Buffer | undefined;
  while (offset < file.length) {
    if (++chunks > p.bounds.maxWaveChunks || offset + 8 > file.length) fail();
    const id = file.toString('latin1', offset, offset + 4),
      size = file.readUInt32LE(offset + 4),
      end = offset + 8 + size;
    if (end > file.length) fail();
    if (id === 'fmt ') {
      if (fmt) fail();
      fmt = file.subarray(offset + 8, end);
    }
    if (id === 'data') {
      if (data) fail();
      data = file.subarray(offset + 8, end);
    }
    offset = end + (size % 2);
    if (offset > file.length) fail();
  }
  if (
    offset !== file.length ||
    !fmt ||
    ![16, 18].includes(fmt.length) ||
    (fmt.length === 18 && fmt.readUInt16LE(16) !== 0) ||
    !data?.length ||
    fmt.readUInt16LE(0) !== 1 ||
    fmt.readUInt16LE(14) !== 16
  )
    fail();
  const channels = fmt.readUInt16LE(2),
    rate = fmt.readUInt32LE(4),
    align = fmt.readUInt16LE(12);
  if (
    channels !== p.inputFacet.channels ||
    rate !== p.inputFacet.sampleRate ||
    align !== channels * 2 ||
    fmt.readUInt32LE(8) !== rate * align ||
    data.length % align !== 0
  )
    fail();
}
const brand: unique symbol = Symbol('source-multipart-transcription');
type Spec = (typeof specs)[keyof typeof specs];
type Target = {
  readonly origin: string;
  readonly path: string;
  readonly method: 'POST';
  readonly authScheme: 'bearer' | 'none-in-source-protocol';
  readonly headerNames: readonly string[];
};
export interface MultipartTranscriptionRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly sourceId: string;
  readonly sourceModelId: string;
  readonly sourcePlatform: 'groq' | 'cohere' | 'ovh';
  readonly samePlatformCredentialRowRef: string;
  readonly keyBinding: 'unassigned-null-source-key';
  readonly target: Target;
  readonly wireBytes: number;
  readonly fileBytes: number;
  readonly fileSha256: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly inputQuality: 'not-measured';
}
const captures = new WeakMap<
  object,
  {
    profile: MultipartTranscriptionProfileV1;
    body: z.infer<typeof requestSchema>;
    spec: Spec;
    wire: Buffer;
  }
>();
/** Source framing only; caller profiles, header names and private data identity are not admission. */
export function captureMultipartTranscriptionRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
  bytes: Uint8Array,
): MultipartTranscriptionRequest {
  try {
    const p = freeze(profileSchema.parse(plain(proposal))),
      b = p.bounds,
      spec = specs[p.sourceId],
      row = readSourceMediaEvidenceRow(evidence, p.sourceId);
    if (
      row.modality !== 'transcription' ||
      row.platform !== spec.platform ||
      row.model_id !== spec.model ||
      row.enabled !== 1 ||
      row.keyRef !== null ||
      row.publicMetadata.maxBytes !== sourceCeiling
    )
      return fail();
    if (!/^[\x21-\x7e]+$/u.test(p.boundary) || !/^[\x21-\x7e]+$/u.test(p.language)) return fail();
    if (
      (spec.platform === 'groq') !== (p.groqOptions !== undefined) ||
      (p.groqOptions && p.groqOptions.minTemperature > p.groqOptions.maxTemperature)
    )
      return fail();
    const raw = plain(input),
      metadataBytes = Buffer.byteLength(canonical(raw));
    if (
      metadataBytes > b.maxMetadataBytes ||
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength > b.maxFileBytes ||
      bytes.byteLength > sourceCeiling ||
      metadataBytes + bytes.byteLength > b.maxInputBytes
    )
      return fail();
    const body = freeze(requestSchema.parse(raw));
    if (!/^[\x21-\x7e]+$/u.test(body.filename)) return fail();
    for (const value of [
      body.model,
      body.filename,
      body.language,
      p.clientModelAlias,
      ...(body.prompt === undefined ? [] : [body.prompt]),
    ])
      unicode(value);
    if (
      body.model !== p.clientModelAlias ||
      body.language !== p.language ||
      Buffer.byteLength(body.language) > b.maxLanguageBytes ||
      Buffer.byteLength(body.filename) > b.maxFilenameBytes ||
      body.filename === '.' ||
      body.filename === '..'
    )
      return fail();
    if (
      body.prompt !== undefined &&
      (!p.groqOptions?.allowPrompt ||
        body.prompt.length > b.maxPromptCharacters ||
        Buffer.byteLength(body.prompt) > b.maxPromptBytes)
    )
      return fail();
    if (
      body.temperature !== undefined &&
      (!p.groqOptions ||
        !Number.isFinite(body.temperature) ||
        body.temperature < p.groqOptions.minTemperature ||
        body.temperature > p.groqOptions.maxTemperature)
    )
      return fail();
    const file = Buffer.from(bytes);
    wave(file, p);
    const marker = Buffer.from(p.boundary);
    if (file.includes(marker)) return fail();
    const parts: Buffer[] = [];
    function text(name: string, value: string): void {
      const normalized = value.replace(/\r\n|\r|\n/gu, '\r\n');
      if (Buffer.from(normalized).includes(marker)) fail();
      parts.push(
        Buffer.from(
          `--${p.boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${normalized}\r\n`,
        ),
      );
    }
    function upload(): void {
      parts.push(
        Buffer.from(
          `--${p.boundary}\r\nContent-Disposition: form-data; name="file"; filename="${body.filename}"\r\nContent-Type: audio/wav\r\n\r\n`,
        ),
        file,
        Buffer.from('\r\n'),
      );
    }
    if (spec.platform === 'groq') {
      upload();
      text('model', spec.model);
      text('language', body.language);
      if (body.prompt !== undefined) text('prompt', body.prompt);
      if (body.temperature !== undefined) text('temperature', String(body.temperature));
      text('response_format', 'json');
    } else {
      text('model', spec.model);
      text('language', body.language);
      upload();
    }
    parts.push(Buffer.from(`--${p.boundary}--\r\n`));
    const total = parts.reduce((n, part) => n + part.length, 0);
    if (total > b.maxWireBytes || total > sourceCeiling) return fail();
    const wire = Buffer.concat(parts, total);
    const target: Target = freeze({
      origin: spec.origin,
      path: spec.path,
      method: 'POST',
      authScheme: spec.platform === 'ovh' ? 'none-in-source-protocol' : 'bearer',
      headerNames: spec.platform === 'ovh' ? ['Content-Type'] : ['Authorization', 'Content-Type'],
    });
    const fileSha256 = createHash('sha256').update(file).digest('hex'),
      wireDigest = createHash('sha256').update(wire).digest('hex');
    const capture: MultipartTranscriptionRequest = freeze({
      [brand]: true as const,
      body,
      sourceId: p.sourceId,
      sourceModelId: spec.model,
      sourcePlatform: spec.platform,
      samePlatformCredentialRowRef: spec.credentialRowRef,
      keyBinding: 'unassigned-null-source-key',
      target,
      wireBytes: wire.length,
      fileBytes: file.length,
      fileSha256,
      wireDigest,
      requestDigest: hash({ body, fileSha256, fileBytes: file.length, wireDigest }),
      profileFingerprint: hash({
        profile: p,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        mediaModuleSha256: 'd1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f',
        jsonDependencySha256: '2e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13',
      }),
      inputQuality: 'not-measured',
    });
    captures.set(capture, { profile: p, body, spec, wire });
    return capture;
  } catch {
    return fail();
  }
}
function state(capture: unknown) {
  const value = capture !== null && typeof capture === 'object' ? captures.get(capture) : undefined;
  if (!value) return fail();
  return value;
}
/** Returns a fresh mutable COPY of untrusted wire data, never a transport/approval handle. */
export function encodeMultipartTranscriptionRequest(capture: unknown): {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly wireDigest: string;
} {
  try {
    const value = state(capture),
      bytes = new Uint8Array(value.wire.length);
    bytes.set(value.wire);
    return Object.freeze({
      bytes,
      contentType: `multipart/form-data; boundary=${value.profile.boundary}`,
      wireDigest: createHash('sha256').update(value.wire).digest('hex'),
    });
  } catch {
    return fail();
  }
}
type Observation<T> = { readonly state: 'absent' | 'null' | 'reported'; readonly value?: T };
export interface MultipartTranscriptionResponse {
  readonly kind: 'native-transcription-observation';
  readonly requestedFormat: 'json' | 'text';
  readonly text: string;
  readonly sourceId: string;
  readonly sourceModelId: string;
  readonly sourcePlatform: 'groq' | 'cohere' | 'ovh';
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-match';
  readonly language: Observation<string>;
  readonly languageCompliance: 'not-measured';
  readonly duration: Observation<number> & { readonly unit: 'not-established' };
  readonly segments: 'absent' | 'null' | 'empty';
  readonly usage: 'unknown';
  readonly nativeUsage: 'absent' | 'null' | 'present-uninterpreted';
  readonly completion: 'not-established';
  readonly uninterpretedNativeFields: number;
}
/** Text/metadata observations only, not provider completion, billed usage or publication. */
export function decodeMultipartTranscriptionResponse(
  capture: unknown,
  input: Uint8Array,
): MultipartTranscriptionResponse {
  try {
    const s = state(capture),
      b = s.profile.bounds;
    const data = decodeSourceDecisionJson(input, {
      maxResponseBytes: b.maxResponseBytes,
      maxJsonDepth: b.maxJsonDepth,
      maxJsonNodes: b.maxJsonNodes,
    });
    if (
      (data.error !== undefined && data.error !== null) ||
      (data.errors !== undefined && data.errors !== null) ||
      typeof data.text !== 'string' ||
      Buffer.byteLength(data.text) > b.maxTranscriptBytes ||
      data.text.length > b.maxTranscriptCharacters
    )
      return fail();
    if (data.model !== undefined && data.model !== s.spec.model) return fail();
    let language: Observation<string> = { state: 'absent' };
    if (data.language === null) language = { state: 'null' };
    else if (data.language !== undefined) {
      if (
        typeof data.language !== 'string' ||
        Buffer.byteLength(data.language) > b.maxResponseLanguageBytes
      )
        return fail();
      language = { state: 'reported', value: data.language };
    }
    let duration: MultipartTranscriptionResponse['duration'] = {
      state: 'absent',
      unit: 'not-established',
    };
    if (data.duration === null) duration = { state: 'null', unit: 'not-established' };
    else if (data.duration !== undefined) {
      if (typeof data.duration !== 'number' || !Number.isFinite(data.duration) || data.duration < 0)
        return fail();
      duration = { state: 'reported', unit: 'not-established', value: data.duration };
    }
    let segments: MultipartTranscriptionResponse['segments'] = 'absent';
    if (data.segments === null) segments = 'null';
    else if (data.segments !== undefined) {
      if (!Array.isArray(data.segments) || data.segments.length !== 0) return fail();
      segments = 'empty';
    }
    // Unknown async/partial control fields cannot masquerade as the supported synchronous facet.
    if (data.status !== undefined || data.partial !== undefined || data.truncated !== undefined)
      return fail();
    const known = ['text', 'model', 'language', 'duration', 'segments', 'usage', 'error', 'errors'];
    const result: MultipartTranscriptionResponse = {
      kind: 'native-transcription-observation',
      requestedFormat: s.body.responseFormat,
      text: data.text,
      sourceId: s.profile.sourceId,
      sourceModelId: s.spec.model,
      sourcePlatform: s.spec.platform,
      modelIdentity: data.model === undefined ? 'request-bound-not-returned' : 'returned-match',
      language,
      languageCompliance: 'not-measured',
      duration,
      segments,
      usage: 'unknown',
      nativeUsage:
        data.usage === undefined
          ? 'absent'
          : data.usage === null
            ? 'null'
            : 'present-uninterpreted',
      completion: 'not-established',
      uninterpretedNativeFields: Object.keys(data).filter((key) => !known.includes(key)).length,
    };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
