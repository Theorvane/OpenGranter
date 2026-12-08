import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureElectronHubWavSpeechRequest,
  decodeElectronHubWavSpeechResponse,
  InvalidElectronHubWavSpeech,
} from '../src/providers/source-electronhub-wav-speech.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const raw = readFileSync(
  new URL('./fixtures/freellmapi-electronhub-wav/rows.json.txt', import.meta.url),
);
const evidence = captureSourceMediaEvidence(raw);
const bounds = {
  maxInputBytes: 4096,
  maxTextBytes: 1024,
  maxTextCharacters: 512,
  maxVoiceBytes: 64,
  maxWireBytes: 4096,
  maxResponseBytes: 4096,
  maxEncodedAudioBytes: 8192,
  maxProjectionBytes: 8192,
};
const output = {
  version: 'bounded-pcm16-wave-v1',
  maxBytes: 4096,
  maxChunks: 8,
  maxFrames: 64,
  expectedSampleRate: 8000,
  expectedChannels: 1,
  maxAncillaryBytes: 128,
  allowedAncillaryChunkIds: ['JUNK', 'LIST'],
};
function profile(sourceId = '16') {
  return {
    version: 'source-electronhub-wav-speech-v1',
    sourceId,
    clientModelAlias: 'chosen-speech',
    voice: sourceId === '18' ? 'sara' : 'Kore',
    output: { ...output },
    bounds: { ...bounds },
  };
}
function body(sourceId = '16') {
  return {
    model: 'chosen-speech',
    input: 'Synthetic speech\r\nSecond line',
    voice: sourceId === '18' ? 'sara' : 'Kore',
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
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(8, 40);
  b.set([13, 10, 0, 255, 1, 0, 2, 0], 44);
  return b;
}
test('three exact source speech bodies preserve explicit voice and WAV intent without invented output guarantees', () => {
  for (const [id, model] of [
    ['16', 'gemini-3.8-flash-tts'],
    ['17', 'gemini-3.8-flash-lite-tts'],
    ['18', 'humain-tts'],
  ]) {
    const c = captureElectronHubWavSpeechRequest(evidence, profile(id), body(id));
    assert.deepEqual(JSON.parse(c.wire), {
      model,
      input: body(id).input,
      voice: body(id).voice,
      response_format: 'wav',
    });
    assert.equal(c.samePlatformCredentialRowRef, 'credential-row-40');
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(c.target.origin, 'https://api.electronhub.ai');
    assert.equal(c.target.path, '/v1/audio/speech');
    assert.equal(c.outputProfileAuthority, 'proposed-acceptance-guard-only');
  }
});
test('supplied binary PCM16 WAV is preserved once without transcode, quality, model-return or billed-usage inference', () => {
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), body()),
    bytes = wave(),
    r = decodeElectronHubWavSpeechResponse(c, bytes);
  assert.deepEqual(Buffer.from(r.audioBase64, 'base64'), bytes);
  assert.equal(r.contentType, 'audio/wav');
  assert.equal(r.wave.frameCount, 4);
  assert.equal(r.modelIdentity, 'request-bound-not-returned');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.nativeUsage, 'absent');
  assert.equal(r.quality, 'not-measured');
  assert.equal(r.completion, 'not-established');
});
test('source default alloy mapping and incompatible format or richer caller intent deny instead of rescue', () => {
  for (const extra of [
    { voice: 'alloy' },
    { voice: '' },
    { voice: 'Other' },
    { format: 'mp3' },
    { format: 'pcm' },
    { speed: 1 },
    { sample_rate: 8000 },
    { channels: 1 },
    { headers: {} },
    { model: 'different' },
  ])
    assert.throws(
      () => captureElectronHubWavSpeechRequest(evidence, profile(), { ...body(), ...extra }),
      InvalidElectronHubWavSpeech,
    );
  assert.throws(
    () =>
      captureElectronHubWavSpeechRequest(
        evidence,
        { ...profile(), voice: 'alloy' },
        { ...body(), voice: 'alloy' },
      ),
    InvalidElectronHubWavSpeech,
  );
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), body());
  assert.throws(
    () => decodeElectronHubWavSpeechResponse(c, Buffer.from('ID3Synthetic unsupported MP3 bytes')),
    InvalidElectronHubWavSpeech,
  );
  assert.throws(
    () =>
      decodeElectronHubWavSpeechResponse(
        c,
        Buffer.from('{"error":"Synthetic private provider body"}'),
      ),
    { name: 'InvalidElectronHubWavSpeech', message: 'Invalid ElectronHub WAV speech protocol' },
  );
});

