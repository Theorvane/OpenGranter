import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureGoogleAudioRequest,
  decodeGoogleInlineAudio,
  InvalidGoogleAudioProtocol,
} from '../src/providers/source-google-inline-audio.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 4096,
  maxTextBytes: 1024,
  maxTextCharacters: 512,
  maxWireBytes: 4096,
  maxResponseBytes: 1048576,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxBase64Bytes: 1048576,
  maxAudioBytes: 524288,
  maxWavBytes: 524332,
  maxSamples: 240000,
  maxDurationMillis: 10000,
  maxProjectionBytes: 1048576,
};
function profile(sourceId = '7', nativeOutput = 'pcm16-mono') {
  return {
    version: 'source-google-inline-audio-v1',
    sourceId,
    clientModelAlias: 'chosen-audio',
    voiceName: 'Kore',
    sampleRate: 24000,
    nativeOutput,
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-audio',
  input: 'Synthetic fixture only',
  voice: 'Kore',
  format: 'wav',
};
const pcm = Buffer.from([0, 0, 255, 127, 0, 128, 1, 0]);
const native = (audio: Uint8Array = pcm, mimeType = 'audio/L16;codec=pcm;rate=24000') =>
  Buffer.from(
    JSON.stringify({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ inlineData: { data: Buffer.from(audio).toString('base64'), mimeType } }],
          },
        },
      ],
    }),
  );
function wav(bytes: Uint8Array = pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF');
  h.writeUInt32LE(bytes.length + 36, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24);
  h.writeUInt32LE(48000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(bytes.length, 40);
  return Buffer.concat([h, bytes]);
}
test('six exact source rows capture REST AUDIO framing without native Live/default authority', () => {
  for (const [id, model] of [
    ['7', 'gemini-2.5-flash-preview-tts'],
    ['8', 'gemini-3.1-flash-tts-preview'],
    ['14', 'gemini-3.8-live'],
    ['15', 'gemini-3.8-live-extended-thinking'],
    ['20', 'gemini-3.8-flash-tts'],
    ['21', 'gemini-3.8-flash-lite-tts'],
  ]) {
    const c = captureGoogleAudioRequest(evidence, profile(id), input);
    assert.equal(c.sourceModelId, model);
    assert.equal(c.target.origin, 'https://generativelanguage.googleapis.com');
    assert.equal(c.target.path, `/v1beta/models/${model}:generateContent`);
    assert.deepEqual(JSON.parse(c.wire), {
      contents: [{ parts: [{ text: input.input }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
      },
    });
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
  }
});
test('explicit-rate PCM wraps deterministically while valid supplied WAV bytes remain unchanged', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input),
    r = decodeGoogleInlineAudio(c, native());
  assert.deepEqual(Buffer.from(r.audioBase64, 'base64'), wav());
  assert.equal(r.samples, 4);
  assert.equal(r.usage, 'unknown');
  assert.equal(r.modelIdentity, 'request-bound-not-returned');
  const c2 = captureGoogleAudioRequest(evidence, profile('7', 'wav-pcm16-mono'), input);
  assert.deepEqual(
    Buffer.from(decodeGoogleInlineAudio(c2, native(wav(), 'audio/wav')).audioBase64, 'base64'),
    wav(),
  );
});
test('MIME rate omission/mismatch, odd PCM, wrong framing and forged captures fail with constant errors', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  for (const raw of [
    native(pcm, 'audio/L16'),
    native(pcm, 'audio/L16;rate=48000'),
    native(pcm.subarray(0, 3)),
    native(wav(), 'audio/wav'),
  ])
    assert.throws(() => decodeGoogleInlineAudio(c, raw), InvalidGoogleAudioProtocol);
  assert.throws(() => decodeGoogleInlineAudio({ ...c }, native()), InvalidGoogleAudioProtocol);
});

