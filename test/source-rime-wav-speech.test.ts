import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureRimeWavSpeechRequest,
  decodeRimeWavSpeechResponse,
  InvalidRimeWavSpeech,
} from '../src/providers/source-rime-wav-speech.ts';

const output = {
  version: 'bounded-pcm16-wave-v1',
  maxBytes: 4096,
  maxChunks: 8,
  maxFrames: 64,
  expectedSampleRate: 24000,
  expectedChannels: 1,
  maxAncillaryBytes: 128,
  allowedAncillaryChunkIds: ['JUNK', 'LIST'],
};
const bounds = {
  maxInputBytes: 8192,
  maxTextBytes: 4096,
  maxVoiceBytes: 64,
  maxWireBytes: 8192,
  maxResponseBytes: 4096,
  maxEncodedAudioBytes: 8192,
  maxProjectionBytes: 16384,
};
function profile(model: 'coda' | 'mistv3' = 'coda') {
  return {
    version: 'source-rime-wav-speech-v1',
    nativeModel: model,
    clientModelAlias: 'explicit-speech',
    speaker: model === 'coda' ? 'celeste' : 'cove',
    language: 'en',
    format: 'wav',
    output: { ...output },
    bounds: { ...bounds },
  };
}
function body(model: 'coda' | 'mistv3' = 'coda') {
  return {
    model: 'explicit-speech',
    input: 'Synthetic speech\r\nSecond line',
    voice: model === 'coda' ? 'celeste' : 'cove',
    language: 'en',
    format: 'wav',
  };
}
function wave() {
  const b = Buffer.alloc(52);
  b.write('RIFF');
  b.writeUInt32LE(44, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(8, 40);
  b.set([13, 10, 0, 255, 1, 0, 2, 0], 44);
  return b;
}
test('two literal administrator proposals serialize exact native bodies without catalog or key assignment', () => {
  for (const model of ['coda', 'mistv3'] as const) {
    const c = captureRimeWavSpeechRequest(profile(model), body(model));
    assert.deepEqual(JSON.parse(c.wire), {
      text: body(model).input,
      speaker: body(model).voice,
      lang: 'en',
      samplingRate: 24000,
    });
    assert.equal(
      c.target.origin,
      model === 'coda' ? 'https://coda.api.rime.ai' : 'https://mist.api.rime.ai',
    );
    assert.equal(c.target.path, '/');
    assert.equal(c.target.routable, false);
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-38');
    assert.equal(c.sourceCatalogModel, 'absent');
    assert.equal(c.keyBinding, 'unknown-not-assigned');
    assert.deepEqual(c.target.headerNames, ['Authorization', 'Content-Type', 'Accept']);
  }
});
test('supplied finalized PCM16 WAV bytes are preserved without quality, completion or billed usage inference', () => {
  const c = captureRimeWavSpeechRequest(profile(), body());
  const r = decodeRimeWavSpeechResponse(c, wave());
  assert.deepEqual(Buffer.from(r.audioBase64, 'base64'), wave());
  assert.equal(r.wave.frameCount, 4);
  assert.equal(r.modelIdentity, 'request-bound-not-returned');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.quality, 'not-measured');
  assert.equal(r.completion, 'not-established');
});
test('native request sample rate is not an output guarantee and explicit acceptance guards bind supplied bytes', () => {
  const c = captureRimeWavSpeechRequest(
    { ...profile(), output: { ...output, expectedSampleRate: 8000 } },
    body(),
  );
  assert.equal(JSON.parse(c.wire).samplingRate, 24000);
  const supplied = wave();
  supplied.writeUInt32LE(8000, 24);
  supplied.writeUInt32LE(16000, 28);
  assert.equal(decodeRimeWavSpeechResponse(c, supplied).wave.sampleRate, 8000);
  assert.throws(() => decodeRimeWavSpeechResponse(c, wave()), InvalidRimeWavSpeech);
});
test('explicit native voice, English and WAV are required without source alias/default remapping', () => {
  for (const extra of [
    { voice: 'alloy' },
    { voice: 'ALLOY' },
    { voice: '' },
    { language: 'fr' },
    { language: undefined },
    { format: 'mp3' },
    { format: undefined },
    { speed: 1 },
    { sample_rate: 24000 },
    { headers: {} },
    { model: 'other' },
  ]) {
    assert.throws(
      () => captureRimeWavSpeechRequest(profile(), { ...body(), ...extra }),
      InvalidRimeWavSpeech,
    );
  }
});
test('1000 UTF16 source units are independent from explicit UTF8 input and complete wire byte bounds', () => {
  const p = profile();
  const thousand = { ...body(), input: 'é'.repeat(1000) };
  const c = captureRimeWavSpeechRequest(p, thousand);
  assert.equal(JSON.parse(c.wire).text.length, 1000);
  assert.throws(
    () => captureRimeWavSpeechRequest(p, { ...thousand, input: `${thousand.input}x` }),
    InvalidRimeWavSpeech,
  );
  captureRimeWavSpeechRequest(p, { ...body(), input: '😀'.repeat(500) });
  assert.throws(
    () => captureRimeWavSpeechRequest(p, { ...body(), input: '😀'.repeat(501) }),
    InvalidRimeWavSpeech,
  );
  assert.throws(
    () =>
      captureRimeWavSpeechRequest({ ...p, bounds: { ...bounds, maxTextBytes: 1999 } }, thousand),
    InvalidRimeWavSpeech,
  );
  captureRimeWavSpeechRequest({ ...p, bounds: { ...bounds, maxTextBytes: 2000 } }, thousand);
  const wireBytes = Buffer.byteLength(c.wire);
  captureRimeWavSpeechRequest({ ...p, bounds: { ...bounds, maxWireBytes: wireBytes } }, thousand);
  assert.throws(
    () =>
      captureRimeWavSpeechRequest(
        { ...p, bounds: { ...bounds, maxWireBytes: wireBytes - 1 } },
        thousand,
      ),
    InvalidRimeWavSpeech,
  );
  const inputBytes = Buffer.byteLength(JSON.stringify(thousand));
  captureRimeWavSpeechRequest({ ...p, bounds: { ...bounds, maxInputBytes: inputBytes } }, thousand);
  assert.throws(
    () =>
      captureRimeWavSpeechRequest(
        { ...p, bounds: { ...bounds, maxInputBytes: inputBytes - 1 } },
        thousand,
      ),
    InvalidRimeWavSpeech,
  );
});
test('blank, malformed Unicode and controls deny while supported CRLF/tab and text bytes preserve intent', () => {
  for (const input of ['', ' \r\n\t ', '\ud800', '\udfff', 'x\u0000y', 'x\u007fy'])
    assert.throws(
      () => captureRimeWavSpeechRequest(profile(), { ...body(), input }),
      InvalidRimeWavSpeech,
    );
  const input = 'é\t😀\r\n"quoted"\\';
  assert.equal(
    JSON.parse(captureRimeWavSpeechRequest(profile(), { ...body(), input }).wire).text,
    input,
  );
});
test('explicit alias and speaker binding reject model changes, reserved aliases and header/control injection', () => {
  for (const speaker of [
    'alloy',
    'AsH',
    'cedar',
    'native\r\nInjected',
    ' native',
    'native ',
    '\ud800',
  ]) {
    assert.throws(
      () => captureRimeWavSpeechRequest({ ...profile(), speaker }, { ...body(), voice: speaker }),
      InvalidRimeWavSpeech,
    );
  }
  const speaker = 'Céleste';
  const p = {
    ...profile(),
    speaker,
    bounds: { ...bounds, maxVoiceBytes: Buffer.byteLength(speaker) },
  };
  captureRimeWavSpeechRequest(p, { ...body(), voice: speaker });
  assert.throws(
    () =>
      captureRimeWavSpeechRequest(
        { ...p, bounds: { ...p.bounds, maxVoiceBytes: Buffer.byteLength(speaker) - 1 } },
        { ...body(), voice: speaker },
      ),
    InvalidRimeWavSpeech,
  );
  for (const extra of [
    { keyRef: 'synthetic-ref' },
    { target: {} },
    { nativeModel: 'other' },
    { output: { ...output, maxBytes: 20971520 } },
  ])
    assert.throws(
      () => captureRimeWavSpeechRequest({ ...profile(), ...extra }, body()),
      InvalidRimeWavSpeech,
    );
});
test('private capture identity rejects forged and deserialized objects without evaluating their getters', () => {
  const c = captureRimeWavSpeechRequest(profile(), body());
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c)), Object.create(c)])
    assert.throws(() => decodeRimeWavSpeechResponse(fake, wave()), InvalidRimeWavSpeech);
  let accessed = 0;
  const evil = Object.defineProperty({}, 'nativeModel', {
    get() {
      accessed++;
      return 'coda';
    },
  });
  assert.throws(() => decodeRimeWavSpeechResponse(evil as typeof c, wave()), InvalidRimeWavSpeech);
  assert.equal(accessed, 0);
  assert.throws(
    () =>
      captureRimeWavSpeechRequest(
        Object.defineProperty({}, 'version', {
          enumerable: true,
          get() {
            accessed++;
            return 'bad';
          },
        }),
        body(),
      ),
    InvalidRimeWavSpeech,
  );
  assert.equal(accessed, 0);
});
test('captured proposal and wire metadata are immutable snapshots, fingerprints distinguish model and bounds', () => {
  const p = profile(),
    input = body(),
    c = captureRimeWavSpeechRequest(p, input);
  p.output.expectedSampleRate = 8000;
  p.bounds.maxResponseBytes = 1;
  input.input = 'changed';
  assert.equal(decodeRimeWavSpeechResponse(c, wave()).wave.sampleRate, 24000);
  assert.equal(JSON.parse(c.wire).text, body().input);
  assert.ok(Object.isFrozen(c));
  assert.ok(Object.isFrozen(c.target));
  assert.ok(Object.isFrozen(c.target.headerNames));
  const other = captureRimeWavSpeechRequest(profile('mistv3'), body('mistv3'));
  assert.notEqual(c.profileFingerprint, other.profileFingerprint);
  assert.notEqual(c.requestDigest, other.requestDigest);
});
test('full response, encoded and projection caps reject before returning audio and respect exact byte boundaries', () => {
  const make = (b: Partial<typeof bounds>) =>
    captureRimeWavSpeechRequest({ ...profile(), bounds: { ...bounds, ...b } }, body());
  const r = decodeRimeWavSpeechResponse(make({}), wave());
  const encoded = r.audioBase64.length,
    projected = Buffer.byteLength(JSON.stringify(r));
  decodeRimeWavSpeechResponse(
    make({ maxResponseBytes: 52, maxEncodedAudioBytes: encoded, maxProjectionBytes: projected }),
    wave(),
  );
  for (const b of [
    { maxResponseBytes: 51 },
    { maxEncodedAudioBytes: encoded - 1 },
    { maxProjectionBytes: projected - 1 },
  ])
    assert.throws(() => decodeRimeWavSpeechResponse(make(b), wave()), InvalidRimeWavSpeech);
});
test('actual typed-array byte extent overrides forged byteLength metadata at response and encoding caps', () => {
  const bytes = wave();
  Object.defineProperty(bytes, 'byteLength', { value: 50 });
  const make = (b: Partial<typeof bounds>) =>
    captureRimeWavSpeechRequest({ ...profile(), bounds: { ...bounds, ...b } }, body());
  assert.throws(
    () => decodeRimeWavSpeechResponse(make({ maxResponseBytes: 51 }), bytes),
    InvalidRimeWavSpeech,
  );
  assert.throws(
    () => decodeRimeWavSpeechResponse(make({ maxEncodedAudioBytes: 68 }), bytes),
    InvalidRimeWavSpeech,
  );
  assert.deepEqual(
    Buffer.from(
      decodeRimeWavSpeechResponse(make({ maxResponseBytes: 52 }), bytes).audioBase64,
      'base64',
    ),
    wave(),
  );
});
test('projection byte budget is checked before base64 materialization', () => {
  const c = captureRimeWavSpeechRequest(
    { ...profile(), bounds: { ...bounds, maxProjectionBytes: 1 } },
    body(),
  );
  const original = Buffer.prototype.toString;
  let encoded = 0;
  Buffer.prototype.toString = function (...args: Parameters<typeof original>) {
    if (args[0] === 'base64') encoded++;
    return original.apply(this, args);
  };
  try {
    assert.throws(() => decodeRimeWavSpeechResponse(c, wave()), InvalidRimeWavSpeech);
    assert.equal(encoded, 0);
  } finally {
    Buffer.prototype.toString = original;
  }
});
test('supplied typed-array snapshots never evaluate shadowed properties, subclass accessors or iterators', () => {
  let calls = 0;
  class Supplied extends Uint8Array {}
  const supplied = new Supplied(wave());
  for (const key of ['byteLength', 'length', 'byteOffset', 'buffer', Symbol.iterator])
    Object.defineProperty(supplied, key, {
      get() {
        calls++;
        throw new Error('Synthetic accessor must not execute');
      },
    });
  const c = captureRimeWavSpeechRequest(profile(), body());
  const result = decodeRimeWavSpeechResponse(c, supplied);
  assert.equal(calls, 0);
  assert.deepEqual(Buffer.from(result.audioBase64, 'base64'), wave());
  supplied.fill(0);
  assert.deepEqual(Buffer.from(result.audioBase64, 'base64'), wave());
  for (const invalid of [
    new Proxy(wave(), {}),
    new DataView(wave().buffer),
    new Uint16Array(26),
    new Uint8Array(new SharedArrayBuffer(52)),
    Object.create(Uint8Array.prototype),
  ])
    assert.throws(
      () => decodeRimeWavSpeechResponse(c, invalid as Uint8Array),
      InvalidRimeWavSpeech,
    );
  const detached = wave();
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  assert.throws(() => decodeRimeWavSpeechResponse(c, detached), InvalidRimeWavSpeech);
});
test('strict supplied WAV rejects sentinels, truncation, trailing bytes, broken size/alignment/rate/channel and frame limits', () => {
  const c = captureRimeWavSpeechRequest(profile(), body());
  const mutate = (fn: (b: Buffer) => void) => {
    const b = wave();
    fn(b);
    return b;
  };
  for (const bytes of [
    wave().subarray(0, 51),
    Buffer.concat([wave(), Buffer.from([0])]),
    mutate((b) => b.writeUInt32LE(0xffffffff, 4)),
    mutate((b) => b.writeUInt32LE(0xffffffff, 40)),
    mutate((b) => b.writeUInt16LE(3, 20)),
    mutate((b) => b.writeUInt16LE(2, 22)),
    mutate((b) => b.writeUInt32LE(8000, 24)),
    mutate((b) => b.writeUInt32LE(1, 28)),
    mutate((b) => b.writeUInt16LE(4, 32)),
    mutate((b) => b.writeUInt16LE(8, 34)),
    mutate((b) => b.write('JUNK', 36)),
  ])
    assert.throws(() => decodeRimeWavSpeechResponse(c, bytes), InvalidRimeWavSpeech);
  for (const o of [
    { maxBytes: 51 },
    { maxFrames: 3 },
    { maxChunks: 1 },
    { expectedSampleRate: 8000 },
    { expectedChannels: 2 },
  ])
    assert.throws(
      () =>
        decodeRimeWavSpeechResponse(
          captureRimeWavSpeechRequest({ ...profile(), output: { ...output, ...o } }, body()),
          wave(),
        ),
      InvalidRimeWavSpeech,
    );
});
test('ancillary chunks are bounded uninterpreted data and never repair malformed ordering or padding', () => {
  const bytes = Buffer.concat([
    wave().subarray(0, 36),
    Buffer.from('JUNK'),
    Buffer.from([1, 0, 0, 0, 7, 0]),
    wave().subarray(36),
  ]);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  const c = captureRimeWavSpeechRequest(profile(), body());
  assert.equal(
    decodeRimeWavSpeechResponse(c, bytes).wave.ancillaryInterpretation,
    'not-interpreted',
  );
  const nonzero = Buffer.from(bytes);
  nonzero[45] = 1;
  assert.throws(() => decodeRimeWavSpeechResponse(c, nonzero), InvalidRimeWavSpeech);
  for (const o of [{ allowedAncillaryChunkIds: [] }, { maxAncillaryBytes: 9 }])
    assert.throws(
      () =>
        decodeRimeWavSpeechResponse(
          captureRimeWavSpeechRequest({ ...profile(), output: { ...output, ...o } }, body()),
          bytes,
        ),
      InvalidRimeWavSpeech,
    );
});
test('failed supplied data returns constant errors without body content or network access', () => {
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('unreachable');
  };
  try {
    const c = captureRimeWavSpeechRequest(profile(), body());
    assert.throws(
      () => decodeRimeWavSpeechResponse(c, Buffer.from('Synthetic private provider body')),
      (e) =>
        e instanceof InvalidRimeWavSpeech && e.message === 'Invalid bounded Rime WAV speech data',
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = old;
  }
});
test('verbatim dependency and all68 inventory preserve zero Rime model assignments independently from source enabled', () => {
  const helper = readFileSync(new URL('../src/providers/bounded-pcm16-wave.ts', import.meta.url));
  assert.equal(
    createHash('sha256').update(helper).digest('hex'),
    'd98ad382e0e1ebd34fb3189dcffaac6938cc1e9961efe1be7221a24573e1795d',
  );
  const raw = readFileSync(
    new URL('./fixtures/freellmapi-rime/credential-rows.json.txt', import.meta.url),
  );
  assert.equal(
    createHash('sha256').update(raw).digest('hex'),
    '0dd204061bd9b975cf556b9137a123b0ce3ef55e146decbfc471cfa060b5d0ab',
  );
  const j = JSON.parse(raw.toString());
  assert.equal(j.rows.length, 68);
  assert.equal(j.distinctPlatforms, 63);
  assert.equal(j.rows.filter((r: { platform: string }) => r.platform === 'rime').length, 1);
  const rime = j.rows.find((r: { rowRef: string }) => r.rowRef === 'credential-row-38');
  assert.equal(rime.sourceId, '38');
  assert.equal(rime.sourceEnabled, true);
  assert.equal(rime.effectiveEnabled, false);
  assert.equal(j.rows.filter((r: { effectiveEnabled: boolean }) => r.effectiveEnabled).length, 0);
});
