// Source-derived bounded PCM16 inspection, adapted from FreeLLMAPI media framing
// and OpenGranter's reviewed offline WAV structure; no provider/runtime authority.
// FreeLLMAPI Copyright (c) 2026 Tashfeen Ahmed; see licenses/FreeLLMAPI-MIT.txt.
import { z } from 'zod';
import { snapshotBoundedJsonObject } from '../gateway/chat-tools.ts';

const schema = z.strictObject({
  version: z.literal('bounded-pcm16-wave-v1'),
  maxBytes: z.number().int().min(1).max(16777216),
  maxChunks: z.number().int().min(1).max(1000),
  maxFrames: z.number().int().min(1).max(8388608),
  expectedSampleRate: z.number().int().min(1).max(384000),
  expectedChannels: z.union([z.literal(1), z.literal(2)]),
  maxAncillaryBytes: z.number().int().min(0).max(16777216),
  allowedAncillaryChunkIds: z
    .array(z.enum(['JUNK', 'LIST']))
    .max(2)
    .refine((v) => new Set(v).size === v.length),
});
export type BoundedPcm16WaveLimitsV1 = Readonly<
  Omit<z.infer<typeof schema>, 'allowedAncillaryChunkIds'>
> & {
  readonly allowedAncillaryChunkIds: readonly ('JUNK' | 'LIST')[];
};
export class InvalidPcm16Wave extends Error {
  constructor() {
    super('Invalid bounded PCM16 WAV');
    this.name = 'InvalidPcm16Wave';
  }
}
function fail(): never {
  throw new InvalidPcm16Wave();
}
/** Numeric/parser proposal validation only; no approval, principal or liability authority. */
export function validateBoundedPcm16WaveLimits(proposal: unknown): BoundedPcm16WaveLimitsV1 {
  try {
    const p = schema.parse(JSON.parse(JSON.stringify(snapshotBoundedJsonObject(proposal))));
    return Object.freeze({
      ...p,
      allowedAncillaryChunkIds: Object.freeze([...p.allowedAncillaryChunkIds]),
    });
  } catch {
    return fail();
  }
}
export interface Pcm16WaveDescriptor {
  readonly version: 'bounded-pcm16-wave-v1';
  readonly byteLength: number;
  readonly dataBytes: number;
  readonly frameCount: number;
  readonly channels: 1 | 2;
  readonly sampleRate: number;
  readonly bitDepth: 16;
  readonly chunkCount: number;
  readonly ancillaryCount: number;
  readonly ancillaryInterpretation: 'not-interpreted';
}
/** A bounded byte-format observation, never quality, duration-cost, provider or admission evidence. */
export function inspectBoundedPcm16Wave(input: Uint8Array, proposal: unknown): Pcm16WaveDescriptor {
  try {
    const p = validateBoundedPcm16WaveLimits(proposal);
    if (!(input instanceof Uint8Array) || input.byteLength <= 44 || input.byteLength > p.maxBytes)
      return fail();
    const bytes = Buffer.from(input);
    if (
      bytes.toString('latin1', 0, 4) !== 'RIFF' ||
      bytes.toString('latin1', 8, 12) !== 'WAVE' ||
      bytes.readUInt32LE(4) !== bytes.length - 8
    )
      return fail();
    let at = 12,
      chunks = 0,
      ancillary = 0,
      ancillaryBytes = 0,
      dataBytes = 0;
    const seen = new Set<string>();
    let fmt: Buffer | undefined;
    while (at < bytes.length) {
      if (++chunks > p.maxChunks || at + 8 > bytes.length || dataBytes > 0) return fail();
      const id = bytes.toString('latin1', at, at + 4),
        size = bytes.readUInt32LE(at + 4),
        end = at + 8 + size,
        padded = end + (size % 2);
      if (
        !Number.isSafeInteger(padded) ||
        end > bytes.length ||
        padded > bytes.length ||
        seen.has(id) ||
        (size % 2 !== 0 && bytes[end] !== 0)
      )
        return fail();
      seen.add(id);
      if (chunks === 1 && id !== 'fmt ') return fail();
      if (id === 'fmt ') {
        if (chunks !== 1 || ![16, 18].includes(size)) return fail();
        fmt = bytes.subarray(at + 8, end);
        if (
          (size === 18 && fmt.readUInt16LE(16) !== 0) ||
          fmt.readUInt16LE(0) !== 1 ||
          fmt.readUInt16LE(14) !== 16
        )
          return fail();
      } else if (id === 'data') {
        if (!fmt || size === 0 || padded !== bytes.length) return fail();
        dataBytes = size;
      } else {
        if (!fmt || (id !== 'JUNK' && id !== 'LIST') || !p.allowedAncillaryChunkIds.includes(id))
          return fail();
        ancillary++;
        ancillaryBytes += 8 + size + (size % 2);
        if (!Number.isSafeInteger(ancillaryBytes) || ancillaryBytes > p.maxAncillaryBytes)
          return fail();
      }
      at = padded;
    }
    if (at !== bytes.length || !fmt || dataBytes === 0) return fail();
    const channels = fmt.readUInt16LE(2),
      rate = fmt.readUInt32LE(4),
      align = fmt.readUInt16LE(12),
      byteRate = rate * align;
    if (
      channels !== p.expectedChannels ||
      rate !== p.expectedSampleRate ||
      align !== channels * 2 ||
      !Number.isSafeInteger(byteRate) ||
      byteRate > 0xffffffff ||
      fmt.readUInt32LE(8) !== byteRate ||
      dataBytes % align !== 0
    )
      return fail();
    const frames = dataBytes / align;
    if (!Number.isSafeInteger(frames) || frames < 1 || frames > p.maxFrames) return fail();
    return Object.freeze({
      version: 'bounded-pcm16-wave-v1',
      byteLength: bytes.length,
      dataBytes,
      frameCount: frames,
      channels: p.expectedChannels,
      sampleRate: rate,
      bitDepth: 16,
      chunkCount: chunks,
      ancillaryCount: ancillary,
      ancillaryInterpretation: 'not-interpreted',
    });
  } catch {
    return fail();
  }
}
