// Adapted from MIT FreeLLMAPI cd65d648 services/media.ts/electronhub.ts.
// Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { decodeSourceDecisionJson } from './source-decision-choice-noul.ts';
import { readSourceMediaEvidenceRow, SOURCE_MEDIA_ROWS_SHA256 } from './source-media-evidence.ts';

const byteBound = z.number().int().min(1).max(16777216),
  rasterBound = z.number().int().min(1).max(83886080);
const profileSchema = z.strictObject({
  version: z.literal('source-electronhub-inline-png-v1'),
  sourceId: z.enum(['47', '48']),
  clientModelAlias: z
    .string()
    .min(1)
    .max(512)
    .refine((v) => v !== 'auto'),
  width: z.number().int().min(1).max(16384),
  height: z.number().int().min(1).max(16384),
  bounds: z.strictObject({
    maxInputBytes: byteBound,
    maxPromptBytes: byteBound,
    maxPromptCharacters: z.number().int().min(1).max(1000000),
    maxWireBytes: byteBound,
    maxResponseBytes: byteBound,
    maxJsonDepth: z.number().int().min(1).max(64),
    maxJsonNodes: z.number().int().min(1).max(20000),
    maxBase64Bytes: byteBound,
    maxImageBytes: byteBound,
    maxCompressedBytes: byteBound,
    maxInflatedBytes: rasterBound,
    maxRasterBytes: rasterBound,
    maxPixels: z.number().int().min(1).max(16777216),
    maxChunks: z.number().int().min(1).max(10000),
    maxChunkBytes: byteBound,
    maxProjectionBytes: byteBound,
  }),
});
export type ElectronHubImageProfileV1 = z.infer<typeof profileSchema>;
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  prompt: z.string().min(1).max(1000000),
  n: z.literal(1),
  size: z.string().min(1).max(64),
  responseFormat: z.literal('b64_json'),
});
const specs = { '47': 'flux-2-flex', '48': 'realvisxl-5.0' } as const;
export class InvalidElectronHubImageProtocol extends Error {
  constructor() {
    super('Invalid ElectronHub inline image protocol');
    this.name = 'InvalidElectronHubImageProtocol';
  }
}
function fail(): never {
  throw new InvalidElectronHubImageProtocol();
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
function hash(v: unknown): string {
  return createHash('sha256').update(canonical(v)).digest('hex');
}
function unicode(v: string): void {
  for (const ch of v) {
    const point = ch.codePointAt(0);
    if (point !== undefined && point >= 55296 && point <= 57343) fail();
  }
}
const target = freeze({
  origin: 'https://api.electronhub.ai',
  path: '/v1/images/generations',
  method: 'POST',
  authScheme: 'bearer',
  headerNames: ['Content-Type', 'Authorization'],
} as const);
const brand: unique symbol = Symbol('source-electronhub-inline-image');
export interface ElectronHubImageRequest {
  readonly [brand]: true;
  readonly body: z.infer<typeof requestSchema>;
  readonly sourceId: string;
  readonly sourceModelId: string;
  readonly target: typeof target;
  readonly wire: string;
  readonly wireDigest: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
  readonly samePlatformCredentialRowRef: 'credential-row-40';
  readonly keyBinding: 'unassigned-null-source-key';
}
const captures = new WeakMap<
  object,
  { profile: ElectronHubImageProfileV1; body: z.infer<typeof requestSchema>; model: string }
>();
/** Pure source request data, never a guaranteed output format, credential health or route approval. */
export function captureElectronHubImageRequest(
  evidence: unknown,
  proposal: unknown,
  input: unknown,
): ElectronHubImageRequest {
  try {
    const p = freeze(profileSchema.parse(plain(proposal))),
      row = readSourceMediaEvidenceRow(evidence, p.sourceId),
      model = specs[p.sourceId],
      b = p.bounds;
    if (
      row.modality !== 'image' ||
      row.platform !== 'electronhub' ||
      row.model_id !== model ||
      row.enabled !== 1 ||
      row.keyRef !== null
    )
      return fail();
    const pixels = p.width * p.height;
    if (!Number.isSafeInteger(pixels) || pixels > b.maxPixels) return fail();
    const raw = plain(input);
    if (Buffer.byteLength(canonical(raw)) > b.maxInputBytes) return fail();
    const body = freeze(requestSchema.parse(raw));
    for (const value of [body.model, body.prompt, body.size, p.clientModelAlias]) unicode(value);
    if (
      body.model !== p.clientModelAlias ||
      !body.prompt.trim() ||
      body.prompt.length > b.maxPromptCharacters ||
      Buffer.byteLength(body.prompt) > b.maxPromptBytes ||
      body.size !== `${p.width}x${p.height}`
    )
      return fail();
    const wire = JSON.stringify({
      model,
      prompt: body.prompt,
      n: 1,
      size: body.size,
      response_format: 'b64_json',
    });
    if (Buffer.byteLength(wire) > b.maxWireBytes) return fail();
    const capture: ElectronHubImageRequest = freeze({
      [brand]: true as const,
      body,
      sourceId: p.sourceId,
      sourceModelId: model,
      target,
      wire,
      wireDigest: createHash('sha256').update(wire).digest('hex'),
      requestDigest: hash(body),
      profileFingerprint: hash({
        profile: p,
        row,
        target,
        sourceRowsSha256: SOURCE_MEDIA_ROWS_SHA256,
        mediaSha256: 'd1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f',
        providerSha256: '40fc16832068bc50dcdfdc46cda6e3fb86759bd3d5b6e9f628ba285b2c9f92c2',
      }),
      samePlatformCredentialRowRef: 'credential-row-40',
      keyBinding: 'unassigned-null-source-key',
    });
    captures.set(capture, { profile: p, body, model });
    return capture;
  } catch {
    return fail();
  }
}
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const entry = crcTable[(crc ^ byte) & 255];
    if (entry === undefined) return fail();
    crc = (entry ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c,
    pa = Math.abs(p - a),
    pb = Math.abs(p - b),
    pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
export interface InlinePngObservation {
  readonly b64_json: string;
  readonly format: 'png';
  readonly width: number;
  readonly height: number;
  readonly channels: 3 | 4;
  readonly pixels: number;
  readonly encodedBytes: number;
  readonly compressedBytes: number;
  readonly inflatedBytes: number;
  readonly rasterBytes: number;
  readonly encodedSha256: string;
  readonly rasterSha256: string;
  readonly ancillaryChunks: number;
}
function png(encoded: Buffer, b64: string, p: ElectronHubImageProfileV1): InlinePngObservation {
  const b = p.bounds,
    signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    encoded.length > b.maxImageBytes ||
    encoded.length < 45 ||
    !encoded.subarray(0, 8).equals(signature)
  )
    return fail();
  let offset = 8,
    chunks = 0,
    seenHeader = false,
    seenEnd = false,
    dataStarted = false,
    dataClosed = false,
    channels: 3 | 4 = 3,
    compressedBytes = 0,
    ancillaryChunks = 0;
  const parts: Buffer[] = [];
  while (offset < encoded.length) {
    if (++chunks > b.maxChunks || offset + 12 > encoded.length) return fail();
    const size = encoded.readUInt32BE(offset),
      end = offset + 12 + size,
      type = encoded.toString('latin1', offset + 4, offset + 8);
    if (
      size > b.maxChunkBytes ||
      !Number.isSafeInteger(end) ||
      end > encoded.length ||
      !/^[A-Za-z]{4}$/u.test(type) ||
      !/^[A-Z]$/u.test(type[2] ?? '')
    )
      return fail();
    if (
      crc32(encoded.subarray(offset + 4, offset + 8 + size)) !==
      encoded.readUInt32BE(offset + 8 + size)
    )
      return fail();
    const data = encoded.subarray(offset + 8, offset + 8 + size);
    if (!seenHeader && type !== 'IHDR') return fail();
    if (type === 'IHDR') {
      if (seenHeader || offset !== 8 || size !== 13) return fail();
      const width = data.readUInt32BE(0),
        height = data.readUInt32BE(4),
        depth = data[8],
        color = data[9];
      if (
        width !== p.width ||
        height !== p.height ||
        depth !== 8 ||
        ![2, 6].includes(color ?? -1) ||
        data[10] !== 0 ||
        data[11] !== 0 ||
        data[12] !== 0
      )
        return fail();
      channels = color === 6 ? 4 : 3;
      seenHeader = true;
    } else if (type === 'IDAT') {
      if (dataClosed || seenEnd) return fail();
      dataStarted = true;
      compressedBytes += data.length;
      if (!Number.isSafeInteger(compressedBytes) || compressedBytes > b.maxCompressedBytes)
        return fail();
      parts.push(data);
    } else if (type === 'IEND') {
      if (size !== 0 || !dataStarted || end !== encoded.length) return fail();
      seenEnd = true;
      offset = end;
      break;
    } else {
      if (/^[A-Z]/u.test(type) || ['acTL', 'fcTL', 'fdAT'].includes(type)) return fail();
      if (dataStarted) dataClosed = true;
      ancillaryChunks++;
    }
    offset = end;
  }
  if (!seenHeader || !seenEnd || offset !== encoded.length || compressedBytes === 0) return fail();
  const pixels = p.width * p.height,
    rowBytes = p.width * channels,
    rasterBytes = rowBytes * p.height,
    stride = rowBytes + 1,
    expectedInflated = stride * p.height;
  if (
    ![pixels, rowBytes, rasterBytes, stride, expectedInflated].every(Number.isSafeInteger) ||
    pixels > b.maxPixels ||
    rasterBytes > b.maxRasterBytes ||
    expectedInflated > b.maxInflatedBytes
  )
    return fail();
  const compressed = Buffer.concat(parts, compressedBytes),
    raw: unknown = inflateSync(compressed, { info: true, maxOutputLength: expectedInflated }),
    info = object(raw),
    engine = object(info.engine);
  if (
    !(info.buffer instanceof Uint8Array) ||
    info.buffer.byteLength !== expectedInflated ||
    engine.bytesWritten !== compressed.length
  )
    return fail();
  const filtered = info.buffer,
    raster = Buffer.allocUnsafe(rasterBytes);
  for (let y = 0; y < p.height; y++) {
    const filter = filtered[y * stride];
    if (filter === undefined || filter > 4) return fail();
    for (let x = 0; x < rowBytes; x++) {
      const rawByte = filtered[y * stride + 1 + x];
      if (rawByte === undefined) return fail();
      const index = y * rowBytes + x,
        left = x >= channels ? (raster[index - channels] ?? 0) : 0,
        up = y > 0 ? (raster[index - rowBytes] ?? 0) : 0,
        corner = y > 0 && x >= channels ? (raster[index - rowBytes - channels] ?? 0) : 0;
      const predictor =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? Math.floor((left + up) / 2)
                : paeth(left, up, corner);
      raster[index] = (rawByte + predictor) & 255;
    }
  }
  return {
    b64_json: b64,
    format: 'png',
    width: p.width,
    height: p.height,
    channels,
    pixels,
    encodedBytes: encoded.length,
    compressedBytes,
    inflatedBytes: expectedInflated,
    rasterBytes,
    encodedSha256: createHash('sha256').update(encoded).digest('hex'),
    rasterSha256: createHash('sha256').update(raster).digest('hex'),
    ancillaryChunks,
  };
}
export interface ElectronHubInlineImageResponse {
  readonly kind: 'inline-png-observation';
  readonly sourceId: string;
  readonly sourceModelId: string;
  readonly modelIdentity: 'request-bound-not-returned' | 'returned-match';
  readonly images: readonly InlinePngObservation[];
  readonly usage: 'unknown';
  readonly nativeUsage: 'absent' | 'null' | 'present-uninterpreted';
  readonly quality: 'not-measured';
  readonly completion: 'not-established';
  readonly renderingSafety: 'not-established';
  readonly providerByteProvenance: 'not-established';
}
/** Full bounded PNG mathematical raster checks, not rendering safety, provider bytes, quality or completion. */
export function decodeElectronHubInlineImage(
  capture: unknown,
  input: Uint8Array,
): ElectronHubInlineImageResponse {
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
      (body.model !== undefined && body.model !== state.model) ||
      !Array.isArray(body.data) ||
      body.data.length !== 1 ||
      body.status !== undefined ||
      body.partial !== undefined ||
      body.queued !== undefined
    )
      return fail();
    const image = object(body.data[0]),
      b64 = image.b64_json;
    if (
      (image.url !== undefined && image.url !== null) ||
      typeof b64 !== 'string' ||
      !b64 ||
      Buffer.byteLength(b64) > b.maxBase64Bytes ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(b64)
    )
      return fail();
    const encoded = Buffer.from(b64, 'base64');
    if (encoded.length > b.maxImageBytes || encoded.toString('base64') !== b64) return fail();
    const observation = png(encoded, b64, p),
      result: ElectronHubInlineImageResponse = {
        kind: 'inline-png-observation',
        sourceId: p.sourceId,
        sourceModelId: state.model,
        modelIdentity: body.model === undefined ? 'request-bound-not-returned' : 'returned-match',
        images: [observation],
        usage: 'unknown',
        nativeUsage:
          body.usage === undefined
            ? 'absent'
            : body.usage === null
              ? 'null'
              : 'present-uninterpreted',
        quality: 'not-measured',
        completion: 'not-established',
        renderingSafety: 'not-established',
        providerByteProvenance: 'not-established',
      };
    if (Buffer.byteLength(JSON.stringify(result)) > b.maxProjectionBytes) return fail();
    return freeze(result);
  } catch {
    return fail();
  }
}