test('complete input and wire caps distinguish UTF8 bytes from UTF16 character units', () => {
  for (const key of [
    'maxInputBytes',
    'maxTextBytes',
    'maxTextCharacters',
    'maxVoiceBytes',
    'maxWireBytes',
  ] as const)
    assert.throws(
      () =>
        captureElectronHubWavSpeechRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: 1 } },
          body(),
        ),
      InvalidElectronHubWavSpeech,
    );
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), body()),
    size = Buffer.byteLength(c.wire);
  assert.doesNotThrow(() =>
    captureElectronHubWavSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxWireBytes: size } },
      body(),
    ),
  );
  assert.throws(
    () =>
      captureElectronHubWavSpeechRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: size - 1 } },
        body(),
      ),
    InvalidElectronHubWavSpeech,
  );
  const emoji = { ...body(), input: '😀' };
  assert.doesNotThrow(() =>
    captureElectronHubWavSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxTextBytes: 4, maxTextCharacters: 2 } },
      emoji,
    ),
  );
  assert.throws(
    () =>
      captureElectronHubWavSpeechRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextBytes: 3 } },
        emoji,
      ),
    InvalidElectronHubWavSpeech,
  );
  assert.throws(
    () =>
      captureElectronHubWavSpeechRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextCharacters: 1 } },
        emoji,
      ),
    InvalidElectronHubWavSpeech,
  );
});

test('voice control/alias ambiguity and unsupported input forms never change caller intent', () => {
  for (const voice of ['Kore\r\nX-Test: synthetic', 'Kore\n', 'é', 'Kore"', 'Kore ', '\ud800'])
    assert.throws(
      () =>
        captureElectronHubWavSpeechRequest(evidence, { ...profile(), voice }, { ...body(), voice }),
      InvalidElectronHubWavSpeech,
    );
  for (const input of ['', '   ', '\u0000', '\ud800'])
    assert.throws(
      () => captureElectronHubWavSpeechRequest(evidence, profile(), { ...body(), input }),
      InvalidElectronHubWavSpeech,
    );
  const noVoice: { voice?: string; model: string; input: string; format: string } = { ...body() };
  delete noVoice.voice;
  assert.throws(
    () => captureElectronHubWavSpeechRequest(evidence, profile(), noVoice),
    InvalidElectronHubWavSpeech,
  );
  const supplied = 'Synthetic ","voice":"Other\r\nNext line';
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), { ...body(), input: supplied });
  assert.deepEqual(JSON.parse(c.wire), {
    model: 'gemini-3.8-flash-tts',
    input: supplied,
    voice: 'Kore',
    response_format: 'wav',
  });
});

test('output profiles are validated data bounds and never become request fields or approval handles', () => {
  for (const output of [
    undefined,
    {},
    { ...profile().output, maxBytes: 0 },
    { ...profile().output, expectedChannels: 3 },
    { ...profile().output, allowedAncillaryChunkIds: ['JUNK', 'JUNK'] },
  ])
    assert.throws(
      () => captureElectronHubWavSpeechRequest(evidence, { ...profile(), output }, body()),
      InvalidElectronHubWavSpeech,
    );
  assert.throws(
    () => captureElectronHubWavSpeechRequest(evidence, { ...profile(), approved: true }, body()),
    InvalidElectronHubWavSpeech,
  );
  assert.throws(
    () => captureElectronHubWavSpeechRequest(evidence, profile('12'), body()),
    InvalidElectronHubWavSpeech,
  );
  const c = captureElectronHubWavSpeechRequest(
    evidence,
    { ...profile(), output: { ...output, expectedChannels: 2, expectedSampleRate: 16000 } },
    body(),
  );
  assert.deepEqual(Object.keys(JSON.parse(c.wire)), ['model', 'input', 'voice', 'response_format']);
  assert.throws(() => decodeElectronHubWavSpeechResponse(c, wave()), InvalidElectronHubWavSpeech);
});

