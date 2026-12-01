import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gemini35OfflineCandidate,
  previewGemini35Text,
} from '../src/providers/gemini35-offline-candidate.ts';
import { normalizeGoogleChatUsage } from '../src/providers/google-chat-usage.ts';

// Synthetic cases derived from official documentation retrieved 2026-12-01; never live fixtures.
const request = {
  model: 'gemini-3.5-flash-lite',
  messages: [{ role: 'user', content: 'Hello' }],
  max_output_tokens: 128,
};
test('reject coerced role objects at the untrusted boundary', () => {
  assert.throws(() =>
    previewGemini35Text({
      ...request,
      messages: [{ role: { toString: () => 'user' }, content: 'Hello' }],
    }),
  );
});
test('candidate is distinct, immutable and inactive without registration authority', () => {
  assert.equal(gemini35OfflineCandidate.active, false);
  assert.equal(gemini35OfflineCandidate.importedSourceModel, false);
  assert.equal(Object.isFrozen(gemini35OfflineCandidate), true);
});
test('preview converts plain system/history to fixed native API with minimal thinking', () => {
  const result = previewGemini35Text({
    ...request,
    messages: [
      { role: 'system', content: 'Be brief' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
      { role: 'user', content: 'Bye' },
    ],
  });
  assert.equal(
    result.url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
  );
  assert.deepEqual(result.body, {
    systemInstruction: { parts: [{ text: 'Be brief' }] },
    contents: [
      { role: 'user', parts: [{ text: 'Hi' }] },
      { role: 'model', parts: [{ text: 'Hello' }] },
      { role: 'user', parts: [{ text: 'Bye' }] },
    ],
    generationConfig: { maxOutputTokens: 128, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  });
});
for (const level of ['minimal', 'low', 'medium', 'high'])
  test(`explicit thinking ${level}`, () => {
    assert.equal(
      previewGemini35Text({ ...request, reasoning_effort: level }).body.generationConfig
        .thinkingConfig.thinkingLevel,
      level.toUpperCase(),
    );
  });
for (const field of [
  'temperature',
  'top_p',
  'top_k',
  'thinking_budget',
  'stop',
  'n',
  'tools',
  'stream',
  'service_tier',
  'url',
  'credentialRef',
])
  test(`reject caller ${field} without dropping intent`, () => {
    assert.throws(
      () => previewGemini35Text({ ...request, [field]: 'secret-content' }),
      /^Error: Invalid offline Gemini 3.5 request$/,
    );
  });
for (const model of ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'])
  test(`reject implicit alias ${model}`, () =>
    assert.throws(() => previewGemini35Text({ ...request, model })));
test('reject final model turn and empty trailing user bypass', () => {
  for (const messages of [
    [{ role: 'assistant', content: 'prefill' }],
    [
      { role: 'assistant', content: 'prefill' },
      { role: 'user', content: '' },
    ],
  ])
    assert.throws(() => previewGemini35Text({ ...request, messages }));
});
test('reject unsupported thinking, output, input and message boundaries', () => {
  for (const reasoning_effort of ['none', 'xhigh', 0, null])
    assert.throws(() => previewGemini35Text({ ...request, reasoning_effort }));
  for (const max_output_tokens of [0, 129, 1.5, null])
    assert.throws(() => previewGemini35Text({ ...request, max_output_tokens }));
  for (const messages of [
    [],
    Array(5).fill({ role: 'user', content: 'Hi' }),
    [{ role: 'user', content: 'a'.repeat(2049) }],
    [{ role: 'user', content: 'Hello', tool_calls: [] }],
  ])
    assert.throws(() => previewGemini35Text({ ...request, messages }));
});
test('preview snapshots input and preserves absent usage rather than claiming zero', () => {
  const source = { ...request, messages: [{ role: 'user', content: 'before' }] };
  const result = previewGemini35Text(source);
  const first = source.messages[0];
  assert.ok(first);
  first.content = 'after';
  assert.deepEqual(result.body.contents, [{ role: 'user', parts: [{ text: 'before' }] }]);
  assert.equal(normalizeGoogleChatUsage(undefined), undefined);
  assert.deepEqual(
    normalizeGoogleChatUsage({
      promptTokenCount: 10,
      candidatesTokenCount: 2,
      thoughtsTokenCount: 3,
      totalTokenCount: 15,
    }),
    {
      prompt_tokens: 10,
      completion_tokens: 2,
      total_tokens: 15,
      completion_tokens_details: { reasoning_tokens: 3 },
    },
  );
});
