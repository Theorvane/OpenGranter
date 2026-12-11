import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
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

// Wall-clock budgets are generous so shared CI runners do not flake, yet still far below the
// quadratic baselines (~900 ms for 60 KB of '<', and ~64x that for the 480 KB case below).
const LINEAR_CASE_BUDGET_MS = 250;
const LINEAR_STATE_BUDGET_MS = 500;

test('redactJevText runs in linear time without ReDoS or quadratic blowup on adversarial inputs', () => {
  redactJevText('warm-up password=abc <system-reminder>x</system-reminder>');
  const cases = [
    'password-'.repeat(2000),
    'a-'.repeat(20000),
    'https://a-'.repeat(2000),
    '<system-reminder>'.repeat(2000),
    '-----BEGIN PRIVATE KEY-----'.repeat(500),
    `${'<'.repeat(60000)}>`,
    '-----BEGIN '.repeat(20000),
    `${'<'.repeat(480000)}>`,
    `password=${')&]'.repeat(160000)}`,
  ];
  for (const input of cases) {
    const start = performance.now();
    redactJevText(input);
    const elapsedMs = performance.now() - start;
    assert.equal(
      elapsedMs < LINEAR_CASE_BUDGET_MS,
      true,
      `Expected linear-time redaction (<${LINEAR_CASE_BUDGET_MS}ms), got ${elapsedMs.toFixed(1)}ms for len=${input.length}`,
    );
  }
  const fourMessagesStart = performance.now();
  buildJevRequestState({
    sharePrompt: true,
    request: {
      messages: Array.from({ length: 4 }, () => ({
        role: 'user',
        content: `${'<'.repeat(60000)}>`,
      })),
    },
  });
  const fourMessagesMs = performance.now() - fourMessagesStart;
  assert.equal(
    fourMessagesMs < LINEAR_STATE_BUDGET_MS,
    true,
    `Expected linear-time 4x60KB state build (<${LINEAR_STATE_BUDGET_MS}ms), got ${fourMessagesMs.toFixed(1)}ms`,
  );
});

test('redactJevText redacts secret assignments inside non-secret quoted values, unclosed quotes, >512-char quotes, and escaped JSON quotes', () => {
  const longSecret = `${'a'.repeat(600)}TAIL_SECRET_999`;
  const samples = [
    {
      input: '{"content": "please check password=supersecret123 now"}',
      leaks: ['supersecret123'],
      keep: 'please check',
    },
    {
      input: 'message="failed with api_key=myRawKey999888"',
      leaks: ['myRawKey999888'],
      keep: 'failed with',
    },
    {
      input: "note='use token=rawTokenValue123'",
      leaks: ['rawTokenValue123'],
      keep: 'use',
    },
    {
      input: '{"log": "password=\\"nestedEscapedSecret456\\" done"}',
      leaks: ['nestedEscapedSecret456'],
      keep: 'done',
    },
    {
      input: 'password="unclosedSecretValue123',
      leaks: ['unclosedSecretValue123'],
      keep: '[redacted]',
    },
    {
      input: 'password="unclosedLineSecret\nsafe next line',
      leaks: ['unclosedLineSecret'],
      keep: 'safe next line',
    },
    {
      input: `password="${longSecret}" trailing safe`,
      leaks: ['TAIL_SECRET_999'],
      keep: 'trailing safe',
    },
    {
      input: '{"password": "part1 \\"part2Secret999\\""}',
      leaks: ['part1', 'part2Secret999'],
      keep: '[redacted]',
    },
  ];
  for (const sample of samples) {
    const cleaned = redactJevText(sample.input);
    for (const leak of sample.leaks) {
      assert.equal(
        cleaned.includes(leak),
        false,
        `Expected "${leak}" to be redacted in: ${cleaned}`,
      );
    }
    assert.equal(
      cleaned.includes(sample.keep),
      true,
      `Expected "${sample.keep}" to remain in: ${cleaned}`,
    );
  }
});