test('encoded audio, response bytes and complete projection caps reject without clipping or wrapping', () => {
  const bytes = wave(),
    encoded = 4 * Math.ceil(bytes.length / 3);
  const exact = captureElectronHubWavSpeechRequest(
    evidence,
    { ...profile(), bounds: { ...bounds, maxEncodedAudioBytes: encoded } },
    body(),
  );
  assert.equal(decodeElectronHubWavSpeechResponse(exact, bytes).audioBase64.length, encoded);
  for (const extra of [{ maxEncodedAudioBytes: encoded - 1 }, { maxProjectionBytes: 1 }]) {
    const c = captureElectronHubWavSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, ...extra } },
      body(),
    );
    assert.throws(() => decodeElectronHubWavSpeechResponse(c, bytes), InvalidElectronHubWavSpeech);
  }
  const tiny = captureElectronHubWavSpeechRequest(
    evidence,
    {
      ...profile(),
      output: { ...output, maxBytes: 51 },
      bounds: { ...bounds, maxResponseBytes: 51 },
    },
    body(),
  );
  assert.throws(() => decodeElectronHubWavSpeechResponse(tiny, bytes), InvalidElectronHubWavSpeech);
});

test('intrinsic typed-array extent is validated before copying, ignoring forged metadata', () => {
  const make = (b: Partial<typeof bounds>, o: Partial<typeof output> = {}) =>
    captureElectronHubWavSpeechRequest(
      evidence,
      { ...profile(), output: { ...output, ...o }, bounds: { ...bounds, ...b } },
      body(),
    );
  let lengthReads = 0,
    copies = 0;
  const large = new Uint8Array(1024 * 1024);
  Object.defineProperty(large, 'byteLength', { value: 1 });
  Object.defineProperty(large, 'length', {
    get() {
      lengthReads++;
      return 1;
    },
  });
  const originalFrom = Buffer.from;
  Buffer.from = function (...args: unknown[]) {
    copies++;
    return (originalFrom as (...a: unknown[]) => Buffer).apply(Buffer, args);
  } as typeof Buffer.from;
  try {
    assert.throws(
      () => decodeElectronHubWavSpeechResponse(make({}), large),
      InvalidElectronHubWavSpeech,
    );
  } finally {
    Buffer.from = originalFrom;
  }
  assert.equal(lengthReads, 0);
  assert.equal(copies, 0);
  const forged = wave();
  Object.defineProperty(forged, 'byteLength', { value: 50 });
  assert.throws(
    () =>
      decodeElectronHubWavSpeechResponse(make({ maxResponseBytes: 51 }, { maxBytes: 51 }), forged),
    InvalidElectronHubWavSpeech,
  );
  assert.throws(
    () => decodeElectronHubWavSpeechResponse(make({}, { maxBytes: 51 }), forged),
    InvalidElectronHubWavSpeech,
  );
  assert.throws(
    () => decodeElectronHubWavSpeechResponse(make({ maxEncodedAudioBytes: 71 }), forged),
    InvalidElectronHubWavSpeech,
  );
  assert.deepEqual(
    Buffer.from(
      decodeElectronHubWavSpeechResponse(make({ maxResponseBytes: 52 }, { maxBytes: 52 }), forged)
        .audioBase64,
      'base64',
    ),
    wave(),
  );
  const backing = Buffer.alloc(60);
  wave().copy(backing, 4);
  const view = new Uint8Array(backing.buffer, backing.byteOffset + 4, 52);
  assert.deepEqual(
    Buffer.from(decodeElectronHubWavSpeechResponse(make({}), view).audioBase64, 'base64'),
    wave(),
  );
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
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), body());
  const result = decodeElectronHubWavSpeechResponse(c, supplied);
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
      () => decodeElectronHubWavSpeechResponse(c, invalid as Uint8Array),
      InvalidElectronHubWavSpeech,
    );
  const detached = wave();
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  assert.throws(() => decodeElectronHubWavSpeechResponse(c, detached), InvalidElectronHubWavSpeech);
});

test('projection byte budget is preflighted before base64 materialization at exact boundaries', () => {
  const make = (maxProjectionBytes: number) =>
    captureElectronHubWavSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxProjectionBytes } },
      body(),
    );
  const projected = Buffer.byteLength(
    JSON.stringify(decodeElectronHubWavSpeechResponse(make(8192), wave())),
  );
  assert.equal(
    Buffer.byteLength(JSON.stringify(decodeElectronHubWavSpeechResponse(make(projected), wave()))),
    projected,
  );
  const original = Buffer.prototype.toString;
  let encoded = 0;
  Buffer.prototype.toString = function (...args: Parameters<typeof original>) {
    if (args[0] === 'base64') encoded++;
    return original.apply(this, args);
  };
  try {
    for (const budget of [1, projected - 1])
      assert.throws(
        () => decodeElectronHubWavSpeechResponse(make(budget), wave()),
        InvalidElectronHubWavSpeech,
      );
    assert.equal(encoded, 0);
  } finally {
    Buffer.prototype.toString = original;
  }
});

