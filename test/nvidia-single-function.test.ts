import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureNvidiaSingleFunctionRequest,
  decodeNvidiaSingleFunctionResponse,
} from '../src/providers/nvidia-single-function.ts';

const profile = {
  version: 'freellmapi-openai-single-function-v1',
  clientModelAlias: 'nvidia-function-proposal-v1',
  upstreamModelId: 'nvidia/nemotron-3-super-120b-a12b',
  bounds: {
    maxInputBytes: 8192,
    maxWireBytes: 8192,
    maxResponseBytes: 8192,
    maxMessages: 16,
    maxTools: 4,
    maxSchemaBytes: 2048,
    maxToolArgumentsBytes: 1024,
    maxOutputTokens: 32,
  },
};
const input = {
  model: profile.clientModelAlias,
  messages: [{ role: 'user', content: 'Synthetic function request' }],
  max_tokens: 8,
  tools: [
    {
      type: 'function',
      function: {
        name: 'synthetic_lookup',
        strict: true,
        parameters: {
          type: 'object',
          properties: { code: { type: 'string' } },
          required: ['code'],
          additionalProperties: false,
        },
      },
    },
  ],
  tool_choice: { type: 'function', function: { name: 'synthetic_lookup' } },
};
const response = {
  id: 'synthetic-response',
  object: 'chat.completion',
  created: 1,
  model: profile.upstreamModelId,
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'synthetic-call',
            type: 'function',
            function: { name: 'synthetic_lookup', arguments: '{"code":"synthetic"}' },
          },
        ],
      },
      finish_reason: 'tool_calls',
    },
  ],
};

test('source-derived NVIDIA single-function roundtrip retains exact schemas and forces only admitted serial semantics', () => {
  const capture = captureNvidiaSingleFunctionRequest(input, profile);
  const wire = JSON.parse(capture.wire);
  assert.deepEqual(wire, {
    ...input,
    model: profile.upstreamModelId,
    parallel_tool_calls: false,
    stream: false,
  });
  assert.deepEqual(capture.body, input);
  assert.match(capture.requestDigest, /^[a-f0-9]{64}$/u);
  assert.match(capture.profileFingerprint, /^[a-f0-9]{64}$/u);
  const result = decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(response)));
  assert.equal(result.model, profile.clientModelAlias);
  assert.deepEqual(result.choices[0]?.message, response.choices[0]?.message);
  assert.equal(result.usage, undefined);
});

test('parallel intent, unknown richer fields and unsupported schema restrictions are rejected rather than rewritten', () => {
  for (const changed of [
    { ...input, parallel_tool_calls: true },
    { ...input, stream: true },
    { ...input, provider: { only: ['unevaluated'] } },
    {
      ...input,
      tools: [
        {
          type: 'function',
          function: {
            name: 'synthetic_lookup',
            parameters: { type: 'object', properties: {}, additionalProperties: true },
          },
        },
      ],
    },
    {
      ...input,
      tools: [
        {
          type: 'function',
          function: {
            name: 'synthetic_lookup',
            parameters: {
              type: 'object',
              properties: { code: { type: 'string', pattern: '^secret$' } },
              required: ['code'],
              additionalProperties: false,
            },
          },
        },
      ],
    },
    { ...input, tool_choice: { type: 'function', function: { name: 'undeclared' } } },
  ])
    assert.throws(
      () => captureNvidiaSingleFunctionRequest(changed, profile),
      /Invalid NVIDIA function protocol/u,
    );
});

test('single-call response respects declared schema, choice, exact model, identifiers and safe parse errors', () => {
  const capture = captureNvidiaSingleFunctionRequest(input, profile);
  const call = response.choices[0]?.message.tool_calls[0];
  assert.ok(call);
  for (const changed of [
    { ...response, model: 'unevaluated' },
    { ...response, error: { message: 'synthetic-private-provider-body' } },
    {
      ...response,
      choices: [
        {
          ...response.choices[0],
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [call, { ...call, id: 'second' }],
          },
        },
      ],
    },
    ...['{"code":"synthetic","other":1}', '{}', '{"code":4}', 'synthetic-private-bad-json'].map(
      (argumentsValue) => ({
        ...response,
        choices: [
          {
            ...response.choices[0],
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                { ...call, function: { name: 'synthetic_lookup', arguments: argumentsValue } },
              ],
            },
          },
        ],
      }),
    ),
  ])
    assert.throws(
      () => decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(changed))),
      (error) => error instanceof Error && error.message === 'Invalid NVIDIA function protocol',
    );
  assert.throws(() =>
    decodeNvidiaSingleFunctionResponse(
      JSON.parse(JSON.stringify(capture)),
      Buffer.from(JSON.stringify(response)),
    ),
  );
});

