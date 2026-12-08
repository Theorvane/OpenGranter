import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  captureKokoroSpeechRequest,
  decodeKokoroSpeechMetadata,
  decodeKokoroWave,
  InvalidKokoroMediaProtocol,
} from '../src/providers/source-kokoro-media-protocol.ts';
import { captureSourceMediaEvidence } from '../src/providers/source-media-evidence.ts';

const evidence = captureSourceMediaEvidence(
  readFileSync(new URL('./fixtures/freellmapi-media/rows.sanitized.json.txt', import.meta.url)),
);
const bounds = {
  maxInputBytes: 4096,
  maxTextBytes: 1000,
  maxTextCharacters: 500,
  maxWireBytes: 4096,
  maxMetadataBytes: 4096,
  maxMetadataNodes: 100,
  maxMetadataDepth: 10,
  maxUrlBytes: 512,
  maxAudioBytes: 1048576,
  maxWaveChunks: 10,
  maxProjectionBytes: 4096,
};
const profile = () => ({
  version: 'source-freeai-kokoro-v1',
  sourceId: '19',
  clientModelAlias: 'chosen-kokoro',
  nativeVoice: 'af_heart',
  bounds: { ...bounds },
});
const input = {
  model: 'chosen-kokoro',
  input: 'Synthetic test speech',
  voice: 'af_heart',
  format: 'wav',
};
const url = 'https://api.free.ai/static/outputs/00000000-0000-4000-8000-000000000001.wav';
const json = (v: unknown) => Buffer.from(JSON.stringify(v));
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
test('exact source native and standard alias voice request retain caller intent', () => {
  for (const voice of ['af_heart', 'alloy', 'SHIMMER']) {
    const c = captureKokoroSpeechRequest(evidence, profile(), { ...input, voice });
    assert.deepEqual(JSON.parse(c.wire), { model: 'kokoro', text: input.input, voice: 'af_heart' });
    assert.equal(c.body.voice, voice);
    assert.equal(c.target.origin, 'https://api.free.ai');
    assert.equal(c.target.path, '/v1/tts/');
    assert.deepEqual(c.target.headerNames, ['Content-Type', 'Authorization']);
  }
});
test('queued metadata never supplies artifact or success; output URL remains unfetched', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    q = decodeKokoroSpeechMetadata(
      c,
      json({ queued: true, audio_url: url, poll_url: 'https://untrusted.invalid' }),
    );
  assert.equal(q.state, 'queued');
  assert.equal('artifact' in q, false);
  assert.equal(q.usage, 'unknown');
  const r = decodeKokoroSpeechMetadata(c, json({ audio_url: url }));
  assert.equal(r.state, 'unfetched-artifact');
  if (r.state !== 'unfetched-artifact') assert.fail();
  assert.equal(r.artifact.url, url);
});
test('separate supplied WAV fixture produces structural observation not quality or billing', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    r = decodeKokoroSpeechMetadata(c, json({ audio_url: url }));
  if (r.state !== 'unfetched-artifact') assert.fail();
  const data = wave(),
    result = decodeKokoroWave(c, r.artifact, data);
  assert.equal(result.container, 'wav');
  assert.equal(result.audioBytes, 48);
  assert.equal(result.pcmBytes, 4);
  assert.equal(result.sampleRate, 16000);
  assert.equal(result.usage, 'unknown');
  assert.equal(result.quality, 'not-measured');
});
test('unsupported odd PCM format payload cannot masquerade as supported finalized WAV', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    r = decodeKokoroSpeechMetadata(c, json({ audio_url: url }));
  if (r.state !== 'unfetched-artifact') assert.fail();
  const original = wave(),
    odd = Buffer.alloc(50);
  original.copy(odd, 0, 0, 36);
  odd.writeUInt32LE(42, 4);
  odd.writeUInt32LE(17, 16);
  original.copy(odd, 38, 36);
  assert.throws(() => decodeKokoroWave(c, r.artifact, odd), InvalidKokoroMediaProtocol);
});
function artifact(c: ReturnType<typeof captureKokoroSpeechRequest>) {
  const r = decodeKokoroSpeechMetadata(c, json({ audio_url: url }));
  if (r.state !== 'unfetched-artifact') assert.fail();
  return r.artifact;
}
test('caller intent, exact alias/native voice/format, unknown fields and scalar bounds deny', () => {
  for (const change of [
    { model: 'auto' },
    { model: 'other' },
    { voice: 'unproven-native' },
    { voice: '' },
    { format: 'mp3' },
    { input: ' ' },
    { input: '\ud800' },
    { url: 'https://caller.invalid' },
    { speed: 2 },
  ])
    assert.throws(
      () => captureKokoroSpeechRequest(evidence, profile(), { ...input, ...change }),
      InvalidKokoroMediaProtocol,
    );
  for (const change of [
    { sourceId: '12' },
    { nativeVoice: 'guessed' },
    { clientModelAlias: 'auto' },
  ])
    assert.throws(
      () => captureKokoroSpeechRequest(evidence, { ...profile(), ...change }, input),
      InvalidKokoroMediaProtocol,
    );
  for (const [key, value] of [
    ['maxInputBytes', 10],
    ['maxTextBytes', 2],
    ['maxTextCharacters', 2],
    ['maxWireBytes', 10],
  ] as const)
    assert.throws(
      () =>
        captureKokoroSpeechRequest(
          evidence,
          { ...profile(), bounds: { ...bounds, [key]: value } },
          input,
        ),
      InvalidKokoroMediaProtocol,
    );
  assert.throws(
    () =>
      captureKokoroSpeechRequest(
        evidence,
        { ...profile(), bounds: { ...bounds, maxTextBytes: 5, maxTextCharacters: 2 } },
        { ...input, input: '界界' },
      ),
    InvalidKokoroMediaProtocol,
  );
});
test('artifact URL cannot normalize malformed authority, foreign paths or credential/query locations', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input);
  for (const u of [
    url.replace('https://', 'https:'),
    url.replace('https://', 'https:/'),
    url.replace('https://', 'https:///'),
    url.replace('api.free.ai', '@api.free.ai'),
    url.replace('api.free.ai', 'user:synthetic@api.free.ai'),
    url.replace('api.free.ai', 'api.free.ai.evil.invalid'),
    url.replace('api.free.ai', 'api.free.ai:444'),
    `${url}?token=synthetic`,
    `${url}#fragment`,
    url.replace('/static/', '/other/../static/'),
    url.replace('/static/', '\\static/'),
    ` ${url}`,
    `${url}\n`,
    url.replace('.wav', '.mp3'),
    url.replace('00000000-0000-4000-8000-000000000001', 'short'),
    url.replace('api.free.ai', '%61pi.free.ai'),
  ])
    assert.throws(
      () => decodeKokoroSpeechMetadata(c, json({ audio_url: u })),
      InvalidKokoroMediaProtocol,
    );
  assert.equal(
    decodeKokoroSpeechMetadata(
      c,
      json({ audio_url: url.replace('api.free.ai', 'api.free.ai:443') }),
    ).state,
    'unfetched-artifact',
  );
});
test('metadata malformed/oversized/deep/node-heavy/native errors are opaque', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    marker = 'synthetic-private-provider-message';
  for (const body of [
    json({ error: marker }),
    json({ errors: [marker] }),
    json({ queued: 'true', audio_url: url }),
    json({ queued: null, audio_url: url }),
    json({ audio_url: null }),
    json([]),
    Buffer.from('{'),
    Buffer.from([0xc3, 0x28]),
  ])
    assert.throws(
      () => decodeKokoroSpeechMetadata(c, body),
      (e: unknown) => e instanceof InvalidKokoroMediaProtocol && !e.message.includes(marker),
    );
  for (const [key, value, body] of [
    ['maxMetadataBytes', 2, { audio_url: url }],
    ['maxMetadataNodes', 1, { audio_url: url }],
    ['maxMetadataDepth', 1, { audio_url: url, extra: { deep: { x: 1 } } }],
    ['maxUrlBytes', 2, { audio_url: url }],
    ['maxProjectionBytes', 2, { queued: true }],
  ] as const) {
    const limited = captureKokoroSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
    );
    assert.throws(
      () => decodeKokoroSpeechMetadata(limited, json(body)),
      InvalidKokoroMediaProtocol,
    );
  }
});
test('frozen data captures reject forging and exact cross-request artifact substitution', () => {
  const p = profile(),
    i = { ...input },
    c = captureKokoroSpeechRequest(evidence, p, i),
    a = artifact(c);
  p.bounds.maxAudioBytes = 1;
  i.input = 'changed';
  assert.equal(c.body.input, input.input);
  assert.equal(Object.isFrozen(a), true);
  for (const fake of [{ ...c }, JSON.parse(JSON.stringify(c))])
    assert.throws(
      () => decodeKokoroSpeechMetadata(fake, json({ audio_url: url })),
      InvalidKokoroMediaProtocol,
    );
  for (const fake of [{ ...a }, JSON.parse(JSON.stringify(a)), { state: 'queued' }])
    assert.throws(() => decodeKokoroWave(c, fake, wave()), InvalidKokoroMediaProtocol);
  const other = captureKokoroSpeechRequest(evidence, profile(), { ...input, input: 'different' });
  assert.throws(() => decodeKokoroWave(other, a, wave()), InvalidKokoroMediaProtocol);
  assert.equal(decodeKokoroWave(c, a, wave()).requestDigest, c.requestDigest);
});
test('RIFF high-bit masking, truncation, length, PCM alignment/rate/format and missing chunks reject', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    a = artifact(c),
    mutations: Array<(b: Buffer) => void> = [
      (b) => {
        b[0] = (b[0] ?? 0) | 128;
      },
      (b) => {
        b[8] = (b[8] ?? 0) | 128;
      },
      (b) => b.writeUInt32LE(0xffffffff, 4),
      (b) => b.writeUInt32LE(100, 40),
      (b) => b.writeUInt16LE(3, 20),
      (b) => b.writeUInt16LE(3, 22),
      (b) => b.writeUInt16LE(8, 34),
      (b) => b.writeUInt16LE(3, 32),
      (b) => b.writeUInt32LE(0, 24),
      (b) => b.writeUInt32LE(1, 28),
      (b) => b.write('JUNK', 36, 'latin1'),
    ];
  for (const mutate of mutations) {
    const b = wave();
    mutate(b);
    assert.throws(() => decodeKokoroWave(c, a, b), InvalidKokoroMediaProtocol);
  }
  assert.throws(() => decodeKokoroWave(c, a, wave().subarray(0, 47)), InvalidKokoroMediaProtocol);
});
test('duplicate chunks, chunk budget, exact audio cap and valid extended PCM16 facet', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    a = artifact(c),
    b = wave(),
    duplicate = Buffer.concat([b, b.subarray(12, 36)]);
  duplicate.writeUInt32LE(duplicate.length - 8, 4);
  assert.throws(() => decodeKokoroWave(c, a, duplicate), InvalidKokoroMediaProtocol);
  for (const [key, value] of [
    ['maxWaveChunks', 1],
    ['maxAudioBytes', 47],
  ] as const) {
    const limited = captureKokoroSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, [key]: value } },
      input,
    );
    const la = artifact(limited);
    assert.throws(() => decodeKokoroWave(limited, la, b), InvalidKokoroMediaProtocol);
  }
  const extended = Buffer.alloc(50);
  b.copy(extended, 0, 0, 36);
  extended.writeUInt32LE(42, 4);
  extended.writeUInt32LE(18, 16);
  b.copy(extended, 38, 36);
  assert.equal(decodeKokoroWave(c, a, extended).audioBytes, 50);
  extended.writeUInt16LE(2, 36);
  assert.throws(() => decodeKokoroWave(c, a, extended), InvalidKokoroMediaProtocol);
});
test('queued and reported zero usage never become completed/billed; no fetch follows URLs', () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw Error('unexpected network');
  }) as typeof fetch;
  try {
    const c = captureKokoroSpeechRequest(evidence, profile(), input),
      q = decodeKokoroSpeechMetadata(c, json({ queued: true, usage: { cost: 0 } }));
    assert.equal(q.usage, 'unknown');
    assert.throws(() => decodeKokoroWave(c, q, wave()), InvalidKokoroMediaProtocol);
    const r = decodeKokoroWave(c, artifact(c), wave());
    assert.equal(r.usage, 'unknown');
    assert.equal('cost' in r, false);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});
