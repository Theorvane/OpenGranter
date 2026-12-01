import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';
import {
  captureSpeechifyAudioRequest,
  decodeSpeechifyAudioResponse,
} from '../src/providers/speechify-audio-protocol.ts';

const rows = readFileSync(
  new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url),
);
const formats = ['mp3', 'wav', 'ogg', 'aac'] as const;
const profile = {
  version: 'source-speechify-audio-v1',
  sourceId: '12',
  clientModelAlias: 'speechify-proposal-v1',
  allowedVoiceInputs: ['alloy', 'alec'],
  allowedFormats: [...formats],
  bounds: {
    maxInputBytes: 8192,
    maxTextBytes: 4096,
    maxTextCharacters: 2048,
    maxWireBytes: 8192,
    maxResponseBytes: 65536,
    maxAudioBytes: 32768,
    maxProjectionBytes: 65536,
  },
};
const input = {
  model: profile.clientModelAlias,
  input: 'Synthetic speech input',
  voice: 'alloy',
  format: 'mp3',
};
const fixture = (format: string) =>
  readFileSync(new URL(`./fixtures/speechify-audio/silence.${format}`, import.meta.url));

test('pinned unmerged evidence helper is reused byte-for-byte with explicit dependency provenance', () => {
  const helper = readFileSync(
    new URL('../src/providers/source-media-evidence.ts', import.meta.url),
  );
  assert.equal(
    createHash('sha256').update(helper).digest('hex'),
    '4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823',
  );
  const evidence = captureSourceMediaEvidence(rows);
  assert.equal(evidence.rows.length, 57);
});

