import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureMultipartTranscriptionRequest,
  decodeMultipartTranscriptionResponse,
  encodeMultipartTranscriptionRequest,
  InvalidMultipartTranscriptionProtocol,
} from '../src/providers/source-multipart-transcription.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 32768,
  maxMetadataBytes: 4096,
  maxFileBytes: 8192,
  maxWireBytes: 32768,
  maxWaveChunks: 10,
  maxFilenameBytes: 128,
  maxLanguageBytes: 64,
  maxPromptBytes: 1024,
  maxPromptCharacters: 512,
  maxResponseBytes: 8192,
  maxJsonDepth: 16,
  maxJsonNodes: 500,
  maxTranscriptBytes: 4096,
  maxTranscriptCharacters: 2048,
  maxResponseLanguageBytes: 100,
  maxProjectionBytes: 8192,
};
function profile(sourceId: '33' | '34' | '38' | '40' | '41' | '44' = '33') {
  return {
    version: 'source-multipart-transcription-v1',
    sourceId,
    clientModelAlias: 'chosen-stt',
    language: 'en',
    boundary: 'synthetic-boundary-1078',
    inputFacet: { version: 'finalized-pcm16-wav-v1', channels: 1, sampleRate: 16000 },
    ...(['33', '34'].includes(sourceId)
      ? { groqOptions: { allowPrompt: true, minTemperature: 0, maxTemperature: 1 } }
      : {}),
    bounds: { ...bounds },
  };
}
const input = {
  model: 'chosen-stt',
  filename: 'synthetic.wav',
  mimeType: 'audio/wav',
  language: 'en',
  responseFormat: 'json',
};
function wave() {
  const b = Buffer.alloc(48);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(40, 4);
  b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(4, 40);
  return b;
}
const json = (v: unknown) => Buffer.from(JSON.stringify(v));
test('concrete six-row multipart payloads parse back to exact source fields and original file bytes', async () => {
  for (const [id, model, platform] of [
    ['33', 'whisper-large-v3-turbo', 'groq'],
    ['34', 'whisper-large-v3', 'groq'],
    ['38', 'cohere-transcribe-arabic-07-2026', 'cohere'],
    ['44', 'cohere-transcribe-03-2026', 'cohere'],
    ['40', 'whisper-large-v3', 'ovh'],
    ['41', 'whisper-large-v3-turbo', 'ovh'],
  ] as const) {
    const source = wave(),
      c = captureMultipartTranscriptionRequest(evidence, profile(id), input, source),
      wire = encodeMultipartTranscriptionRequest(c),
      form = await new Response(wire.bytes, {
        headers: { 'content-type': wire.contentType },
      }).formData();
    assert.equal(form.get('model'), model);
    assert.equal(form.get('language'), 'en');
    assert.equal(c.sourcePlatform, platform);
    assert.deepEqual(
      Array.from(form.keys()),
      platform === 'groq'
        ? ['file', 'model', 'language', 'response_format']
        : ['model', 'language', 'file'],
    );
    assert.equal(form.get('response_format'), platform === 'groq' ? 'json' : null);
    const file = form.get('file');
    assert.ok(file instanceof Blob);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), source);
    assert.equal(wire.bytes.length, c.wireBytes);
    assert.equal(c.target.authScheme, platform === 'ovh' ? 'none-in-source-protocol' : 'bearer');
    assert.equal(c.inputQuality, 'not-measured');
  }
});
test('Groq options preserve original prompt and native FormData newline normalization', async () => {
  const prompt = 'A\nB\rC\r\nD',
    c = captureMultipartTranscriptionRequest(
      evidence,
      profile(),
      { ...input, prompt, temperature: 0 },
      wave(),
    ),
    wire = encodeMultipartTranscriptionRequest(c),
    parsed = await new Response(wire.bytes, {
      headers: { 'content-type': wire.contentType },
    }).formData();
  assert.equal(c.body.prompt, prompt);
  assert.equal(parsed.get('prompt'), 'A\r\nB\r\nC\r\nD');
  assert.equal(parsed.get('temperature'), '0');
  const reference = new FormData();
  reference.append('prompt', prompt);
  const response = new Response(reference),
    type = response.headers.get('content-type') ?? '';
  const expected = await new Response(await response.arrayBuffer(), {
    headers: { 'content-type': type },
  }).formData();
  assert.equal(parsed.get('prompt'), expected.get('prompt'));
});
test('native response identity remains request-bound when omitted and usage is not duration billing', () => {
  const c = captureMultipartTranscriptionRequest(evidence, profile(), input, wave()),
    r = decodeMultipartTranscriptionResponse(
      c,
      json({ text: 'synthetic transcript', language: 'English', duration: 0.5 }),
    );
  assert.equal(r.text, 'synthetic transcript');
  assert.equal(r.modelIdentity, 'request-bound-not-returned');
  assert.equal(r.usage, 'unknown');
  assert.equal(r.duration.value, 0.5);
  assert.equal(r.duration.unit, 'not-established');
  assert.equal(r.languageCompliance, 'not-measured');
  assert.equal(
    decodeMultipartTranscriptionResponse(c, json({ text: '', model: 'whisper-large-v3-turbo' }))
      .modelIdentity,
    'returned-match',
  );
});
test('ASCII boundary/filename/language facets cannot widen through Unicode case folding', () => {
  const p = profile();
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...p, boundary: p.boundary.replace('synthetic', 'ſynthetic') },
        input,
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        p,
        { ...input, filename: 'ſynthetic.wav' },
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...p, language: 'ſe' },
        { ...input, language: 'ſe' },
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
});
test('multipart overhead is counted separately from file cap, with exact serialized byte thresholds', () => {
  const baseline = captureMultipartTranscriptionRequest(evidence, profile(), input, wave());
  assert.ok(baseline.wireBytes > baseline.fileBytes);
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: baseline.fileBytes } },
        input,
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxWireBytes: baseline.wireBytes - 1 } },
        input,
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.equal(
    captureMultipartTranscriptionRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxWireBytes: baseline.wireBytes } },
      input,
      wave(),
    ).wireBytes,
    baseline.wireBytes,
  );
  for (const [key, value] of [
    ['maxInputBytes', 48],
    ['maxMetadataBytes', 2],
    ['maxFileBytes', 47],
    ['maxFilenameBytes', 2],
    ['maxLanguageBytes', 1],
    ['maxWaveChunks', 1],
  ] as const)
    assert.throws(
      () =>
        captureMultipartTranscriptionRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: value } },
          input,
          wave(),
        ),
      InvalidMultipartTranscriptionProtocol,
    );
});
test('caller URL/headers/alias/language/format/options are never silently routed or dropped', () => {
  for (const change of [
    { model: 'auto' },
    { model: 'whisper-1' },
    { model: 'other' },
    { language: 'ar' },
    { responseFormat: 'verbose_json' },
    { responseFormat: 'vtt' },
    { mimeType: 'audio/mpeg' },
    { url: 'https://caller.invalid' },
    { headers: { Authorization: 'synthetic-forbidden' } },
    { filename: '../file.wav' },
    { filename: 'x"\r\nHeader: injected' },
    { filename: '..' },
  ])
    assert.throws(
      () =>
        captureMultipartTranscriptionRequest(evidence, profile(), { ...input, ...change }, wave()),
      InvalidMultipartTranscriptionProtocol,
    );
  for (const id of ['38', '44', '40', '41'] as const)
    for (const change of [{ prompt: 'do not discard' }, { temperature: 0 }])
      assert.throws(
        () =>
          captureMultipartTranscriptionRequest(
            evidence,
            profile(id),
            { ...input, ...change },
            wave(),
          ),
        InvalidMultipartTranscriptionProtocol,
      );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        profile(),
        { ...input, temperature: 2 },
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...profile(), groqOptions: { allowPrompt: false, minTemperature: 0, maxTemperature: 1 } },
        { ...input, prompt: 'not granted' },
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        { ...profile(), sourceId: '35' },
        input,
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
});
test('boundary/header injection and collisions in actual binary or text reject without regeneration', () => {
  for (const boundary of [
    'short',
    'bad boundary-value',
    'synthetic;boundary-1078',
    'synthetic-boundary\r\nX:yes',
  ])
    assert.throws(
      () =>
        captureMultipartTranscriptionRequest(evidence, { ...profile(), boundary }, input, wave()),
      InvalidMultipartTranscriptionProtocol,
    );
  assert.throws(
    () =>
      captureMultipartTranscriptionRequest(
        evidence,
        profile(),
        { ...input, prompt: profile().boundary },
        wave(),
      ),
    InvalidMultipartTranscriptionProtocol,
  );
  const payload = Buffer.from(profile().boundary),
    size = payload.length + (payload.length % 2),
    file = Buffer.alloc(44 + size);
  wave().copy(file, 0, 0, 44);
  file.writeUInt32LE(file.length - 8, 4);
  file.writeUInt32LE(size, 40);
  payload.copy(file, 44);
  assert.throws(
    () => captureMultipartTranscriptionRequest(evidence, profile(), input, file),
    InvalidMultipartTranscriptionProtocol,
  );
});
test('WAV facet checks exact byte ranges/high-bit magic/format/alignment/profile with no resampling', () => {
  const base = wave(),
    backing = Buffer.concat([Buffer.from('outside'), base, Buffer.from('outside')]),
    view = backing.subarray(7, 55);
  assert.equal(
    captureMultipartTranscriptionRequest(evidence, profile(), input, view).fileSha256,
    createHash('sha256').update(base).digest('hex'),
  );
  for (const mutate of [
    (b: Buffer) => {
      b[0] = (b[0] ?? 0) | 128;
    },
    (b: Buffer) => b.writeUInt32LE(0xffffffff, 4),
    (b: Buffer) => b.writeUInt16LE(3, 20),
    (b: Buffer) => b.writeUInt16LE(2, 22),
    (b: Buffer) => b.writeUInt32LE(8000, 24),
    (b: Buffer) => b.writeUInt32LE(1, 28),
    (b: Buffer) => b.writeUInt16LE(1, 32),
    (b: Buffer) => b.writeUInt32LE(100, 40),
  ]) {
    const file = wave();
    mutate(file);
    assert.throws(
      () => captureMultipartTranscriptionRequest(evidence, profile(), input, file),
      InvalidMultipartTranscriptionProtocol,
    );
  }
  assert.throws(
    () => captureMultipartTranscriptionRequest(evidence, profile(), input, wave().subarray(0, 47)),
    InvalidMultipartTranscriptionProtocol,
  );
});
test('private wire copy and snapshots preserve bytes; copied captures do not become transport authority', () => {
  const p = profile(),
    options = { ...input },
    file = wave(),
    c = captureMultipartTranscriptionRequest(evidence, p, options, file),
    first = encodeMultipartTranscriptionRequest(c);
  file.fill(1);
  options.filename = 'changed.wav';
  p.bounds.maxWireBytes = 1;
  first.bytes.fill(0);
  const next = encodeMultipartTranscriptionRequest(c);
  assert.equal(createHash('sha256').update(next.bytes).digest('hex'), c.wireDigest);
  assert.equal(c.body.filename, input.filename);
  assert.equal(Object.isFrozen(c.body), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c))]) {
    assert.throws(
      () => encodeMultipartTranscriptionRequest(fake),
      InvalidMultipartTranscriptionProtocol,
    );
    assert.throws(
      () => decodeMultipartTranscriptionResponse(fake, json({ text: 'x' })),
      InvalidMultipartTranscriptionProtocol,
    );
  }
});
test('response unknown/null/empty observations and unsupported richer/partial/error/model cases stay explicit', () => {
  const c = captureMultipartTranscriptionRequest(evidence, profile(), input, wave());
  const empty = decodeMultipartTranscriptionResponse(
    c,
    json({
      text: '',
      language: null,
      duration: null,
      segments: [],
      usage: { cost: 0 },
      x_groq: { id: 'synthetic' },
    }),
  );
  assert.equal(empty.language.state, 'null');
  assert.equal(empty.duration.state, 'null');
  assert.equal(empty.segments, 'empty');
  assert.equal(empty.usage, 'unknown');
  assert.equal(empty.nativeUsage, 'present-uninterpreted');
  assert.equal(empty.completion, 'not-established');
  assert.equal(empty.uninterpretedNativeFields, 1);
  for (const body of [
    { text: 'x', model: 'other' },
    { text: 'x', model: null },
    { text: 3 },
    { text: 'x', language: 3 },
    { text: 'x', duration: -1 },
    { text: 'x', duration: '1' },
    { text: 'x', segments: [{ text: 'richer unsupported' }] },
    { text: 'x', status: 'processing' },
    { text: 'x', partial: true },
    { text: 'x', truncated: true },
    { text: 'x', error: { message: 'synthetic-private-error' } },
  ])
    assert.throws(
      () => decodeMultipartTranscriptionResponse(c, json(body)),
      (e: unknown) =>
        e instanceof InvalidMultipartTranscriptionProtocol &&
        !e.message.includes('synthetic-private-error'),
    );
});
test('raw JSON duplicate/UTF8/depth/node and transcript/metadata/projection bytes deny', () => {
  const c = captureMultipartTranscriptionRequest(evidence, profile(), input, wave());
  for (const bytes of [
    Buffer.from('{"text":"bad","te\\u0078t":"good"}'),
    Buffer.from([0xc3, 0x28]),
    Buffer.from('{"text":"x","duration":1e999}'),
  ])
    assert.throws(
      () => decodeMultipartTranscriptionResponse(c, bytes),
      InvalidMultipartTranscriptionProtocol,
    );
  for (const [key, value, body] of [
    ['maxResponseBytes', 2, { text: 'x' }],
    ['maxJsonNodes', 1, { text: 'x' }],
    ['maxJsonDepth', 1, { text: 'x', extra: { deep: { x: 1 } } }],
    ['maxTranscriptBytes', 2, { text: '界' }],
    ['maxTranscriptCharacters', 1, { text: 'xx' }],
    ['maxResponseLanguageBytes', 2, { text: 'x', language: 'English' }],
    ['maxProjectionBytes', 2, { text: 'x' }],
  ] as const) {
    const limited = captureMultipartTranscriptionRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
      wave(),
    );
    assert.throws(
      () => decodeMultipartTranscriptionResponse(limited, json(body)),
      InvalidMultipartTranscriptionProtocol,
    );
  }
});
test('BOM-compatible JSON decoder dependency and source evidence are pinned verbatim; six NULL key rows not assigned', () => {
  assert.equal(
    createHash('sha256')
      .update(
        readFileSync(new URL('../src/providers/source-decision-choice-noul.ts', import.meta.url)),
      )
      .digest('hex'),
    '2e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13',
  );
  assert.equal(
    createHash('sha256')
      .update(readFileSync(new URL('../src/providers/source-media-evidence.ts', import.meta.url)))
      .digest('hex'),
    '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
  );
  for (const id of ['33', '34', '38', '40', '41', '44']) {
    const row = evidence.rows.find((r) => r.sourceId === id);
    assert.equal(row?.keyRef, null);
    assert.equal(row?.publicMetadata.maxBytes, 26214400);
    assert.equal(row?.destinationRouteReady, false);
  }
  const c = captureMultipartTranscriptionRequest(evidence, profile(), input, wave());
  assert.equal(
    decodeMultipartTranscriptionResponse(
      c,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), json({ text: 'x' })]),
    ).text,
    'x',
  );
});
test('codec serialization/parseback never calls global fetch or resolves credentials', async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected fetch');
  }) as typeof fetch;
  try {
    const c = captureMultipartTranscriptionRequest(evidence, profile('40'), input, wave()),
      wire = encodeMultipartTranscriptionRequest(c);
    await new Response(wire.bytes, { headers: { 'content-type': wire.contentType } }).formData();
    decodeMultipartTranscriptionResponse(c, json({ text: 'x' }));
    assert.equal(c.target.authScheme, 'none-in-source-protocol');
    assert.equal(c.keyBinding, 'unassigned-null-source-key');
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});