test('selected candidate/content hidden partial-error and unsupported metadata never get rescued', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  for (const target of ['candidate', 'content']) {
    for (const key of ['partial', 'error', 'blocked']) {
      const body = JSON.parse(native().toString()) as NativeBody;
      const object = target === 'candidate' ? body.candidates[0] : body.candidates[0].content;
      object[key] = true;
      assert.throws(
        () => decodeGoogleInlineAudio(c, Buffer.from(JSON.stringify(body))),
        InvalidGoogleAudioProtocol,
      );
    }
  }
});

type NativePart = {
  inlineData: { data: string; mimeType: string; [key: string]: unknown };
  [key: string]: unknown;
};
type NativeCandidate = {
  finishReason?: string;
  index?: number;
  content: { role?: string; parts: [NativePart, ...NativePart[]]; [key: string]: unknown };
  [key: string]: unknown;
};
type NativeBody = { candidates: [NativeCandidate, ...NativeCandidate[]]; [key: string]: unknown };
function changeNative(change: (body: NativeBody) => void) {
  const body = JSON.parse(native().toString()) as NativeBody;
  change(body);
  return Buffer.from(JSON.stringify(body));
}
test('model/finish/candidate/part/encoding ambiguity denies rather than selecting a rescue', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  for (const change of [
    (b: NativeBody) => b.candidates.push(b.candidates[0]),
    (b: NativeBody) => b.candidates[0].content.parts.push(b.candidates[0].content.parts[0]),
    (b: NativeBody) => (b.candidates[0].content.parts[0].text = 'mixed'),
    (b: NativeBody) => (b.candidates[0].finishReason = 'MAX_TOKENS'),
    (b: NativeBody) => delete b.candidates[0].finishReason,
    (b: NativeBody) => (b.candidates[0].index = 1),
    (b: NativeBody) => (b.candidates[0].content.role = 'user'),
    (b: NativeBody) => (b.model = 'different'),
    (b: NativeBody) => (b.modelVersion = 'different'),
    (b: NativeBody) => (b.error = { message: 'raw-private-upstream' }),
    (b: NativeBody) => (b.partial = true),
    (b: NativeBody) => (b.candidates[0].content.parts[0].inlineData.data = 'AA==\n'),
    (b: NativeBody) => (b.candidates[0].content.parts[0].inlineData.data = 'AB=='),
    (b: NativeBody) =>
      (b.candidates[0].content.parts[0].inlineData.url = 'https://unfetched.invalid/'),
  ]) {
    assert.throws(
      () => decodeGoogleInlineAudio(c, changeNative(change)),
      InvalidGoogleAudioProtocol,
    );
  }
  const b = JSON.parse(native().toString()) as NativeBody;
  b.model = 'gemini-2.5-flash-preview-tts';
  assert.equal(
    decodeGoogleInlineAudio(c, Buffer.from(JSON.stringify(b))).modelIdentity,
    'returned-match',
  );
});
test('strict MIME/rate and explicit source PCM interpretation do not guess defaults or transcode', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  for (const mime of [
    'audio/wav',
    'audio/pcm;rate=24000',
    'audio/L16;rate=024000',
    'audio/L16;rate=-1',
    'audio/L16;rate=24000;channels=2',
    'audio/L16;rate=24000suffix',
    ' audio/L16;rate=24000',
    'audio/L16;codec=other;rate=24000',
  ]) {
    assert.throws(() => decodeGoogleInlineAudio(c, native(pcm, mime)), InvalidGoogleAudioProtocol);
  }
  assert.equal(decodeGoogleInlineAudio(c, native(pcm, 'audio/L16;rate=24000')).samples, 4);
});
test('supplied WAV exact RIFF format byte-rate block sample and framing guards, fmt18 control', () => {
  const c = captureGoogleAudioRequest(evidence, profile('7', 'wav-pcm16-mono'), input);
  const invalid: Buffer[] = [wav().subarray(0, 43), Buffer.concat([wav(), Buffer.from([0, 0])])];
  for (const [offset, value, bytes] of [
    [4, 4294967295, 4],
    [16, 4294967295, 4],
    [20, 3, 2],
    [22, 2, 2],
    [24, 48000, 4],
    [28, 1, 4],
    [32, 4, 2],
    [34, 8, 2],
    [40, 3, 4],
  ] as const) {
    const v = wav();
    if (bytes === 4) v.writeUInt32LE(value, offset);
    else v.writeUInt16LE(value, offset);
    invalid.push(v);
  }
  const eighteen = Buffer.concat([wav().subarray(0, 36), Buffer.from([0, 0]), wav().subarray(36)]);
  eighteen.writeUInt32LE(18, 16);
  eighteen.writeUInt32LE(eighteen.length - 8, 4);
  assert.equal(
    decodeGoogleInlineAudio(c, native(eighteen, 'audio/x-wav')).audioBase64,
    eighteen.toString('base64'),
  );
  const badExtension = Buffer.from(eighteen);
  badExtension.writeUInt16LE(1, 36);
  invalid.push(badExtension);
  for (const bad of invalid)
    assert.throws(
      () => decodeGoogleInlineAudio(c, native(bad, 'audio/wav')),
      InvalidGoogleAudioProtocol,
    );
});
test('every byte/sample/duration/projection bound is independently enforceable', () => {
  for (const [key, value] of [
    ['maxResponseBytes', 10],
    ['maxBase64Bytes', 2],
    ['maxAudioBytes', 2],
    ['maxWavBytes', 45],
    ['maxSamples', 1],
    ['maxProjectionBytes', 10],
    ['maxJsonDepth', 1],
    ['maxJsonNodes', 1],
  ] as const) {
    const p = profile();
    p.bounds[key] = value;
    const c = captureGoogleAudioRequest(evidence, p, input);
    assert.throws(() => decodeGoogleInlineAudio(c, native()), InvalidGoogleAudioProtocol);
  }
  const p = profile();
  p.bounds.maxDurationMillis = 1;
  const c = captureGoogleAudioRequest(evidence, p, input);
  assert.throws(
    () => decodeGoogleInlineAudio(c, native(Buffer.alloc(50))),
    InvalidGoogleAudioProtocol,
  );
  assert.equal(decodeGoogleInlineAudio(c, native(Buffer.alloc(48))).samples, 24);
  const small = profile();
  small.bounds.maxWavBytes = 46;
  small.bounds.maxAudioBytes = 2;
  assert.equal(
    Buffer.from(
      decodeGoogleInlineAudio(
        captureGoogleAudioRequest(evidence, small, input),
        native(pcm.subarray(0, 2)),
      ).audioBase64,
      'base64',
    ).length,
    46,
  );
});
test('complete input/wire bytes, UTF8 characters and unsupported caller intent are bounded', () => {
  for (const change of [
    { model: 'auto' },
    { voice: 'alloy' },
    { voice: 'kore' },
    { format: 'mp3' },
    { url: 'https://caller.invalid' },
    { input: ' ' },
    { input: '\ud800' },
    { sampleRate: 24000 },
  ])
    assert.throws(
      () => captureGoogleAudioRequest(evidence, profile(), { ...input, ...change }),
      InvalidGoogleAudioProtocol,
    );
  for (const key of ['voice', 'format', 'model', 'input']) {
    const value: Record<string, unknown> = { ...input };
    delete value[key];
    assert.throws(
      () => captureGoogleAudioRequest(evidence, profile(), value),
      InvalidGoogleAudioProtocol,
    );
  }
  for (const [key, value] of [
    ['maxInputBytes', 1],
    ['maxTextBytes', 1],
    ['maxTextCharacters', 1],
    ['maxWireBytes', 1],
  ] as const) {
    const p = profile();
    p.bounds[key] = value;
    assert.throws(() => captureGoogleAudioRequest(evidence, p, input), InvalidGoogleAudioProtocol);
  }
  for (const sampleRate of [0, 1, 192001, Infinity, NaN, 24000.5])
    assert.throws(
      () => captureGoogleAudioRequest(evidence, { ...profile(), sampleRate }, input),
      InvalidGoogleAudioProtocol,
    );
  for (const sourceId of ['12', '16', '19', '47'])
    assert.throws(
      () => captureGoogleAudioRequest(evidence, profile(sourceId), input),
      InvalidGoogleAudioProtocol,
    );
});
test('native usage absence null empty partial and reported zero never infer billed zero', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [{}, 'empty'],
    [{ promptTokenCount: 0 }, 'partial'],
    [{ promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 }, 'reported'],
  ] as const) {
    const r = decodeGoogleInlineAudio(
      c,
      changeNative((b) => {
        if (value !== undefined) b.usageMetadata = value;
      }),
    );
    assert.equal(r.usage, 'unknown');
    assert.equal(r.nativeUsage.state, state);
    assert.equal(r.completion, 'not-established');
  }
  for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '0', null])
    assert.throws(
      () =>
        decodeGoogleInlineAudio(
          c,
          changeNative((b) => (b.usageMetadata = { promptTokenCount: value })),
        ),
      InvalidGoogleAudioProtocol,
    );
});
test('raw UTF8 JSON escaped duplicate BOM and constant-error boundaries are preserved', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input);
  const valid = native();
  assert.equal(
    decodeGoogleInlineAudio(c, Buffer.concat([Buffer.from([239, 187, 191]), valid])).samples,
    4,
  );
  for (const bad of [
    Buffer.from('{"candidates":[],"candidate\u0073":[]}'),
    Buffer.from('{"candidates":[],"candidates":[]}'),
    Buffer.from([255]),
    Buffer.concat([valid, Buffer.from('x')]),
  ]) {
    assert.throws(
      () => decodeGoogleInlineAudio(c, bad),
      (e: unknown) =>
        e instanceof InvalidGoogleAudioProtocol &&
        e.message === 'Invalid Google inline audio protocol',
    );
  }
  const p = profile();
  p.bounds.maxResponseBytes = valid.length;
  assert.throws(
    () =>
      decodeGoogleInlineAudio(
        captureGoogleAudioRequest(evidence, p, input),
        Buffer.concat([Buffer.from([239, 187, 191]), valid]),
      ),
    InvalidGoogleAudioProtocol,
  );
});
test('capture/profile/response immutability and complete source accounting are not authority', () => {
  const p = profile(),
    c = captureGoogleAudioRequest(evidence, p, input);
  p.sampleRate = 48000;
  p.bounds.maxSamples = 1;
  assert.equal(decodeGoogleInlineAudio(c, native()).samples, 4);
  assert.throws(() => Object.assign(c.body, { voice: 'Puck' }), TypeError);
  const r = decodeGoogleInlineAudio(c, native());
  assert.throws(() => Object.assign(r, { usage: 'zero' }), TypeError);
  const all = JSON.parse(
    readFileSync(
      new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url),
      'utf8',
    ),
  ) as { rows: Array<{ modality: string; platform: string; sourceId: string }> };
  assert.equal(all.rows.length, 57);
  assert.equal(all.rows.filter((x) => x.modality === 'audio').length, 16);
  assert.deepEqual(
    all.rows
      .filter((x) => x.modality === 'audio' && x.platform === 'google')
      .map((x) => x.sourceId),
    ['7', '8', '14', '15', '20', '21'],
  );
});
test('codec never fetches or resolves an identity/secret', () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    throw Error('forbidden');
  };
  try {
    for (const id of ['7', '8', '14', '15', '20', '21'])
      assert.equal(
        decodeGoogleInlineAudio(captureGoogleAudioRequest(evidence, profile(id), input), native())
          .samples,
        4,
      );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('decoded duplicate keys deny even when ordinary JSON parse would retain a completely valid final candidate', () => {
  const c = captureGoogleAudioRequest(evidence, profile(), input),
    valid = native().toString();
  for (const key of ['candidates', `candidate${String.fromCharCode(92)}u0073`]) {
    const raw = Buffer.from(`{"${key}":[],${valid.slice(1)}`);
    assert.deepEqual(JSON.parse(raw.toString()), JSON.parse(valid));
    assert.throws(() => decodeGoogleInlineAudio(c, raw), InvalidGoogleAudioProtocol);
  }
});

test('verbatim dependency and fixture pins, multibyte limits, and distinct source-row namespaces remain explicit', () => {
  for (const [path, expected] of [
    [
      '../src/providers/source-media-evidence.ts',
      '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
    ],
    [
      '../src/providers/source-decision-choice-noul.ts',
      '2e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13',
    ],
    [
      './fixtures/freellmapi-media/rows.sanitized.json.txt',
      '7b0179355f85f92476b23e4bab2025c32fead2162144ed14bf4f6496c80a65ec',
    ],
  ] as const)
    assert.equal(
      createHash('sha256')
        .update(readFileSync(new URL(path, import.meta.url)))
        .digest('hex'),
      expected,
    );
  const p = profile();
  p.bounds.maxTextCharacters = 1;
  p.bounds.maxTextBytes = 2;
  assert.throws(
    () => captureGoogleAudioRequest(evidence, p, { ...input, input: '한' }),
    InvalidGoogleAudioProtocol,
  );
  p.bounds.maxTextBytes = 3;
  assert.equal(
    captureGoogleAudioRequest(evidence, p, { ...input, input: '한' }).samePlatformCredentialRowRef,
    'credential-row-7',
  );
});

test('all six original source model IDs join Google credential7 without conflating models-2, Kilo credential2 or media-row7', () => {
  const w = JSON.parse(
    readFileSync(
      new URL(
        './fixtures/freellmapi-media/google-audio-namespace-crosswalk.json.txt',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as {
    credentialRows: Array<{
      rowRef: string;
      sourceId: string;
      platform: string;
      effectiveEnabled: boolean;
      sourceEnabled: boolean;
      customIdentity: string | null;
    }>;
    modelRows: Array<{
      rowRef: string;
      platform: string;
      sourceModelId: string;
      keyRow: null;
      endpointScope: string;
      modality: string;
    }>;
  };
  assert.equal(w.credentialRows.length, 68);
  assert.equal(w.credentialRows.filter((x) => x.customIdentity !== null).length, 6);
  assert.equal(w.credentialRows.filter((x) => x.sourceEnabled).length, 67);
  assert.ok(w.credentialRows.every((x) => x.effectiveEnabled === false));
  const google = w.credentialRows.find((x) => x.platform === 'google');
  assert.deepEqual(google?.rowRef, 'credential-row-7');
  assert.equal(google?.sourceId, '7');
  assert.equal(w.credentialRows.find((x) => x.rowRef === 'credential-row-2')?.platform, 'kilo');
  assert.equal(w.modelRows.find((x) => x.rowRef === 'models-2')?.platform, 'google');
  const rows = JSON.parse(
    readFileSync(
      new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url),
      'utf8',
    ),
  ) as {
    rows: Array<{
      sourceId: string;
      platform: string;
      modality: string;
      model_id: string;
      keyRef: null;
    }>;
  };
  for (const row of rows.rows.filter((x) => x.platform === 'google' && x.modality === 'audio')) {
    const original = w.modelRows.find(
      (x) => x.sourceModelId === row.model_id && x.modality === 'audio',
    );
    assert.equal(original?.rowRef, `media_models-${row.sourceId}`);
    assert.equal(original?.keyRow, null);
    assert.equal(original?.endpointScope, '');
    const c = captureGoogleAudioRequest(evidence, profile(row.sourceId), input);
    assert.equal(c.sourceId, row.sourceId);
    assert.equal(c.sourceModelId, original?.sourceModelId);
    assert.equal(c.samePlatformCredentialRowRef, google?.rowRef);
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
  }
});
