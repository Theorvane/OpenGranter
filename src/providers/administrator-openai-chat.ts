// Request framing and bearer trimming adapted from FreeLLMAPI cd65d648,
// Copyright (c) 2026 Tashfeen Ahmed, MIT; see licenses/FreeLLMAPI-MIT.txt.
// Source hash/provenance and intentionally stricter differences are in the contract.
import { z } from 'zod';
import { DirectProviderFailure } from '../routing/invoke-jev-managed-route.ts';
import { waitForStreamOperation } from '../streaming/wait-for-stream-operation.ts';
import {
  type AdministratorEndpointAdmissionPort,
  type AdministratorEndpointHandle,
  createAdministratorEndpointBindings,
  digestEndpointRequest,
} from './administrator-endpoint-binding.ts';
import { snapshotChatUsage } from './chat-usage.ts';
import type { ChatCompletion } from './direct-chat.ts';
import {
  type HttpsRequestPort,
  type ProviderAddressResolver,
  resolvePublicEndpoint,
  sendPinnedJson,
} from './public-endpoint-network.ts';
import { parseRetryAfterSeconds } from './retry-after.ts';

export const OPENAI_COMPAT_SOURCE_SHA256 =
  'ff4f8cd985d7ebae66fda504efd1600f544af81f2eac8aecbf736ad9d9946b60';