test('three exact source models and four format envelopes run on independent synthetic silence with request-bound identity', () => {
  const evidence = captureSourceMediaEvidence(rows);
  for (const [sourceId, modelId] of [
    ['12', 'simba-3.2'],
    ['13', 'simba-3.0'],
    ['49', 'simba-3.5'],
  ])
    for (const format of formats) {
      const capture = captureSpeechifyAudioRequest(
        evidence,
        { ...profile, sourceId },
        { ...input, format },
      );
      assert.deepEqual(JSON.parse(capture.wire), {
        model: modelId,
        input: input.input,
        voice_id: 'alec',
        audio_format: format,
      });
      assert.equal(capture.target.origin, 'https://api.speechify.ai');
      assert.equal(capture.target.path, '/v1/audio/speech');
      assert.equal(capture.target.apiVersion, '2026-09-08');
      const audio = fixture(format),
        result = decodeSpeechifyAudioResponse(
          capture,
          Buffer.from(
            JSON.stringify({ audio_data: audio.toString('base64'), audio_format: format }),
          ),
        );
      assert.equal(result.modelId, modelId);
      assert.equal(result.clientModelAlias, profile.clientModelAlias);
      assert.equal(result.voiceId, 'alec');
      assert.equal(result.audioBytes, audio.length);
      assert.equal(result.audioBase64, audio.toString('base64'));
      assert.equal(result.usage, 'unknown');
      assert.equal(result.modelScopeEvidence, 'request-bound-native-audio');
      assert.equal(
        result.contentType,
        { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac' }[format],
      );
    }
});

const evidence = captureSourceMediaEvidence(rows);
function capture(format: (typeof formats)[number] = 'mp3', overrides = {}) {
  return captureSpeechifyAudioRequest(evidence, { ...profile, ...overrides }, { ...input, format });
}
function envelope(format: string, audio: Buffer) {
  return Buffer.from(
    JSON.stringify({ audio_data: audio.toString('base64'), audio_format: format }),
  );
}
const invalid = (operation: () => unknown) =>
  assert.throws(operation, {
    name: 'InvalidSpeechifyAudioProtocol',
    message: 'Invalid Speechify audio protocol',
  });

test('no defaults, richer fields, unbound aliases, voices, or formats can enter source framing', () => {
  for (const field of ['model', 'input', 'voice', 'format']) {
    const request: Record<string, unknown> = { ...input };
    delete request[field];
    invalid(() => captureSpeechifyAudioRequest(evidence, profile, request));
  }
  for (const request of [
    { ...input, model: 'simba-3.2' },
    { ...input, voice: 'unknown' },
    { ...input, format: 'flac' },
    { ...input, speed: 2 },
    { ...input, input: '\ud800' },
    { ...input, input: '   ' },
  ])
    invalid(() => captureSpeechifyAudioRequest(evidence, profile, request));
});

test('all container types reject truncation, trailing bytes, mismatched formats and malformed native envelopes', () => {
  for (const format of formats) {
    const bound = capture(format),
      audio = fixture(format);
    invalid(() =>
      decodeSpeechifyAudioResponse(bound, envelope(format, audio.subarray(0, audio.length - 1))),
    );
    invalid(() =>
      decodeSpeechifyAudioResponse(
        bound,
        envelope(format, Buffer.concat([audio, Buffer.from([1])])),
      ),
    );
    invalid(() => decodeSpeechifyAudioResponse(bound, envelope(format, Buffer.from('not audio'))));
    invalid(() =>
      decodeSpeechifyAudioResponse(bound, envelope(format === 'mp3' ? 'wav' : 'mp3', audio)),
    );
    for (const data of [
      { audio_data: `${audio.toString('base64')}\n`, audio_format: format },
      { audio_data: audio.toString('base64'), audio_format: format, model: 'another-model' },
      { error: 'private upstream body' },
    ])
      invalid(() => decodeSpeechifyAudioResponse(bound, Buffer.from(JSON.stringify(data))));
  }
});

test('Ogg CRC corruption fails while independent Vorbis and Opus containers are accepted', () => {
  const bound = capture('ogg'),
    corrupted = Buffer.from(fixture('ogg'));
  corrupted.writeUInt8(corrupted.readUInt8(corrupted.length - 1) ^ 1, corrupted.length - 1);
  invalid(() => decodeSpeechifyAudioResponse(bound, envelope('ogg', corrupted)));
  const vorbis = readFileSync(
    new URL('./fixtures/speechify-audio/silence-vorbis.ogg', import.meta.url),
  );
  assert.equal(
    decodeSpeechifyAudioResponse(bound, envelope('ogg', vorbis)).audioBytes,
    vorbis.length,
  );
});

test('decoded audio and serialized response bounds reject before returning success', () => {
  const audio = fixture('mp3'),
    response = envelope('mp3', audio);
  invalid(() =>
    decodeSpeechifyAudioResponse(
      capture('mp3', { bounds: { ...profile.bounds, maxAudioBytes: audio.length - 1 } }),
      response,
    ),
  );
  invalid(() =>
    decodeSpeechifyAudioResponse(
      capture('mp3', { bounds: { ...profile.bounds, maxResponseBytes: response.length - 1 } }),
      response,
    ),
  );
  invalid(() =>
    decodeSpeechifyAudioResponse(
      capture('mp3', { bounds: { ...profile.bounds, maxProjectionBytes: 1 } }),
      response,
    ),
  );
});

test('binary magic bytes cannot be disguised with high-bit ASCII aliases', () => {
  for (const format of ['wav', 'ogg'] as const) {
    const audio = Buffer.from(fixture(format));
    audio.writeUInt8(audio.readUInt8(0) | 128, 0);
    invalid(() => decodeSpeechifyAudioResponse(capture(format), envelope(format, audio)));
  }
});

test('full input and wire bytes, UTF-16 text units and UTF-8 text bytes have independent bounds', () => {
  const text = { ...input, input: '😀' };
  const valid = captureSpeechifyAudioRequest(evidence, profile, text);
  for (const [field, limit] of [
    ['maxInputBytes', 1],
    ['maxWireBytes', Buffer.byteLength(valid.wire) - 1],
    ['maxTextCharacters', 1],
    ['maxTextBytes', 3],
  ] as const)
    invalid(() =>
      captureSpeechifyAudioRequest(
        evidence,
        { ...profile, bounds: { ...profile.bounds, [field]: limit } },
        text,
      ),
    );
  assert.equal(
    captureSpeechifyAudioRequest(
      evidence,
      { ...profile, bounds: { ...profile.bounds, maxTextCharacters: 2, maxTextBytes: 4 } },
      text,
    ).body.input,
    '😀',
  );
});

test('captured data is immutable, caller mutation cannot change binding and deserialized contexts are rejected', () => {
  const proposal = structuredClone(profile),
    request = { ...input };
  const bound = captureSpeechifyAudioRequest(evidence, proposal, request);
  proposal.allowedVoiceInputs.push('new');
  request.input = 'Changed';
  assert.equal(bound.body.input, input.input);
  assert.ok(Object.isFrozen(bound.body));
  assert.ok(Object.isFrozen(bound.target.headerNames));
  const response = envelope('mp3', fixture('mp3'));
  invalid(() => decodeSpeechifyAudioResponse(JSON.parse(JSON.stringify(bound)), response));
  invalid(() => decodeSpeechifyAudioResponse({ ...bound }, response));
  assert.ok(Object.isFrozen(decodeSpeechifyAudioResponse(bound, response)));
});

test('noncanonical base64 and invalid UTF-8 never leak provider data', () => {
  const bound = capture();
  for (const audio_data of ['AAAA====', 'AA=A', 'AB==', 'AA-_', ' A==', ''])
    invalid(() =>
      decodeSpeechifyAudioResponse(
        bound,
        Buffer.from(JSON.stringify({ audio_data, audio_format: 'mp3' })),
      ),
    );
  invalid(() => decodeSpeechifyAudioResponse(bound, Buffer.from([255])));
  invalid(() =>
    decodeSpeechifyAudioResponse(bound, Buffer.from('{"error":"secret-like synthetic marker"}')),
  );
});

test('synthetic encoder fixture receipt pins every precomputed byte without a runtime encoder', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('./fixtures/speechify-audio/manifest.json.txt', import.meta.url), 'utf8'),
  );
  assert.equal(manifest.runtimeDependency, false);
  assert.equal(manifest.inferenceCalls, 0);
  assert.equal(manifest.files.length, 5);
  for (const entry of manifest.files) {
    const bytes = readFileSync(
      new URL(`./fixtures/speechify-audio/${entry.name}`, import.meta.url),
    );
    assert.equal(bytes.length, entry.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
  }
});
