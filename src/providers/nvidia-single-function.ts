// NVIDIA request framing adapted from FreeLLMAPI cd65d648, Copyright (c) 2026
// Tashfeen Ahmed, MIT; see licenses/FreeLLMAPI-MIT.txt. No source retry/rescue.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { snapshotChatMessages } from '../gateway/chat-messages.ts';
import {
  snapshotBoundedJsonObject,
  snapshotFunctionTools,
  snapshotParallelToolCalls,
  snapshotToolChoice,
} from '../gateway/chat-tools.ts';
import { canonical } from '../gateway/owned-runtime-approval.ts';
import { snapshotChatUsage } from './chat-usage.ts';

const byteLimit = z.number().int().min(1).max(1048576);
const boundsSchema = z.strictObject({
  maxInputBytes: byteLimit,
  maxWireBytes: byteLimit,
  maxResponseBytes: byteLimit,
  maxMessages: z.number().int().min(1).max(1024),
  maxTools: z.number().int().min(1).max(128),
  maxSchemaBytes: byteLimit,
  maxToolArgumentsBytes: byteLimit,
  maxOutputTokens: z.number().int().min(1).max(2147483647),
});
const profileSchema = z.strictObject({
  version: z.literal('freellmapi-openai-single-function-v1'),
  clientModelAlias: z.string().min(1).max(512),
  upstreamModelId: z.literal('nvidia/nemotron-3-super-120b-a12b'),
  bounds: boundsSchema,
});
export type NvidiaSingleFunctionBoundsV1 = z.infer<typeof boundsSchema>;
export type NvidiaSingleFunctionProfileV1 = z.infer<typeof profileSchema>;
export class InvalidNvidiaFunctionProtocol extends Error {
  constructor() {
    super('Invalid NVIDIA function protocol');
    this.name = 'InvalidNvidiaFunctionProtocol';
  }
}
function fail(): never {
  throw new InvalidNvidiaFunctionProtocol();
}
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) return fail();
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}
function hash(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
function plain(value: unknown): Record<string, unknown> {
  // Public capture rejects accessors, cycles, non-JSON values and oversized/deep trees.
  return object(JSON.parse(JSON.stringify(snapshotBoundedJsonObject(value))));
}
const functionName = /^[A-Za-z0-9_-]{1,64}$/u;
const callIdentity = /^[\x21-\x7e]{1,512}$/u;
const primitiveTypes = new Set(['string', 'number', 'integer', 'boolean']);
function hasType(value: unknown, type: unknown): boolean {
  return type === 'integer'
    ? typeof value === 'number' && Number.isSafeInteger(value)
    : typeof value === type && (typeof value !== 'number' || Number.isFinite(value));
}
/** Narrow closed primitive-object schema subset; unsupported restrictions are rejected, never stripped. */
function schema(value: unknown): Record<string, unknown> {
  const root = object(value);
  keys(root, ['type', 'properties', 'required', 'additionalProperties']);
  if (root.type !== 'object' || root.additionalProperties !== false) return fail();
  const properties = object(root.properties);
  if (!Array.isArray(root.required) || root.required.some((key) => typeof key !== 'string'))
    return fail();
  const required: readonly unknown[] = root.required;
  if (
    new Set(required).size !== required.length ||
    required.some((key) => !Object.hasOwn(properties, String(key)))
  )
    return fail();
  for (const value of Object.values(properties)) {
    const property = object(value);
    keys(property, ['type', 'enum']);
    if (!primitiveTypes.has(String(property.type))) return fail();
    if (
      property.enum !== undefined &&
      (!Array.isArray(property.enum) ||
        !property.enum.length ||
        property.enum.some((item) => !hasType(item, property.type)))
    )
      return fail();
  }
  return root;
}
function argumentsObject(text: unknown, parameters: Record<string, unknown>, limit: number): void {
  if (typeof text !== 'string' || Buffer.byteLength(text) > limit) fail();
  const args = object(JSON.parse(text));
  // This capability permits primitive root fields only; inspect lexical keys to reject duplicate spellings.
  const names = new Set<string>();
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== '"') continue;
    const start = index;
    for (index++; index < text.length; index++) {
      if (text[index] === '\\') index++;
      else if (text[index] === '"') break;
    }
    let next = index + 1;
    while (/\s/u.test(text[next] ?? 'X')) next++;
    if (text[next] === ':') {
      const name: string = JSON.parse(text.slice(start, index + 1));
      if (names.has(name)) fail();
      names.add(name);
    }
  }
  const properties = object(parameters.properties);
  const required = parameters.required;
  if (!Array.isArray(required) || required.some((name) => !Object.hasOwn(args, String(name))))
    fail();
  for (const [name, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, name)) fail();
    const property = object(properties[name]);
    if (
      !hasType(value, property.type) ||
      (Array.isArray(property.enum) && !property.enum.includes(value))
    )
      fail();
  }
}
const brand: unique symbol = Symbol('nvidia-function-capture');
export interface NvidiaSingleFunctionRequest {
  readonly [brand]: true;
  readonly body: Readonly<Record<string, unknown>>;
  readonly wire: string;
  readonly requestDigest: string;
  readonly profileFingerprint: string;
}
interface Captured {
  readonly profile: NvidiaSingleFunctionProfileV1;
  readonly definitions: ReadonlyMap<string, Record<string, unknown>>;
  readonly choice: ReturnType<typeof snapshotToolChoice>;
  readonly historyIds: ReadonlySet<string>;
}
const captures = new WeakMap<object, Captured>();
const responseMessage = z.strictObject({
  role: z.literal('assistant'),
  content: z.union([z.string(), z.null()]),
  tool_calls: z
    .tuple([
      z.strictObject({
        id: z.string(),
        type: z.literal('function'),
        function: z.strictObject({ name: z.string(), arguments: z.string() }),
      }),
    ])
    .optional(),
});
const finishReason = z.enum(['stop', 'length', 'content_filter', 'tool_calls']);
/** Pure protocol capture, NOT admission/approval. No secrets, DNS, transport or tools execution. */
export function captureNvidiaSingleFunctionRequest(
  input: unknown,
  proposal: unknown,
): NvidiaSingleFunctionRequest {
  try {
    const profile = freeze(profileSchema.parse(plain(proposal)));
    const body = plain(input);
    if (Buffer.byteLength(canonical(body)) > profile.bounds.maxInputBytes) return fail();
    keys(body, [
      'model',
      'messages',
      'max_tokens',
      'max_completion_tokens',
      'n',
      'tools',
      'tool_choice',
      'parallel_tool_calls',
    ]);
    if (
      body.model !== profile.clientModelAlias ||
      !Number.isSafeInteger(body.max_tokens) ||
      typeof body.max_tokens !== 'number' ||
      body.max_tokens <= 0 ||
      body.max_tokens > profile.bounds.maxOutputTokens ||
      (body.max_completion_tokens !== undefined &&
        body.max_completion_tokens !== body.max_tokens) ||
      (body.n !== undefined && body.n !== 1)
    )
      return fail();
    if (snapshotParallelToolCalls(body.parallel_tool_calls) === true) return fail();
    const tools = snapshotFunctionTools(body.tools);
    if (!tools?.length || tools.length > profile.bounds.maxTools) return fail();
    const definitions = new Map<string, Record<string, unknown>>();
    for (const tool of tools) {
      keys(object(tool), ['type', 'function']);
      keys(object(tool.function), ['name', 'parameters', 'strict']);
      if (
        tool.function.strict !== true ||
        !functionName.test(tool.function.name) ||
        definitions.has(tool.function.name) ||
        Buffer.byteLength(JSON.stringify(tool.function.parameters)) > profile.bounds.maxSchemaBytes
      )
        return fail();
      definitions.set(tool.function.name, schema(tool.function.parameters));
    }
    const choice = snapshotToolChoice(body.tool_choice);
    if (typeof choice === 'object' && !definitions.has(choice.function.name)) return fail();
    if (!Array.isArray(body.messages)) return fail();
    for (const message of body.messages)
      keys(object(message), ['role', 'content', 'tool_calls', 'tool_call_id']);
    const messages = snapshotChatMessages(body.messages);
    if (messages.length > profile.bounds.maxMessages) return fail();
    const historyIds = new Set<string>();
    for (const message of messages) {
      keys(object(message), ['role', 'content', 'tool_calls', 'tool_call_id']);
      if (
        !['system', 'user', 'assistant', 'tool'].includes(message.role) ||
        (typeof message.content !== 'string' &&
          !(
            message.role === 'assistant' &&
            message.content === null &&
            message.tool_calls?.length === 1
          ))
      )
        return fail();
      if (message.role === 'assistant' && message.tool_calls !== undefined) {
        if (message.tool_calls.length !== 1) return fail();
        for (const call of message.tool_calls) {
          keys(object(call), ['id', 'type', 'function']);
          const parameters = definitions.get(call.function.name);
          if (!parameters || !callIdentity.test(call.id) || historyIds.has(call.id)) return fail();
          historyIds.add(call.id);
          argumentsObject(
            call.function.arguments,
            parameters,
            profile.bounds.maxToolArgumentsBytes,
          );
        }
      }
    }
    const wire = JSON.stringify({
      ...body,
      model: profile.upstreamModelId,
      max_completion_tokens: undefined,
      n: undefined,
      parallel_tool_calls: false,
      stream: false,
    });
    if (Buffer.byteLength(wire) > profile.bounds.maxWireBytes) return fail();
    const profileFingerprint = hash({
      ...profile,
      capability: 'nonstream-function-single-v1',
      provider: 'nvidia',
      sourceModuleSha256: 'ff4f8cd985d7ebae66fda504efd1600f544af81f2eac8aecbf736ad9d9946b60',
      registryExportSha256: '92ab4936d69b8ff4ec29f786a53dc85cf66f2bc349963090537ecc63ec4c574f',
    });
    const capture: NvidiaSingleFunctionRequest = freeze({
      [brand]: true as const,
      body,
      wire,
      requestDigest: hash({ version: 'nvidia-function-request-v1', body }),
      profileFingerprint,
    });
    captures.set(capture, { profile, definitions, choice, historyIds });
    return capture;
  } catch {
    return fail();
  }
}