const text = z.string().min(1).max(1048576);
const stop = z.string().min(1).max(4096);
const requestSchema = z.strictObject({
  model: z.string().min(1).max(512),
  messages: z
    .array(z.strictObject({ role: z.enum(['system', 'user', 'assistant']), content: text }))
    .min(1)
    .max(1024),
  max_tokens: z.number().int().min(1).max(2147483647),
  n: z.literal(1).optional(),
  max_completion_tokens: z.number().int().min(1).max(2147483647).optional(),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  stop: z.union([stop, z.array(stop).min(1).max(4)]).optional(),
});
function captureRequest(input: unknown) {
  try {
    const parsed = requestSchema.safeParse(input);
    if (
      !parsed.success ||
      (parsed.data.max_completion_tokens !== undefined &&
        parsed.data.max_completion_tokens !== parsed.data.max_tokens)
    )
      throw new Error();
    // Do not let a supplied undefined field and an absent field collapse into the same intent.
    if (
      typeof input !== 'object' ||
      input === null ||
      Object.values(input).some((value) => value === undefined)
    )
      throw new Error();
    return parsed.data;
  } catch {
    throw new DirectProviderFailure('other', false, false);
  }
}
function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function completion(bytes: Uint8Array, alias: string, upstreamModelId: string): ChatCompletion {
  const data = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  const choices = data?.choices;
  const choice = Array.isArray(choices) && choices.length === 1 ? object(choices[0]) : undefined;
  const message = object(choice?.message);
  const finish = choice?.finish_reason;
  if (
    !data ||
    data.error !== undefined ||
    typeof data.id !== 'string' ||
    !data.id ||
    data.id.length > 512 ||
    data.object !== 'chat.completion' ||
    data.model !== upstreamModelId ||
    typeof data.created !== 'number' ||
    !Number.isSafeInteger(data.created) ||
    data.created < 0 ||
    choice?.index !== 0 ||
    !message ||
    message.role !== 'assistant' ||
    Object.keys(message).some((key) => key !== 'role' && key !== 'content') ||
    (typeof message.content !== 'string' &&
      !(message.content === null && finish === 'content_filter')) ||
    (finish !== 'stop' && finish !== 'length' && finish !== 'content_filter')
  )
    throw new Error();
  const usage = snapshotChatUsage(data.usage);
  return {
    id: data.id,
    object: 'chat.completion',
    created: data.created,
    model: alias,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: message.content as string | null },
        finish_reason: finish,
      },
    ],
    ...(usage === undefined ? {} : { usage }),
  };
}
export interface AdministratorOpenAiChatPorts {
  readonly admission: AdministratorEndpointAdmissionPort;
  readonly resolveSecret: (
    credentialRef: string,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
  readonly network?: {
    readonly resolveHost?: ProviderAddressResolver;
    readonly request?: HttpsRequestPort;
  };
}

/** Unwired adapter. Constructor/resolver ports belong to trusted server composition, never an HTTP caller. */
export function createAdministratorOpenAiChatAdapter(ports: AdministratorOpenAiChatPorts) {
  const bindings = createAdministratorEndpointBindings({ ...ports.admission });
  const resolveSecret = ports.resolveSecret;
  const network = { ...ports.network };
  return {
    resolve(
      admission: object,
      input: unknown,
      signal: AbortSignal,
    ): Promise<AdministratorEndpointHandle> {
      const request = captureRequest(input);
      return bindings.resolve(admission, digestEndpointRequest(request), signal);
    },
    async invoke(
      handle: unknown,
      input: unknown,
      cancellation?: AbortSignal,
    ): Promise<ChatCompletion> {
      let contacted = false;
      let responseStarted = false;
      let attemptSignal: AbortSignal | undefined;
      try {
        const request = captureRequest(input);
        const lease = await bindings.consume(handle, digestEndpointRequest(request), cancellation);
        const { binding, signal } = lease;
        attemptSignal = signal;
        if (
          request.model !== binding.modelAlias ||
          request.max_tokens > binding.maxOutputTokens ||
          request.messages.length > binding.maxMessages ||
          Buffer.byteLength(JSON.stringify(request)) > binding.maxInputBytes ||
          binding.sourceContract.digest !== OPENAI_COMPAT_SOURCE_SHA256 ||
          // Generic framing cannot replace OpenRouter's bounded final-provider dispatch.
          binding.sourceCredentialRowRef === 'credential-row-6' ||
          binding.transportProviderId !== binding.finalProviderId
        )
          throw new Error();
        const wire = Buffer.from(
          JSON.stringify({
            model: binding.upstreamModelId,
            messages: request.messages,
            ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
            max_tokens: request.max_tokens,
            ...(request.top_p === undefined ? {} : { top_p: request.top_p }),
            ...(request.stop === undefined ? {} : { stop: request.stop }),
            stream: false,
          }),
        );
        if (wire.length > binding.maxWireBytes) throw new Error();
        const pin = await resolvePublicEndpoint(binding.endpoint, signal, network.resolveHost);
        await lease.assertCurrent();
        const rawKey = await waitForStreamOperation(
          Promise.resolve().then(() => resolveSecret(binding.credentialRef, signal)),
          signal,
        );
        // Source anonymous sentinels remain unsupported explicit auth bindings, never fake bearer values.
        if (
          typeof rawKey !== 'string' ||
          !rawKey.trim() ||
          rawKey.trim() === 'no-key' ||
          /[\p{Cc}]/u.test(rawKey) ||
          /\s/u.test(rawKey.trim())
        )
          throw new Error();
        const key = rawKey.trim();
        await lease.assertCurrent();
        if (signal.aborted) throw new Error();
        // This final fence is not atomic with external contact; the dispatcher owns that race.
        contacted = true;
        const response = await sendPinnedJson(pin, wire, key, signal, {
          maxResponseBytes: binding.maxResponseBytes,
          onResponseStarted: () => {
            responseStarted = true;
          },
          ...(network.request ? { request: network.request } : {}),
        });
        if (response.status < 200 || response.status >= 300) {
          const category =
            response.status === 429
              ? 'rate-limit'
              : response.status >= 500
                ? 'server-error'
                : 'other';
          throw new DirectProviderFailure(
            category,
            responseStarted,
            true,
            parseRetryAfterSeconds(response.retryAfter ?? null),
            response.status,
          );
        }
        if (signal.aborted) throw new Error();
        const result = completion(response.body, binding.modelAlias, binding.upstreamModelId);
        await lease.assertCurrent();
        return result;
      } catch (error) {
        if (error instanceof DirectProviderFailure) throw error;
        const timedOut =
          attemptSignal?.aborted &&
          attemptSignal.reason instanceof DOMException &&
          attemptSignal.reason.name === 'TimeoutError';
        throw new DirectProviderFailure(timedOut ? 'timeout' : 'other', responseStarted, contacted);
      }
    },
  };
}