test('wave observation projection has an enforced byte cap after valid metadata admission', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input),
    m = decodeKokoroSpeechMetadata(c, json({ audio_url: url }));
  if (m.state !== 'unfetched-artifact') assert.fail();
  const observed = decodeKokoroWave(c, m.artifact, wave()),
    limit = Buffer.byteLength(JSON.stringify(observed)) - 1;
  assert.ok(limit >= Buffer.byteLength(JSON.stringify(m)));
  const limited = captureKokoroSpeechRequest(
      evidence,
      { ...profile(), bounds: { ...bounds, maxProjectionBytes: limit } },
      input,
    ),
    a = artifact(limited);
  assert.throws(() => decodeKokoroWave(limited, a, wave()), InvalidKokoroMediaProtocol);
});
test('Unicode case folding cannot widen the exact source artifact path allowlist', () => {
  const c = captureKokoroSpeechRequest(evidence, profile(), input);
  assert.throws(
    () => decodeKokoroSpeechMetadata(c, json({ audio_url: url.replace('/static/', '/ſtatic/') })),
    InvalidKokoroMediaProtocol,
  );
});

test('source ASCII scheme-host/path/extension/hex case behavior is intentional, not literal lowercase', () => {
  const capture = captureKokoroSpeechRequest(evidence, profile(), input);
  const upper = 'ABCDEF00-ABCD-4000-8000-ABCDEF000001';
  const cases = [
    ['HTTPS://API.FREE.AI/static/outputs/00000000-0000-4000-8000-000000000001.wav', url],
    [
      url.replace('/static/outputs/', '/STATIC/OUTPUTS/'),
      url.replace('/static/outputs/', '/STATIC/OUTPUTS/'),
    ],
    [url.replace('.wav', '.WAV'), url.replace('.wav', '.WAV')],
    [
      `HTTPS://API.FREE.AI:443/STATIC/OUTPUTS/${upper}.WAV`,
      `https://api.free.ai/STATIC/OUTPUTS/${upper}.WAV`,
    ],
  ] as const;
  for (const [nativeUrl, expected] of cases) {
    const result = decodeKokoroSpeechMetadata(capture, json({ audio_url: nativeUrl }));
    assert.equal(result.state, 'unfetched-artifact');
    if (result.state !== 'unfetched-artifact') assert.fail();
    assert.equal(result.artifact.url, expected);
    assert.equal(result.artifact.state, 'unfetched-untrusted-data');
  }
});
