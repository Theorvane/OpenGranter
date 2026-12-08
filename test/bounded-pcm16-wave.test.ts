import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InvalidPcm16Wave,
  inspectBoundedPcm16Wave,
  validateBoundedPcm16WaveLimits,
} from '../src/providers/bounded-pcm16-wave.ts';

const limits = {
  version: 'bounded-pcm16-wave-v1',
  maxBytes: 4096,
  maxChunks: 8,
  maxFrames: 64,
  expectedSampleRate: 8000,
  expectedChannels: 1,
  maxAncillaryBytes: 128,
  allowedAncillaryChunkIds: ['JUNK', 'LIST'],
};

test('public pure limit validation snapshots immutable format proposals before any response bytes', () => {
  const source = { ...limits, allowedAncillaryChunkIds: [...limits.allowedAncillaryChunkIds] };
  const validated = validateBoundedPcm16WaveLimits(source);
  source.allowedAncillaryChunkIds.length = 0;
  assert.deepEqual(validated.allowedAncillaryChunkIds, ['JUNK', 'LIST']);
  assert.ok(Object.isFrozen(validated));
  assert.ok(Object.isFrozen(validated.allowedAncillaryChunkIds));
  for (const value of [
    undefined,
    {},
    { ...limits, maxBytes: 0 },
    { ...limits, allowedAncillaryChunkIds: ['JUNK', 'JUNK'] },
    { ...limits, authority: true },
  ])
    assert.throws(() => validateBoundedPcm16WaveLimits(value), InvalidPcm16Wave);
});
function wave() {
  const b = Buffer.alloc(52);
  b.write('RIFF');
  b.writeUInt32LE(44, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(8, 40);
  b.set([13, 10, 0, 255, 1, 0, 2, 0], 44);
  return b;
}
function sized(parts: Buffer[]) {
  const b = Buffer.concat(parts);
  b.writeUInt32LE(b.length - 8, 4);
  return b;
}
function junk() {
  const j = Buffer.alloc(12);
  j.write('JUNK');
  j.writeUInt32LE(3, 4);
  j.write('abc', 8);
  const b = wave();
  return sized([b.subarray(0, 36), j, b.subarray(36)]);
}

test('public PCM16 inspector reports bounded mathematical frame evidence without interpreting samples', () => {
  const result = inspectBoundedPcm16Wave(wave(), limits);
  assert.equal(result.version, 'bounded-pcm16-wave-v1');
  assert.equal(result.frameCount, 4);
  assert.equal(result.sampleRate, 8000);
  assert.equal(result.channels, 1);
  assert.equal(result.bitDepth, 16);
  assert.equal(result.dataBytes, 8);
  assert.equal(result.byteLength, 52);
  assert.ok(Object.isFrozen(result));
  assert.equal(inspectBoundedPcm16Wave(junk(), limits).ancillaryCount, 1);
});
test('RIFF size, PCM format, rate, byte rate and block alignment reject malformed or unsupported data', () => {
  const mutations: ((b: Buffer) => void)[] = [
    (b) => {
      b.write('RIFX');
    },
    (b) => {
      b.writeUInt32LE(0xffffffff, 4);
    },
    (b) => {
      b.writeUInt16LE(3, 20);
    },
    (b) => {
      b.writeUInt16LE(2, 22);
    },
    (b) => {
      b.writeUInt32LE(0, 24);
    },
    (b) => {
      b.writeUInt32LE(1, 28);
    },
    (b) => {
      b.writeUInt16LE(4, 32);
    },
    (b) => {
      b.writeUInt16LE(8, 34);
    },
    (b) => {
      b.writeUInt32LE(0xffffffff, 40);
    },
  ];
  for (const change of mutations) {
    const b = wave();
    change(b);
    assert.throws(() => inspectBoundedPcm16Wave(b, limits), InvalidPcm16Wave);
  }
  assert.throws(() => inspectBoundedPcm16Wave(wave().subarray(0, 51), limits), InvalidPcm16Wave);
});
test('fmt-first data-last, duplicate chunks, unknown ancillary and odd zero padding are strict', () => {
  const b = wave();
  for (const malformed of [
    sized([b.subarray(0, 12), b.subarray(36), b.subarray(12, 36)]),
    sized([b.subarray(0, 36), b.subarray(12, 36), b.subarray(36)]),
    sized([b, b.subarray(36)]),
    Buffer.concat([b, Buffer.from([0])]),
  ])
    assert.throws(() => inspectBoundedPcm16Wave(malformed, limits), InvalidPcm16Wave);
  const badPad = junk();
  badPad[47] = 1;
  assert.throws(() => inspectBoundedPcm16Wave(badPad, limits), InvalidPcm16Wave);
  const unknown = junk();
  unknown.write('fake', 36);
  assert.throws(() => inspectBoundedPcm16Wave(unknown, limits), InvalidPcm16Wave);
  assert.throws(
    () => inspectBoundedPcm16Wave(junk(), { ...limits, allowedAncillaryChunkIds: [] }),
    InvalidPcm16Wave,
  );
  const duplicateJunk = sized([
    b.subarray(0, 36),
    junk().subarray(36, 48),
    junk().subarray(36, 48),
    b.subarray(36),
  ]);
  assert.throws(() => inspectBoundedPcm16Wave(duplicateJunk, limits), InvalidPcm16Wave);
});
test('complete file, chunk, frame, ancillary and expected-format bounds are explicit', () => {
  assert.doesNotThrow(() =>
    inspectBoundedPcm16Wave(wave(), { ...limits, maxBytes: 52, maxChunks: 2, maxFrames: 4 }),
  );
  for (const extra of [
    { maxBytes: 51 },
    { maxChunks: 1 },
    { maxFrames: 3 },
    { expectedChannels: 2 },
    { expectedSampleRate: 16000 },
    { maxBytes: 0 },
    { maxFrames: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => inspectBoundedPcm16Wave(wave(), { ...limits, ...extra }), InvalidPcm16Wave);
  assert.doesNotThrow(() => inspectBoundedPcm16Wave(junk(), { ...limits, maxAncillaryBytes: 12 }));
  assert.throws(
    () => inspectBoundedPcm16Wave(junk(), { ...limits, maxAncillaryBytes: 11 }),
    InvalidPcm16Wave,
  );
});
test('untrusted bounds accessors and malformed input use a constant error without evaluation or retained bytes', () => {
  let touched = 0;
  const bad = {
    ...limits,
    get maxBytes() {
      touched++;
      return 4096;
    },
  };
  assert.throws(() => inspectBoundedPcm16Wave(wave(), bad), {
    name: 'InvalidPcm16Wave',
    message: 'Invalid bounded PCM16 WAV',
  });
  assert.equal(touched, 0);
  assert.throws(() => inspectBoundedPcm16Wave(new Uint8Array(), limits), InvalidPcm16Wave);
});

test('PCM16 fmt18 cbSize0 is explicit; nonzero extensions and partial frames reject', () => {
  const b = wave(),
    fmt18 = sized([b.subarray(0, 36), Buffer.from([0, 0]), b.subarray(36)]);
  fmt18.writeUInt32LE(18, 16);
  assert.equal(inspectBoundedPcm16Wave(fmt18, limits).frameCount, 4);
  const extension = Buffer.from(fmt18);
  extension.writeUInt16LE(1, 36);
  assert.throws(() => inspectBoundedPcm16Wave(extension, limits), InvalidPcm16Wave);
  const partial = wave();
  partial.writeUInt32LE(7, 40);
  partial[51] = 0;
  assert.throws(() => inspectBoundedPcm16Wave(partial, limits), InvalidPcm16Wave);
});

test('stereo must match both explicit profile and complete channel sample alignment', () => {
  const b = wave();
  b.writeUInt16LE(2, 22);
  b.writeUInt16LE(4, 32);
  b.writeUInt32LE(32000, 28);
  assert.equal(inspectBoundedPcm16Wave(b, { ...limits, expectedChannels: 2 }).frameCount, 2);
  assert.throws(() => inspectBoundedPcm16Wave(b, limits), InvalidPcm16Wave);
});