test('profile and input snapshots, private response context and supplied bytes remain isolated', () => {
  const p = profile(),
    input = body(),
    c = captureElectronHubWavSpeechRequest(evidence, p, input);
  p.output.expectedSampleRate = 16000;
  p.bounds.maxEncodedAudioBytes = 1;
  input.voice = 'Other';
  const bytes = wave(),
    r = decodeElectronHubWavSpeechResponse(c, bytes);
  bytes.fill(0);
  assert.equal(Buffer.from(r.audioBase64, 'base64').toString('ascii', 0, 4), 'RIFF');
  assert.equal(JSON.parse(c.wire).voice, 'Kore');
  assert.ok(Object.isFrozen(r.wave));
  assert.ok(Object.isFrozen(c.body));
  for (const forged of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeElectronHubWavSpeechResponse(forged, wave()),
      InvalidElectronHubWavSpeech,
    );
  assert.throws(
    () => captureElectronHubWavSpeechRequest({ ...evidence }, profile(), body()),
    InvalidElectronHubWavSpeech,
  );
});

test('untrusted profile accessors deny before evaluation, and malformed native bytes stay constant-error data', () => {
  let touched = 0;
  const p = {
    ...profile(),
    get voice() {
      touched++;
      return 'Kore';
    },
  };
  assert.throws(
    () => captureElectronHubWavSpeechRequest(evidence, p, body()),
    InvalidElectronHubWavSpeech,
  );
  assert.equal(touched, 0);
  const c = captureElectronHubWavSpeechRequest(evidence, profile(), body());
  const malformed = wave();
  malformed.writeUInt32LE(0xffffffff, 40);
  assert.throws(() => decodeElectronHubWavSpeechResponse(c, malformed), {
    name: 'InvalidElectronHubWavSpeech',
    message: 'Invalid ElectronHub WAV speech protocol',
  });
});

test('all16 audio rows and68 inactive credential identities remain preserved with3 explicit Cloudflare gaps', () => {
  const source = JSON.parse(raw.toString()) as {
    rows: {
      sourceId: string;
      modality: string;
      keyRef: unknown;
      endpointScope: { value: unknown };
    }[];
  };
  const audio = source.rows.filter((r) => r.modality === 'audio');
  assert.equal(audio.length, 16);
  const prior = ['7', '8', '12', '13', '14', '15', '19', '20', '21', '49'],
    current = ['16', '17', '18'];
  assert.deepEqual(
    audio
      .filter((r) => !prior.includes(r.sourceId) && !current.includes(r.sourceId))
      .map((r) => r.sourceId),
    ['4', '5', '6'],
  );
  assert.ok(audio.every((r) => r.keyRef === null && r.endpointScope.value === ''));
  const credentials = JSON.parse(
    readFileSync(
      new URL('./fixtures/freellmapi-electronhub-wav/credential-rows.json.txt', import.meta.url),
      'utf8',
    ),
  ) as {
    rows: {
      platform: string;
      rowRef: string;
      sourceEnabled: boolean;
      effectiveEnabled: boolean;
      customIdentity: unknown;
    }[];
  };
  assert.equal(credentials.rows.length, 68);
  assert.equal(new Set(credentials.rows.map((r) => r.platform)).size, 63);
  assert.equal(credentials.rows.filter((r) => r.customIdentity !== null).length, 6);
  assert.equal(credentials.rows.filter((r) => r.sourceEnabled).length, 67);
  assert.ok(credentials.rows.every((r) => !r.effectiveEnabled));
  assert.equal(
    credentials.rows.find((r) => r.platform === 'electronhub')?.rowRef,
    'credential-row-40',
  );
});

test('all3 native body and supplied WAV paths perform zero network, credential lookup or playback', () => {
  const prior = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const id of ['16', '17', '18']) {
      const c = captureElectronHubWavSpeechRequest(evidence, profile(id), body(id));
      decodeElectronHubWavSpeechResponse(c, wave());
    }
  } finally {
    globalThis.fetch = prior;
  }
  assert.equal(calls, 0);
});

test('every ASCII control decision preserves CR LF tab and rejects the other C0 and DEL values', () => {
  for (let cp = 0; cp < 128; cp++) {
    const input = { ...body(), input: `A${String.fromCharCode(cp)}B` };
    if ((cp < 32 && cp !== 9 && cp !== 10 && cp !== 13) || cp === 127)
      assert.throws(
        () => captureElectronHubWavSpeechRequest(evidence, profile(), input),
        InvalidElectronHubWavSpeech,
      );
    else assert.doesNotThrow(() => captureElectronHubWavSpeechRequest(evidence, profile(), input));
  }
});
