import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildJevRequestState,
  DEFAULT_MAX_JEV_MESSAGE_CHARS,
  DEFAULT_MAX_JEV_MESSAGES,
  isToolContinuationRequest,
  redactJevText,
} from '../src/routing/jev-request-state.ts';

test('redactJevText strips harness noise tags and redacts credentials, keys, JWTs, and URL secrets', () => {
  const apiKey = ['sk', 'fixture0123456789abcdef'].join('-');
  const ghToken = ['ghp', '0123456789abcdefghijklmnop'].join('_');
  const awsKey = ['AKIA', '0123456789ABCDEF'].join('');
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ1c2VyIn0', 'signaturePayload12345'].join('.');
  const pem = [
    '-----BEGIN ',
    'PRIVATE KEY-----\nMIIEvAIBADANBgkqhkiG9w0BAQEF\n-----END ',
    'PRIVATE KEY-----',
  ].join('');
  const raw = [
    '<system-reminder>internal harness noise</system-reminder>',
    '<current_datetime>2026-12-11</current_datetime>',
    '<environment_context>cwd=/private</environment_context>',
    `Use Authorization: Bearer mySecretBearerToken12345 and ${apiKey}`,
    `GitHub ${ghToken} AWS ${awsKey} JWT ${jwt}`,
    `password=superSecret99 api_key: "topSecretVal"`,
    `https://alice:hunter2@db.internal.example/app`,
    pem,
    'Refactor the parser module cleanly.',
  ].join('\n');

  const cleaned = redactJevText(raw);
  assert.equal(cleaned.includes('internal harness noise'), false);
  assert.equal(cleaned.includes('2026-12-11'), false);
  assert.equal(cleaned.includes('cwd=/private'), false);
  assert.equal(cleaned.includes('mySecretBearerToken12345'), false);
  assert.equal(cleaned.includes(apiKey), false);
  assert.equal(cleaned.includes(ghToken), false);
  assert.equal(cleaned.includes(awsKey), false);
  assert.equal(cleaned.includes(jwt), false);
  assert.equal(cleaned.includes('superSecret99'), false);
  assert.equal(cleaned.includes('topSecretVal'), false);
  assert.equal(cleaned.includes('hunter2'), false);
  assert.equal(cleaned.includes('MIIEvAIBADANBgkqhkiG9w0BAQEF'), false);
  assert.equal(cleaned.includes('Refactor the parser module cleanly.'), true);
});

test('buildJevRequestState omits messages when sharePrompt is false and emits structured signals', () => {
  const state = buildJevRequestState({
    sharePrompt: false,
    request: {
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Inspect this diagram privately' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
          ],
        },
      ],
      tools: [{ type: 'function', function: { name: 'lookup' } }],
      max_completion_tokens: 2048,
    },
  });

  assert.equal(state.messages, undefined);
  assert.equal(JSON.stringify(state).includes('Inspect this diagram privately'), false);
  assert.deepEqual(state.signals, {
    hasTools: true,
    hasImage: true,
    messageCount: 2,
    estimatedContextTokens: state.signals.estimatedContextTokens,
    isToolContinuation: false,
    requestedMaxOutput: 2048,
  });
  assert.equal(state.signals.estimatedContextTokens > 0, true);
});

test('buildJevRequestState bounds recent messages, truncates long text, collapses images, and redacts secrets when sharePrompt is true', () => {
  const bearer = ['Bearer', 'verySecretTokenValue987654'].join(' ');
  const messages = Array.from({ length: 12 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content:
      index === 11
        ? [
            { type: 'text', text: `msg-${index} ${bearer} ${'x'.repeat(2500)}` },
            { type: 'image_url', image_url: { url: 'https://example.invalid/secret.png' } },
          ]
        : `msg-${index}`,
  }));

  const state = buildJevRequestState({
    sharePrompt: true,
    request: { messages, max_tokens: 512 },
  });

  assert.ok(state.messages);
  assert.equal(state.messages.length, DEFAULT_MAX_JEV_MESSAGES);
  assert.equal(state.messages[0]?.text, 'msg-4');
  const last = state.messages.at(-1);
  assert.ok(last);
  assert.equal(last.text.length <= DEFAULT_MAX_JEV_MESSAGE_CHARS, true);
  assert.equal(last.text.includes('verySecretTokenValue987654'), false);
  assert.equal(last.text.includes('example.invalid/secret.png'), false);
  assert.equal(state.signals.hasImage, true);
  assert.equal(state.signals.messageCount, 12);
  assert.equal(state.signals.requestedMaxOutput, 512);
});

test('buildJevRequestState collapses image parts and assistant tool calls cleanly', () => {
  const state = buildJevRequestState({
    sharePrompt: true,
    request: {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is shown?' },
            { type: 'input_image', image_url: 'data:image/png;base64,BBBB' },
          ],
        },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'search_docs', arguments: '{"secret":"do-not-leak"}' },
            },
          ],
        },
      ],
    },
  });

  assert.deepEqual(state.messages, [
    { role: 'user', text: 'What is shown? [image]' },
    { role: 'assistant', text: '[tool_calls: search_docs]' },
  ]);
  assert.equal(JSON.stringify(state).includes('do-not-leak'), false);
});

test('isToolContinuationRequest detects tool-result continuation turns accurately', () => {
  assert.equal(
    isToolContinuationRequest({
      messages: [
        { role: 'user', content: 'run tests' },
        { role: 'assistant', content: null, tool_calls: [] },
        { role: 'tool', content: 'all green', tool_call_id: 'call_1' },
      ],
    }),
    true,
  );
  assert.equal(
    isToolContinuationRequest({
      messages: [
        { role: 'user', content: 'run tests' },
        { role: 'tool', content: 'all green', tool_call_id: 'call_1' },
        { role: 'user', content: 'now summarize' },
      ],
    }),
    false,
  );
});
