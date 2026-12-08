import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import {
  captureElectronHubImageRequest,
  decodeElectronHubInlineImage,
  InvalidElectronHubImageProtocol,
} from '../src/providers/source-electronhub-inline-png.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const manifest = JSON.parse(
  readFileSync(new URL('./fixtures/inline-png/manifest.json.txt', import.meta.url), 'utf8'),
) as {
  files: Array<{
    file: string;
    width: number;
    height: number;
    channels: number;
    rasterSha256: string;
    encodedSha256: string;
  }>;
};
const bounds = {
  maxInputBytes: 4096,
  maxPromptBytes: 1024,
  maxPromptCharacters: 512,
  maxWireBytes: 4096,
  maxResponseBytes: 16777216,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxBase64Bytes: 12582912,
  maxImageBytes: 8388608,
  maxCompressedBytes: 8388608,
  maxInflatedBytes: 8388608,
  maxRasterBytes: 8388608,
  maxPixels: 16777216,
  maxChunks: 1000,
  maxChunkBytes: 8388608,
  maxProjectionBytes: 16777216,
};
function profile(sourceId: '47' | '48' = '47') {
  return {
    version: 'source-electronhub-inline-png-v1',
    sourceId,
    clientModelAlias: 'chosen-image',
    width: 1024,
    height: 1024,
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-image',
  prompt: 'Synthetic fixture-only request',
  n: 1,
  size: '1024x1024',
  responseFormat: 'b64_json',
};
const fixture = (name = 'paeth.png') =>
  readFileSync(new URL(`./fixtures/inline-png/${name}`, import.meta.url));
const json = (v: unknown) => Buffer.from(JSON.stringify(v));
const native = (image: Uint8Array = fixture(), model?: string) =>
  json({
    ...(model ? { model } : {}),
    data: [{ b64_json: Buffer.from(image).toString('base64') }],
  });
test('exact source two-model request never invents PNG selection/defaults/route approval', () => {
  for (const [id, model] of [
    ['47', 'flux-2-flex'],
    ['48', 'realvisxl-5.0'],
  ] as const) {
    const c = captureElectronHubImageRequest(evidence, profile(id), input);
    assert.deepEqual(JSON.parse(c.wire), {
      model,
      prompt: input.prompt,
      n: 1,
      size: '1024x1024',
      response_format: 'b64_json',
    });
    assert.equal(c.target.origin, 'https://api.electronhub.ai');
    assert.equal(c.target.path, '/v1/images/generations');
    assert.equal('output_format' in JSON.parse(c.wire), false);
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
  }
});
test('all five PNG filters/mixed and RGBA decode to independent FFmpeg raster hashes', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input);
  for (const f of manifest.files) {
    const r = decodeElectronHubInlineImage(c, native(fixture(f.file)));
    assert.equal(r.images.length, 1);
    assert.equal(r.images[0]?.rasterSha256, f.rasterSha256);
    assert.equal(r.images[0]?.encodedSha256, f.encodedSha256);
    assert.equal(r.images[0]?.channels, f.channels);
    assert.equal(r.images[0]?.width, 1024);
    assert.equal(r.images[0]?.height, 1024);
    assert.equal(r.modelIdentity, 'request-bound-not-returned');
    assert.equal(r.quality, 'not-measured');
    assert.equal(r.usage, 'unknown');
    assert.equal(r.renderingSafety, 'not-established');
  }
});
test('native supplied model/count/inline-only and canonical base64 are strict observations', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input);
  assert.equal(
    decodeElectronHubInlineImage(c, native(fixture(), 'flux-2-flex')).modelIdentity,
    'returned-match',
  );
  for (const body of [
    { model: 'other', data: [{ b64_json: fixture().toString('base64') }] },
    { data: [] },
    { data: [{ url: 'https://untrusted.invalid' }] },
    { data: [{ b64_json: fixture().toString('base64'), url: 'https://untrusted.invalid' }] },
    { data: [{ b64_json: `data:image/png;base64,${fixture().toString('base64')}` }] },
    { data: [{ b64_json: `${fixture().toString('base64')}=` }] },
  ])
    assert.throws(
      () => decodeElectronHubInlineImage(c, json(body)),
      InvalidElectronHubImageProtocol,
    );
});
function crc(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
type Chunk = { type: string; data: Buffer };
function chunks(image: Buffer): Chunk[] {
  const result: Chunk[] = [];
  for (let at = 8; at < image.length; ) {
    const n = image.readUInt32BE(at);
    result.push({
      type: image.toString('latin1', at + 4, at + 8),
      data: Buffer.from(image.subarray(at + 8, at + 8 + n)),
    });
    at += n + 12;
  }
  return result;
}
function build(parts: readonly Chunk[]) {
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    ...parts.map((c) => {
      const type = Buffer.from(c.type, 'latin1'),
        out = Buffer.alloc(c.data.length + 12);
      out.writeUInt32BE(c.data.length, 0);
      type.copy(out, 4);
      c.data.copy(out, 8);
      out.writeUInt32BE(crc(Buffer.concat([type, c.data])), 8 + c.data.length);
      return out;
    }),
  ]);
}
function idat(parts: readonly Chunk[]) {
  return Buffer.concat(parts.filter((c) => c.type === 'IDAT').map((c) => c.data));
}
function replaceIdat(parts: readonly Chunk[], value: Buffer) {
  let inserted = false;
  const next: Chunk[] = [];
  for (const c of parts) {
    if (c.type === 'IDAT') {
      if (!inserted) {
        next.push({ type: 'IDAT', data: value });
        inserted = true;
      }
    } else next.push(c);
  }
  return build(next);
}
test('independent chunk controls rebuild the exact baseline and accept contiguous split IDAT', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input),
    source = fixture(),
    parts = chunks(source);
  assert.deepEqual(build(parts), source);
  const compressed = idat(parts),
    middle = Math.floor(compressed.length / 2),
    next: Chunk[] = [];
  let inserted = false;
  for (const part of parts) {
    if (part.type === 'IDAT') {
      if (!inserted) {
        next.push(
          { type: 'IDAT', data: compressed.subarray(0, middle) },
          { type: 'IDAT', data: compressed.subarray(middle) },
        );
        inserted = true;
      }
    } else next.push(part);
  }
  assert.equal(
    decodeElectronHubInlineImage(c, native(build(next))).images[0]?.rasterSha256,
    manifest.files.find((f) => f.file === 'paeth.png')?.rasterSha256,
  );
});
test('CRC/signature/chunk length/order/critical/animation/duplicate/trailing failures are not header-only checks', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input),
    base = fixture(),
    parts = chunks(base),
    header = parts[0];
  assert.ok(header);
  const badCrc = Buffer.from(base);
  badCrc[29] = (badCrc[29] ?? 0) ^ 1;
  const highMagic = Buffer.from(base);
  highMagic[1] = (highMagic[1] ?? 0) | 128;
  for (const bytes of [
    badCrc,
    highMagic,
    base.subarray(0, base.length - 1),
    Buffer.concat([base, Buffer.from([0])]),
    Buffer.concat([base, build([{ type: 'IEND', data: Buffer.alloc(0) }]).subarray(8)]),
    build([{ type: 'tEXt', data: Buffer.from('before header') }, ...parts]),
    build([header, header, ...parts.slice(1)]),
    build([header, { type: 'ABCD', data: Buffer.alloc(0) }, ...parts.slice(1)]),
    build([header, { type: 'acTL', data: Buffer.alloc(8) }, ...parts.slice(1)]),
    build([header, { type: 'abce', data: Buffer.alloc(0) }, ...parts.slice(1)]),
  ])
    assert.throws(
      () => decodeElectronHubInlineImage(c, native(bytes)),
      InvalidElectronHubImageProtocol,
    );
  const hostile = Buffer.from(base);
  hostile.writeUInt32BE(0xffffffff, 8);
  assert.throws(
    () => decodeElectronHubInlineImage(c, native(hostile)),
    InvalidElectronHubImageProtocol,
  );
});
test('unsupported bit/color/size/interlace combinations and noncontiguous IDAT deny', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input),
    parts = chunks(fixture()),
    header = parts[0];
  assert.ok(header);
  for (const mutate of [
    (h: Buffer) => h.writeUInt32BE(0xffffffff, 0),
    (h: Buffer) => h.writeUInt32BE(0, 4),
    (h: Buffer) => {
      h[8] = 16;
    },
    (h: Buffer) => {
      h[9] = 3;
    },
    (h: Buffer) => {
      h[9] = 0;
    },
    (h: Buffer) => {
      h[10] = 1;
    },
    (h: Buffer) => {
      h[11] = 1;
    },
    (h: Buffer) => {
      h[12] = 1;
    },
  ]) {
    const data = Buffer.from(header.data);
    mutate(data);
    assert.throws(
      () =>
        decodeElectronHubInlineImage(c, native(build([{ type: 'IHDR', data }, ...parts.slice(1)]))),
      InvalidElectronHubImageProtocol,
    );
  }
  const compressed = idat(parts),
    middle = Math.floor(compressed.length / 2),
    mixed = [
      header,
      { type: 'IDAT', data: compressed.subarray(0, middle) },
      { type: 'tEXt', data: Buffer.from('x\0y') },
      { type: 'IDAT', data: compressed.subarray(middle) },
      { type: 'IEND', data: Buffer.alloc(0) },
    ];
  assert.throws(
    () => decodeElectronHubInlineImage(c, native(build(mixed))),
    InvalidElectronHubImageProtocol,
  );
});
test('full zlib consumption, checksum/decoded length and all raster filter rows are validated', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input),
    parts = chunks(fixture()),
    compressed = idat(parts);
  const raster = inflateSync(compressed, { maxOutputLength: 8388608 }),
    badFilter = Buffer.from(raster);
  badFilter[0] = 5;
  for (const payload of [
    compressed.subarray(0, compressed.length - 1),
    Buffer.concat([compressed, Buffer.from([0])]),
    Buffer.concat([compressed, compressed]),
    deflateSync(Buffer.concat([raster, Buffer.from([0])])),
    deflateSync(raster.subarray(0, raster.length - 1)),
    deflateSync(badFilter),
  ])
    assert.throws(
      () => decodeElectronHubInlineImage(c, native(replaceIdat(parts, payload))),
      InvalidElectronHubImageProtocol,
    );
});
test('source/profile aliases, count, size, prompt and unknown options deny without invented defaults', () => {
  for (const change of [
    { model: 'auto' },
    { model: 'other' },
    { prompt: ' ' },
    { prompt: '\ud800' },
    { n: 2 },
    { size: '512x512' },
    { responseFormat: 'url' },
    { output_format: 'png' },
    { url: 'https://caller.invalid' },
    { headers: { Authorization: 'synthetic-forbidden' } },
  ])
    assert.throws(
      () => captureElectronHubImageRequest(evidence, profile(), { ...input, ...change }),
      InvalidElectronHubImageProtocol,
    );
  for (const sourceId of ['1', '2', '3', '9', '10', '11', '22'])
    assert.throws(
      () => captureElectronHubImageRequest(evidence, { ...profile(), sourceId }, input),
      InvalidElectronHubImageProtocol,
    );
  for (const [key, value] of [
    ['maxInputBytes', 10],
    ['maxPromptBytes', 2],
    ['maxPromptCharacters', 2],
    ['maxWireBytes', 10],
    ['maxPixels', 1],
  ] as const)
    assert.throws(
      () =>
        captureElectronHubImageRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: value } },
          input,
        ),
      InvalidElectronHubImageProtocol,
    );
  assert.throws(
    () =>
      captureElectronHubImageRequest(
        evidence,
        { ...profile(), width: 2147483647, height: 2147483647 },
        input,
      ),
    InvalidElectronHubImageProtocol,
  );
});
test('independent native JSON/base64/encoded/chunk/compressed/inflated/raster/projection caps deny', () => {
  for (const [key, value] of [
    ['maxResponseBytes', 2],
    ['maxJsonNodes', 1],
    ['maxJsonDepth', 1],
    ['maxBase64Bytes', 2],
    ['maxImageBytes', 2],
    ['maxCompressedBytes', 2],
    ['maxChunks', 1],
    ['maxChunkBytes', 2],
    ['maxInflatedBytes', 2],
    ['maxRasterBytes', 2],
    ['maxProjectionBytes', 2],
  ] as const) {
    const c = captureElectronHubImageRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
    );
    assert.throws(() => decodeElectronHubInlineImage(c, native()), InvalidElectronHubImageProtocol);
  }
});
test('raw errors/UTF8/duplicates/async states and JPEG/WebP/richer outputs do not leak or get retried', () => {
  const c = captureElectronHubImageRequest(evidence, profile(), input),
    b64 = fixture().toString('base64');
  for (const body of [
    { error: { message: 'synthetic-private-provider-error' }, data: [{ b64_json: b64 }] },
    { status: 'processing', data: [{ b64_json: b64 }] },
    { partial: true, data: [{ b64_json: b64 }] },
    { queued: true, data: [{ b64_json: b64 }] },
    { data: [{ b64_json: Buffer.from([255, 216, 255, 217]).toString('base64') }] },
    { data: [{ b64_json: Buffer.from('RIFFxxxxWEBP', 'latin1').toString('base64') }] },
    { data: [{ b64_json: b64 }, { b64_json: b64 }] },
  ])
    assert.throws(
      () => decodeElectronHubInlineImage(c, json(body)),
      (e: unknown) =>
        e instanceof InvalidElectronHubImageProtocol &&
        !e.message.includes('synthetic-private-provider-error'),
    );
  assert.throws(
    () =>
      decodeElectronHubInlineImage(
        c,
        Buffer.from(`{"data":[],"da\\u0074a":[{"b64_json":"${b64}"}]}`),
      ),
    InvalidElectronHubImageProtocol,
  );
  assert.throws(
    () => decodeElectronHubInlineImage(c, Buffer.from([0xc3, 0x28])),
    InvalidElectronHubImageProtocol,
  );
});
test('immutability/forgery, actual source-row accounting and unknown zero usage remain non-authoritative', () => {
  const p = profile(),
    request = { ...input },
    c = captureElectronHubImageRequest(evidence, p, request);
  request.prompt = 'changed';
  p.bounds.maxImageBytes = 1;
  assert.equal(c.body.prompt, input.prompt);
  assert.equal(Object.isFrozen(c.body), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeElectronHubInlineImage(fake, native()),
      InvalidElectronHubImageProtocol,
    );
  const r = decodeElectronHubInlineImage(
    c,
    json({ data: [{ b64_json: fixture().toString('base64') }], usage: { cost: 0 } }),
  );
  assert.equal(r.usage, 'unknown');
  assert.equal(r.nativeUsage, 'present-uninterpreted');
  assert.equal(r.providerByteProvenance, 'not-established');
  assert.equal(r.completion, 'not-established');
  assert.equal(evidence.rows.filter((row) => row.modality === 'image').length, 9);
  for (const id of ['47', '48']) {
    const row = evidence.rows.find((r) => r.sourceId === id);
    assert.equal(row?.keyRef, null);
    assert.equal(row?.destinationRouteReady, false);
  }
  assert.equal(
    createHash('sha256')
      .update(
        readFileSync(new URL('../src/providers/source-decision-choice-noul.ts', import.meta.url)),
      )
      .digest('hex'),
    '2e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13',
  );
});
test('full raster validation makes no fetch/DNS/provider request or URL download', () => {
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected network');
  }) as typeof fetch;
  try {
    const c = captureElectronHubImageRequest(evidence, profile(), input);
    decodeElectronHubInlineImage(c, native());
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = old;
  }
});