/** Pure response validation. A future invoker must retain postcontact uncertainty on every failure. */
export function decodeNvidiaSingleFunctionResponse(capture: unknown, bytes: Uint8Array) {
  try {
    const state =
      typeof capture === 'object' && capture !== null ? captures.get(capture) : undefined;
    if (
      !state ||
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength > state.profile.bounds.maxResponseBytes
    )
      return fail();
    const data = plain(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    keys(data, ['id', 'object', 'created', 'model', 'choices', 'usage']);
    if (
      typeof data.id !== 'string' ||
      !data.id ||
      data.id.length > 512 ||
      data.object !== 'chat.completion' ||
      !Number.isSafeInteger(data.created) ||
      typeof data.created !== 'number' ||
      data.created < 0 ||
      data.model !== state.profile.upstreamModelId ||
      !Array.isArray(data.choices) ||
      data.choices.length !== 1
    )
      return fail();
    const selected = object(data.choices[0]);
    keys(selected, ['index', 'message', 'finish_reason']);
    if (selected.index !== 0) return fail();
    const message = object(selected.message);
    keys(message, ['role', 'content', 'tool_calls']);
    if (message.role !== 'assistant') return fail();
    const calls = message.tool_calls;
    if (calls !== undefined) {
      if (
        !Array.isArray(calls) ||
        calls.length !== 1 ||
        selected.finish_reason !== 'tool_calls' ||
        state.choice === 'none' ||
        (message.content !== null && typeof message.content !== 'string')
      )
        return fail();
      const call = object(calls[0]);
      keys(call, ['id', 'type', 'function']);
      const operation = object(call.function);
      keys(operation, ['name', 'arguments']);
      const parameters =
        typeof operation.name === 'string' ? state.definitions.get(operation.name) : undefined;
      if (
        typeof call.id !== 'string' ||
        !callIdentity.test(call.id) ||
        state.historyIds.has(call.id) ||
        call.type !== 'function' ||
        !parameters ||
        (typeof state.choice === 'object' && state.choice.function.name !== operation.name)
      )
        return fail();
      argumentsObject(operation.arguments, parameters, state.profile.bounds.maxToolArgumentsBytes);
    } else if (
      state.choice === 'required' ||
      typeof state.choice === 'object' ||
      !['stop', 'length', 'content_filter'].includes(String(selected.finish_reason)) ||
      (typeof message.content !== 'string' &&
        !(message.content === null && selected.finish_reason === 'content_filter'))
    )
      return fail();
    const usage = snapshotChatUsage(data.usage);
    return freeze({
      id: data.id,
      object: 'chat.completion' as const,
      created: data.created,
      model: state.profile.clientModelAlias,
      choices: [
        {
          index: 0 as const,
          message: responseMessage.parse(message),
          finish_reason: finishReason.parse(selected.finish_reason),
        },
      ] as const,
      ...(usage === undefined ? {} : { usage }),
    });
  } catch {
    return fail();
  }
}

export type NvidiaSingleFunctionResponse = ReturnType<typeof decodeNvidiaSingleFunctionResponse>;