test('complete prior tool correlation is preserved and every continuation has a distinct entire-body digest', () => {
  const call = response.choices[0]?.message.tool_calls[0];
  assert.ok(call);
  const continued = {
    ...input,
    messages: [
      ...input.messages,
      { role: 'assistant', content: null, tool_calls: [call] },
      { role: 'tool', tool_call_id: call.id, content: 'Synthetic tool result' },
    ],
  };
  const capture = captureNvidiaSingleFunctionRequest(continued, profile);
  assert.deepEqual(JSON.parse(capture.wire).messages, continued.messages);
  assert.notEqual(
    capture.requestDigest,
    captureNvidiaSingleFunctionRequest(input, profile).requestDigest,
  );
  for (const messages of [
    continued.messages.slice(0, -1),
    [
      ...continued.messages.slice(0, -1),
      { role: 'tool', tool_call_id: 'other', content: 'Synthetic' },
    ],
  ])
    assert.throws(() => captureNvidiaSingleFunctionRequest({ ...input, messages }, profile));
  assert.throws(
    () => decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(response))),
    /Invalid NVIDIA function protocol/u,
  );
});

test('exact serialized request/wire/schema/message/tool/output and response/argument caps are mandatory without defaults', () => {
  for (const field of [
    'maxInputBytes',
    'maxWireBytes',
    'maxSchemaBytes',
    'maxOutputTokens',
  ] as const)
    assert.throws(() =>
      captureNvidiaSingleFunctionRequest(input, {
        ...profile,
        bounds: { ...profile.bounds, [field]: 1 },
      }),
    );
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest(
      { ...input, messages: [...input.messages, ...input.messages] },
      { ...profile, bounds: { ...profile.bounds, maxMessages: 1 } },
    ),
  );
  const tool = input.tools[0];
  assert.ok(tool);
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest(
      { ...input, tools: [tool, { ...tool, function: { ...tool.function, name: 'second' } }] },
      { ...profile, bounds: { ...profile.bounds, maxTools: 1 } },
    ),
  );
  for (const field of ['maxResponseBytes', 'maxToolArgumentsBytes'] as const) {
    const capture = captureNvidiaSingleFunctionRequest(input, {
      ...profile,
      bounds: { ...profile.bounds, [field]: 1 },
    });
    assert.throws(() =>
      decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(response))),
    );
  }
  assert.throws(() => captureNvidiaSingleFunctionRequest(input, { ...profile, bounds: {} }));
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest(input, {
      ...profile,
      bounds: { ...profile.bounds, maxOutputTokens: 2147483648 },
    }),
  );
});

test('unknown versus explicit zero usage remains distinct and immutable full-body/profile capture cannot widen later', () => {
  for (const usage of [
    undefined,
    {},
    { prompt_tokens: 2 },
    { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  ]) {
    const capture = captureNvidiaSingleFunctionRequest(input, profile);
    const parsed = decodeNvidiaSingleFunctionResponse(
      capture,
      Buffer.from(JSON.stringify({ ...response, ...(usage === undefined ? {} : { usage }) })),
    );
    assert.deepEqual(parsed.usage, usage && Object.keys(usage).length ? usage : undefined);
  }
  const mutableInput = structuredClone(input),
    mutableProfile = structuredClone(profile);
  const capture = captureNvidiaSingleFunctionRequest(mutableInput, mutableProfile);
  const before = capture.requestDigest;
  const mutableTool = mutableInput.tools[0];
  assert.ok(mutableTool);
  mutableTool.function.parameters.additionalProperties = true;
  mutableProfile.bounds.maxOutputTokens = 100;
  assert.equal(capture.requestDigest, before);
  assert.equal(JSON.parse(capture.wire).tools[0].function.parameters.additionalProperties, false);
  assert.equal(Object.isFrozen(capture.body), true);
  assert.notEqual(
    captureNvidiaSingleFunctionRequest(input, {
      ...profile,
      bounds: { ...profile.bounds, maxOutputTokens: 33 },
    }).profileFingerprint,
    capture.profileFingerprint,
  );
});

test('named/required/none/auto choice remains enforced for text and function outcomes', () => {
  const textResponse = {
    ...response,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: 'Synthetic text' },
        finish_reason: 'stop',
      },
    ],
  };
  for (const choice of ['none', 'auto', 'required'] as const) {
    const capture = captureNvidiaSingleFunctionRequest({ ...input, tool_choice: choice }, profile);
    const functionBytes = Buffer.from(JSON.stringify(response));
    if (choice === 'none')
      assert.throws(() => decodeNvidiaSingleFunctionResponse(capture, functionBytes));
    else decodeNvidiaSingleFunctionResponse(capture, functionBytes);
    const textBytes = Buffer.from(JSON.stringify(textResponse));
    if (choice === 'required')
      assert.throws(() => decodeNvidiaSingleFunctionResponse(capture, textBytes));
    else decodeNvidiaSingleFunctionResponse(capture, textBytes);
  }
  const capture = captureNvidiaSingleFunctionRequest(input, profile);
  assert.throws(() =>
    decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(textResponse))),
  );
  assert.throws(() =>
    decodeNvidiaSingleFunctionResponse(capture, Buffer.from('{"synthetic-private":')),
  );
});

