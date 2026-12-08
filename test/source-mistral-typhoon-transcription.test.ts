import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureMistralTyphoonRequest,
  decodeMistralTyphoonResponse,
  encodeMistralTyphoonRequest,
  InvalidMistralTyphoonProtocol,
} from '../src/providers/source-mistral-typhoon-transcription.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(
    new URL('./fixtures/freellmapi-transcription-native/rows.json.txt', import.meta.url),
  ),
);
const bounds = {
  maxInputBytes: 8192,
  maxMetadataBytes: 4096,
  maxFileBytes: 4096,
  maxWireBytes: 8192,
  maxWaveChunks: 8,
  maxFilenameBytes: 128,
  maxLanguageBytes: 64,
  maxResponseBytes: 4096,
  maxJsonDepth: 16,
  maxJsonNodes: 1000,
  maxTranscriptBytes: 1024,
  maxTranscriptCharacters: 1024,
  maxResponseLanguageBytes: 64,
  maxProjectionBytes: 4096,
};
const refs = [
  ['39', 'mistral', 'voxtral-mini-2602'],
  ['45', 'mistral', 'voxtral-mini-transcribe-3'],
  ['46', 'mistral', 'voxtral-small-transcribe-3'],
  ['42', 'typhoon', 'typhoon-asr-realtime'],
  ['43', 'typhoon', 'typhoon-isan-asr-realtime'],
  ['51', 'typhoon', 'typhoon-asr-edge'],
] as const;
function profile(sourceId = '39') {
  return {
    version: 'source-mistral-typhoon-wav-v1',
    sourceId,
    clientModelAlias: 'chosen-transcription',
    boundary: 'syntheticBoundary1090',
    inputFacet: { version: 'finalized-pcm16-wav-v1', channels: 1, sampleRate: 8000 },
    ...(['39', '45', '46'].includes(sourceId)
      ? { mistralOptions: { language: 'en', minTemperature: 0, maxTemperature: 0 } }
      : {}),
    bounds: { ...bounds },
  };
}
function wav() {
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
const body = {
  model: 'chosen-transcription',
  filename: 'synthetic.wav',
  mimeType: 'audio/wav',
  responseFormat: 'json',
};

test('six exact source native entities parse back with full WAV bytes and distinct options', async () => {
  for (const [id, platform, model] of refs) {
    const options = platform === 'mistral' ? { language: 'en', temperature: 0 } : {};
    const c = captureMistralTyphoonRequest(evidence, profile(id), { ...body, ...options }, wav());
    const encoded = encodeMistralTyphoonRequest(c);
    const form = await new Response(encoded.bytes, {
      headers: { 'Content-Type': encoded.contentType },
    }).formData();
    assert.deepEqual(
      [...form.keys()],
      platform === 'mistral' ? ['file', 'model', 'language', 'temperature'] : ['file', 'model'],
    );
    assert.equal(form.get('model'), model);
    assert.deepEqual(Buffer.from(await (form.get('file') as File).arrayBuffer()), wav());
    assert.equal(form.get('response_format'), null);
    assert.equal(
      c.samePlatformCredentialRowRef,
      platform === 'mistral' ? 'credential-row-9' : 'credential-row-16',
    );
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(c.wireBytes, encoded.bytes.byteLength);
  }
});
test('Typhoon option intent and Mistral unsupported prompt deny without serialization rescue', () => {
  for (const extra of [{ language: 'en' }, { temperature: 0 }, { prompt: 'Synthetic prompt' }]) {
    assert.throws(
      () => captureMistralTyphoonRequest(evidence, profile('42'), { ...body, ...extra }, wav()),
      InvalidMistralTyphoonProtocol,
    );
  }
  assert.throws(
    () =>
      captureMistralTyphoonRequest(
        evidence,
        profile(),
        { ...body, prompt: 'Synthetic prompt' },
        wav(),
      ),
    InvalidMistralTyphoonProtocol,
  );
});
test('supplied text and model absence versus returned identity never certify runtime completion or usage', () => {
  const c = captureMistralTyphoonRequest(evidence, profile('42'), body, wav());
  const result = decodeMistralTyphoonResponse(
    c,
    Buffer.from('{"text":"Synthetic transcript","usage":0}'),
  );
  assert.equal(result.modelIdentity, 'request-bound-not-returned');
  assert.equal(result.usage, 'unknown');
  assert.equal(result.nativeUsage, 'present-uninterpreted');
  assert.equal(result.completion, 'not-established');
  assert.throws(
    () =>
      decodeMistralTyphoonResponse(
        c,
        Buffer.from('{"text":"Synthetic transcript","model":"different"}'),
      ),
    InvalidMistralTyphoonProtocol,
  );
});

test('full entity overhead and every explicit input bound count before encoding success', () => {
  const p = profile('42'),
    file = wav();
  const c = captureMistralTyphoonRequest(evidence, p, body, file);
  assert.ok(c.wireBytes > file.length);
  assert.doesNotThrow(() =>
    captureMistralTyphoonRequest(
      evidence,
      { ...p, bounds: { ...bounds, maxFileBytes: file.length, maxWireBytes: c.wireBytes } },
      body,
      file,
    ),
  );
  for (const [key, cap] of [
    ['maxFileBytes', file.length - 1],
    ['maxWireBytes', c.wireBytes - 1],
    ['maxInputBytes', file.length],
    ['maxMetadataBytes', 1],
    ['maxFilenameBytes', 1],
    ['maxWaveChunks', 1],
  ] as const) {
    assert.throws(
      () =>
        captureMistralTyphoonRequest(
          evidence,
          { ...p, bounds: { ...bounds, [key]: cap } },
          body,
          file,
        ),
      InvalidMistralTyphoonProtocol,
    );
  }
  const changed = { ...profile(), bounds: { ...bounds, maxLanguageBytes: 1 } };
  assert.throws(
    () => captureMistralTyphoonRequest(evidence, changed, { ...body, language: 'en' }, file),
    InvalidMistralTyphoonProtocol,
  );
});

test('Mistral optional fields are caller intent with explicit independent profile limits', async () => {
  const p = profile();
  const c = captureMistralTyphoonRequest(evidence, p, body, wav());
  const e = encodeMistralTyphoonRequest(c);
  const form = await new Response(e.bytes, {
    headers: { 'Content-Type': e.contentType },
  }).formData();
  assert.deepEqual([...form.keys()], ['file', 'model'], 'profile language never silently inserted');
  for (const extra of [
    { language: 'fr' },
    { language: '' },
    { temperature: 1 },
    { temperature: -1 },
    { temperature: Number.NaN },
    { temperature: Number.POSITIVE_INFINITY },
    { response_format: 'json' },
    { responseFormat: 'vtt' },
    { model: 'different' },
    { prompt: '' },
  ]) {
    assert.throws(
      () => captureMistralTyphoonRequest(evidence, p, { ...body, ...extra }, wav()),
      InvalidMistralTyphoonProtocol,
    );
  }
  assert.throws(
    () =>
      captureMistralTyphoonRequest(
        evidence,
        { ...profile('42'), mistralOptions: p.mistralOptions },
        body,
        wav(),
      ),
    InvalidMistralTyphoonProtocol,
  );
  const noOptions = { ...p };
  delete noOptions.mistralOptions;
  assert.throws(
    () => captureMistralTyphoonRequest(evidence, noOptions, body, wav()),
    InvalidMistralTyphoonProtocol,
  );
});

test('filename, MIME and boundary injection controls cannot manufacture multipart fields', () => {
  for (const filename of [
    'x.wav\r\nX-Test: synthetic',
    'x.wav\n',
    'x".wav',
    '../x.wav',
    '.',
    '..',
    'é.wav',
    '\ud800.wav',
    'a'.repeat(129),
  ]) {
    assert.throws(
      () => captureMistralTyphoonRequest(evidence, profile('42'), { ...body, filename }, wav()),
      InvalidMistralTyphoonProtocol,
    );
  }
  for (const boundary of [
    'bad\r\nboundary',
    'syntheticBoundary1090\n',
    'synthetic Boundary',
    'é'.repeat(12),
    'x'.repeat(61),
  ]) {
    assert.throws(
      () => captureMistralTyphoonRequest(evidence, { ...profile('42'), boundary }, body, wav()),
      InvalidMistralTyphoonProtocol,
    );
  }
  assert.throws(
    () =>
      captureMistralTyphoonRequest(
        evidence,
        profile('42'),
        { ...body, mimeType: 'audio/wav\r\nX: synthetic' },
        wav(),
      ),
    InvalidMistralTyphoonProtocol,
  );
  const colliding = Buffer.alloc(84);
  wav().copy(colliding);
  colliding.writeUInt32LE(76, 4);
  colliding.writeUInt32LE(40, 40);
  Buffer.from('syntheticBoundary1090').copy(colliding, 44);
  assert.throws(
    () => captureMistralTyphoonRequest(evidence, profile('42'), body, colliding),
    InvalidMistralTyphoonProtocol,
  );
});

test('bounded supplied WAV requires exact finalized PCM16 block and sample framing', () => {
  const changes: ((b: Buffer) => void)[] = [
    (b) => {
      b.write('RIFX');
    },
    (b) => {
      b.writeUInt32LE(1, 4);
    },
    (b) => {
      b.writeUInt16LE(3, 20);
    },
    (b) => {
      b.writeUInt16LE(2, 22);
    },
    (b) => {
      b.writeUInt32LE(16000, 24);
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
      b.writeUInt32LE(9, 40);
    },
    (b) => {
      b.write('fake', 36);
    },
  ];
  for (const mutate of changes) {
    const bytes = wav();
    mutate(bytes);
    assert.throws(
      () => captureMistralTyphoonRequest(evidence, profile('42'), body, bytes),
      InvalidMistralTyphoonProtocol,
    );
  }
  assert.throws(
    () => captureMistralTyphoonRequest(evidence, profile('42'), body, wav().subarray(0, 51)),
    InvalidMistralTyphoonProtocol,
  );
});

test('private capture identity and defensive byte copies are data isolation, not authority', () => {
  const file = wav(),
    p = profile('42'),
    original = Buffer.from(file);
  const c = captureMistralTyphoonRequest(evidence, p, body, file);
  const first = encodeMistralTyphoonRequest(c);
  file.fill(0);
  first.bytes.fill(0);
  p.bounds.maxWireBytes = 1;
  const second = encodeMistralTyphoonRequest(c);
  assert.ok(Buffer.from(second.bytes).includes(original));
  assert.equal(second.wireDigest, c.wireDigest);
  assert.throws(() => encodeMistralTyphoonRequest({ ...c }), InvalidMistralTyphoonProtocol);
  assert.throws(
    () =>
      decodeMistralTyphoonResponse(
        JSON.parse(JSON.stringify(c)),
        Buffer.from('{"text":"Synthetic"}'),
      ),
    InvalidMistralTyphoonProtocol,
  );
});

test('strict response duplicate keys, model identity, malformed metadata and selected partial facets deny', () => {
  const c = captureMistralTyphoonRequest(evidence, profile('42'), body, wav());
  const raw = '{"text":"first","te\\u0078t":"second"}';
  assert.equal(JSON.parse(raw).text, 'second');
  for (const bytes of [
    Buffer.from(raw),
    Buffer.from([0xc0, 0xaf]),
    Buffer.from('{"text":"Synthetic","duration":1e999}'),
  ]) {
    assert.throws(() => decodeMistralTyphoonResponse(c, bytes), InvalidMistralTyphoonProtocol);
  }
  for (const extra of [
    { error: { message: 'Synthetic raw provider body' } },
    { model: null },
    { duration: -1 },
    { language: {} },
    { text: '\ud800' },
    { segments: [{}] },
    { status: 'pending' },
    { partial: false },
    { truncated: true },
  ]) {
    assert.throws(
      () =>
        decodeMistralTyphoonResponse(
          c,
          Buffer.from(JSON.stringify({ text: 'Synthetic', ...extra })),
        ),
      {
        name: 'InvalidMistralTyphoonProtocol',
        message: 'Invalid Mistral/Typhoon transcription protocol',
      },
    );
  }
});

test('response UTF8, JSON structure, transcript and projection caps apply to complete supplied bytes', () => {
  const raw = Buffer.from(
    '{"text":"Synthetic transcript","language":"en","usage":{"nested":{"observed":0}}}',
  );
  for (const key of [
    'maxResponseBytes',
    'maxJsonDepth',
    'maxJsonNodes',
    'maxTranscriptBytes',
    'maxTranscriptCharacters',
    'maxResponseLanguageBytes',
    'maxProjectionBytes',
  ] as const) {
    const c = captureMistralTyphoonRequest(
      evidence,
      { ...profile('42'), bounds: { ...bounds, [key]: 1 } },
      body,
      wav(),
    );
    assert.throws(() => decodeMistralTyphoonResponse(c, raw), InvalidMistralTyphoonProtocol);
  }
});

test('native zero and absence are uninterpreted observations, not billing or duration estimates', () => {
  const c = captureMistralTyphoonRequest(
    evidence,
    profile('42'),
    { ...body, responseFormat: 'text' },
    wav(),
  );
  for (const [value, state] of [
    [undefined, 'absent'],
    [null, 'null'],
    [0, 'present-uninterpreted'],
    [{ audio_seconds: 0 }, 'present-uninterpreted'],
  ] as const) {
    const r = decodeMistralTyphoonResponse(
      c,
      Buffer.from(
        JSON.stringify({
          text: '',
          ...(value === undefined ? {} : { usage: value }),
          model: c.sourceModelId,
          duration: 0,
        }),
      ),
    );
    assert.equal(r.modelIdentity, 'returned-match');
    assert.equal(r.nativeUsage, state);
    assert.equal(r.usage, 'unknown');
    assert.equal(r.duration.unit, 'not-established');
    assert.equal(r.requestedFormat, 'text');
  }
});

test('all15 transcription source rows and68 credential axes survive with remaining3 Cloudflare gaps', () => {
  const source = JSON.parse(
    readFileSync(
      new URL('./fixtures/freellmapi-transcription-native/rows.json.txt', import.meta.url),
      'utf8',
    ),
  ) as {
    rows: {
      sourceId: string;
      modality: string;
      keyRef: unknown;
      endpointScope: { value: unknown };
    }[];
  };
  const transcription = source.rows.filter((r) => r.modality === 'transcription');
  assert.equal(transcription.length, 15);
  const previous = ['33', '34', '38', '40', '41', '44'];
  const selected = refs.map((r) => r[0] as string);
  assert.deepEqual(
    transcription
      .filter((r) => !previous.includes(r.sourceId) && !selected.includes(r.sourceId))
      .map((r) => r.sourceId),
    ['35', '36', '37'],
  );
  assert.ok(transcription.every((r) => r.keyRef === null && r.endpointScope.value === ''));
  const credentials = JSON.parse(
    readFileSync(
      new URL(
        './fixtures/freellmapi-transcription-native/credential-rows.json.txt',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as {
    rows: {
      rowRef: string;
      platform: string;
      effectiveEnabled: boolean;
      customIdentity: unknown;
    }[];
  };
  assert.equal(credentials.rows.length, 68);
  assert.equal(new Set(credentials.rows.map((r) => r.platform)).size, 63);
  assert.equal(credentials.rows.filter((r) => r.customIdentity !== null).length, 6);
  assert.ok(credentials.rows.every((r) => !r.effectiveEnabled));
  assert.equal(credentials.rows.find((r) => r.platform === 'mistral')?.rowRef, 'credential-row-9');
  assert.equal(credentials.rows.find((r) => r.platform === 'typhoon')?.rowRef, 'credential-row-16');
});

test('six source codecs never contact any network or resolve credentials', () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('Unexpected transport');
  };
  try {
    for (const [id] of refs) {
      const c = captureMistralTyphoonRequest(evidence, profile(id), body, wav());
      encodeMistralTyphoonRequest(c);
      decodeMistralTyphoonResponse(c, Buffer.from('{"text":"Synthetic"}'));
    }
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(calls, 0);
});