test('redactJevText redacts og1 proxy tokens, Gemini AIza keys, fine-grained GitHub PATs, quoted multi-word secrets, multi-pair Cookies, unclosed PEMs, and nested harness tags', () => {
  const ogToken = [
    'og1',
    'AAAAAAAAAAAAAAAAAAAAAA',
    'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  ].join('_');
  const geminiKey = ['AIza', '0123456789abcdefghijklmnopqrs_12345'].join('');
  const ghPat = ['github_pat', '11AAAAAAA0123456789_abcdefghijklmnop'].join('_');
  const unclosedPem = ['-----BEGIN ', 'PRIVATE KEY-----\nMIIEvTRUNCATEDBODY12345'].join('');
  const raw = [
    '<system-reminder>outer <system-reminder>inner</system-reminder> trailing noise</system-reminder>',
    `Proxy ${ogToken} Gemini ${geminiKey} PAT ${ghPat}`,
    'password="my spaced secret" api_key=\'another spaced value\'',
    'Cookie: a=1; session=rawSessionSecret99; theme=dark',
    'Set-Cookie: sid=rawSetCookieSecret77; HttpOnly; Secure',
    'Keep this safe summary line.',
    unclosedPem,
  ].join('\n');

  const cleaned = redactJevText(raw);
  assert.equal(cleaned.includes('trailing noise'), false);
  assert.equal(cleaned.includes(ogToken), false);
  assert.equal(cleaned.includes(geminiKey), false);
  assert.equal(cleaned.includes(ghPat), false);
  assert.equal(cleaned.includes('my spaced secret'), false);
  assert.equal(cleaned.includes('another spaced value'), false);
  assert.equal(cleaned.includes('rawSessionSecret99'), false);
  assert.equal(cleaned.includes('rawSetCookieSecret77'), false);
  assert.equal(cleaned.includes('MIIEvTRUNCATEDBODY12345'), false);
  assert.equal(cleaned.includes('Keep this safe summary line.'), true);
});

test('buildJevRequestState preserves tool_calls summary on empty or whitespace-only string content and tolerates malformed null tool_calls entries', () => {
  const state = buildJevRequestState({
    sharePrompt: true,
    request: {
      messages: [
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            null as unknown as { function: { name: string } },
            { function: { name: 'read_file' } },
          ],
        },
        {
          role: 'assistant',
          content: '   \t\n  ',
          tool_calls: [{ function: { name: 'write_patch' } }],
        },
      ],
    },
  });
  assert.deepEqual(state.messages, [
    { role: 'assistant', text: '[tool_calls: read_file]' },
    { role: 'assistant', text: '[tool_calls: write_patch]' },
  ]);
});

test('redactJevText fully redacts bare secret values containing &, ), or ] at the start, middle, or end (review 6304763559)', () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    // Reviewer examples.
    ['password=)secret999', 'password=[redacted]'],
    ['password=&secret999', 'password=[redacted]'],
    ['password=]secret999', 'password=[redacted]'],
    ['password=abc&defSecret999', 'password=[redacted]'],
    ['password=abc)defSecret999', 'password=[redacted]'],
    // Start, middle, and end positions for each character.
    ['token=&middleSecret&end&', 'token=[redacted]'],
    ['token=)middleSecret)end)', 'token=[redacted]'],
    ['token=]middleSecret]end]', 'token=[redacted]'],
    ['api_key=pre&fix)mid]dle', 'api_key=[redacted]'],
    ['secret: ab]cd)ef&gh rest of text', 'secret: [redacted] rest of text'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(redactJevText(input), expected, input);
  }

  // Query-string style: neighbours before the secret are preserved, nothing of the secret survives.
  const query = redactJevText('a=1&password=hunter2Secret&b=2');
  assert.ok(query.startsWith('a=1&password=[redacted]'), query);
  assert.ok(!query.includes('hunter2Secret'), query);
  const tail = redactJevText('see https://host/cb?code=abc&access_token=tok)en]Secret&x=1 now');
  assert.ok(!tail.includes('tok)en]Secret'), tail);
  assert.ok(!tail.includes('en]Secret'), tail);
  assert.ok(tail.startsWith('see https://host/cb?code=abc&access_token=[redacted]'), tail);
  assert.ok(tail.endsWith(' now'), tail);
});