test('malformed tool/schema/arguments and source-unsupported names fail rather than permitting parser reinterpretation', () => {
  const tool = input.tools[0];
  assert.ok(tool);
  for (const name of ['', 'bad\nname', 'has space', 'x'.repeat(65)])
    assert.throws(() =>
      captureNvidiaSingleFunctionRequest(
        {
          ...input,
          tools: [{ ...tool, function: { ...tool.function, name } }],
          tool_choice: 'auto',
        },
        profile,
      ),
    );
  for (const parameters of [
    {
      type: 'object',
      properties: { code: { type: 'string', enum: [3] } },
      required: ['code'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { code: { type: 'array' } },
      required: ['code'],
      additionalProperties: false,
    },
    { type: 'object', properties: {}, required: ['missing'], additionalProperties: false },
    {
      type: 'object',
      properties: { code: { type: 'string' } },
      required: ['code', 'code'],
      additionalProperties: false,
    },
  ])
    assert.throws(() =>
      captureNvidiaSingleFunctionRequest(
        { ...input, tools: [{ ...tool, function: { ...tool.function, parameters } }] },
        profile,
      ),
    );
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest({ ...input, tools: [tool, tool] }, profile),
  );
});

test('control-bearing call IDs and repeated IDs across continuation history are rejected', () => {
  const capture = captureNvidiaSingleFunctionRequest(input, profile);
  const call = response.choices[0]?.message.tool_calls[0];
  assert.ok(call);
  for (const id of ['bad\ncall', 'has space', 'x'.repeat(513)]) {
    const changed = {
      ...response,
      choices: [
        {
          ...response.choices[0],
          message: { role: 'assistant', content: null, tool_calls: [{ ...call, id }] },
        },
      ],
    };
    assert.throws(() =>
      decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(changed))),
    );
  }
  const exchange = [
    { role: 'assistant', content: null, tool_calls: [call] },
    { role: 'tool', tool_call_id: call.id, content: 'Synthetic result' },
  ];
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest(
      { ...input, messages: [...input.messages, ...exchange, ...exchange] },
      profile,
    ),
  );
});

test('raw history fields cannot hide behind public validator normalization and duplicate argument keys cannot change interpretation', () => {
  const call = response.choices[0]?.message.tool_calls[0];
  assert.ok(call);
  assert.throws(() =>
    captureNvidiaSingleFunctionRequest(
      {
        ...input,
        messages: [
          ...input.messages,
          { role: 'assistant', content: null, tool_calls: [call] },
          { role: 'tool', tool_call_id: call.id, name: 'synthetic_lookup', content: 'Synthetic' },
        ],
      },
      profile,
    ),
  );
  const capture = captureNvidiaSingleFunctionRequest(input, profile);
  const changed = {
    ...response,
    choices: [
      {
        ...response.choices[0],
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              ...call,
              function: { name: 'synthetic_lookup', arguments: '{"code":"first","code":"second"}' },
            },
          ],
        },
      },
    ],
  };
  assert.throws(() =>
    decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(changed))),
  );
});

test('enum and primitive type semantics are preserved, including escaped duplicate keys and literal JSON-looking strings', () => {
  const tool = input.tools[0];
  assert.ok(tool);
  const declared = {
    ...input,
    tools: [
      {
        ...tool,
        function: {
          ...tool.function,
          parameters: {
            type: 'object',
            properties: { code: { type: 'string', enum: ['synthetic'] } },
            required: ['code'],
            additionalProperties: false,
          },
        },
      },
    ],
  };
  const capture = captureNvidiaSingleFunctionRequest(declared, profile);
  const call = response.choices[0]?.message.tool_calls[0];
  assert.ok(call);
  for (const args of ['{"code":"other"}', '{"code":"first","co\\u0064e":"synthetic"}']) {
    const changed = {
      ...response,
      choices: [
        {
          ...response.choices[0],
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ ...call, function: { name: 'synthetic_lookup', arguments: args } }],
          },
        },
      ],
    };
    assert.throws(() =>
      decodeNvidiaSingleFunctionResponse(capture, Buffer.from(JSON.stringify(changed))),
    );
  }
  const unrestricted = captureNvidiaSingleFunctionRequest(input, profile);
  const changed = {
    ...response,
    choices: [
      {
        ...response.choices[0],
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              ...call,
              function: {
                name: 'synthetic_lookup',
                arguments: JSON.stringify({ code: 'literal "code": inside a value' }),
              },
            },
          ],
        },
      },
    ],
  };
  decodeNvidiaSingleFunctionResponse(unrestricted, Buffer.from(JSON.stringify(changed)));
  assert.throws(() => decodeNvidiaSingleFunctionResponse(capture, new Uint8Array([255, 254])));
});
