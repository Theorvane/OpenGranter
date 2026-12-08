import { z } from 'zod';
import type { ChatRequest } from '../gateway/chat-handler.ts';
import type { RouteCandidate } from '../routing/authorize-candidates.ts';
import { DirectProviderFailure } from '../routing/invoke-jev-managed-route.ts';
import {
  type ChatCompletion,
  createDirectChatInvoker,
  type DirectChatPorts,
  InvalidDirectProviderConfiguration,
} from './direct-chat.ts';

const id = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._+:/@-]*$/u);
const positive = z.number().int().min(1).max(2147483647);
const bindingSchema = z.strictObject({
  sourceCredentialRowRef: z.literal('credential-row-7'),
  sourceModelRowRef: z.literal('models-2'),
  upstreamModelId: z.literal('gemini-2.5-flash'),
  providerId: id,
  candidateId: id,
  clientModelAlias: id,
  credentialRef: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[^\s\p{Cc}]+$/u),
  maxOutputTokens: positive,
  timeoutMs: positive,
});
const candidateSchema = z.strictObject({
  id,
  kind: z.literal('managed'),
  providerId: id,
  upstreamModelId: z.literal('gemini-2.5-flash'),
});
const stop = z.string().min(1).max(4096);
const requestSchema = z.strictObject({
  model: id,
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1).max(1048576),
      }),
    )
    .min(1)
    .max(256),
  max_tokens: positive,
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  stop: z.union([stop, z.array(stop).min(1).max(4)]).optional(),
});

/**
 * Unused opt-in source-contract slice, for invocation behind the owned authority boundary.
 * The source row/model references establish provenance, never approval or credential validity.
 */
export function createFreeLlmApiGoogleTextInvoker(
  inputBinding: unknown,
  ports: Pick<DirectChatPorts, 'resolveSecret' | 'fetcher'>,
): (candidate: unknown, request: unknown, cancellation?: AbortSignal) => Promise<ChatCompletion> {
  const parsed = bindingSchema.safeParse(inputBinding);
  if (!parsed.success) throw new InvalidDirectProviderConfiguration();
  const binding = parsed.data;
  const invoke = createDirectChatInvoker({
    registrations: [
      {
        providerId: binding.providerId,
        kind: 'google',
        credentialRef: binding.credentialRef,
        maxOutputTokens: binding.maxOutputTokens,
      },
    ],
    resolveSecret: ports.resolveSecret,
    ...(ports.fetcher ? { fetcher: ports.fetcher } : {}),
    timeoutMs: binding.timeoutMs,
  });
  return async (inputCandidate, inputRequest, cancellation) => {
    const candidate = candidateSchema.safeParse(inputCandidate);
    const request = requestSchema.safeParse(inputRequest);
    if (
      !candidate.success ||
      !request.success ||
      candidate.data.id !== binding.candidateId ||
      candidate.data.providerId !== binding.providerId ||
      request.data.model !== binding.clientModelAlias ||
      request.data.max_tokens > binding.maxOutputTokens
    )
      throw new DirectProviderFailure('other', false, false);
    const systems = request.data.messages.filter((message) => message.role === 'system');
    const turns = request.data.messages.slice(systems.length);
    if (!turns.length || turns.some((message) => message.role === 'system')) {
      throw new DirectProviderFailure('other', false, false);
    }
    const normalized: ChatRequest = {
      model: request.data.model,
      max_tokens: request.data.max_tokens,
      ...(request.data.temperature === undefined ? {} : { temperature: request.data.temperature }),
      ...(request.data.top_p === undefined ? {} : { top_p: request.data.top_p }),
      ...(request.data.stop === undefined ? {} : { stop: request.data.stop }),
      messages: [
        ...(systems.length
          ? [
              {
                role: 'system' as const,
                content: systems.map((message) => message.content).join('\n\n'),
              },
            ]
          : []),
        ...turns,
      ],
    };
    const completion = await invoke(
      candidate.data satisfies RouteCandidate,
      normalized,
      cancellation,
    );
    if (
      completion.choices[0].finish_reason === 'tool_calls' ||
      completion.choices[0].message.tool_calls
    ) {
      throw new DirectProviderFailure('other', true, true);
    }
    return completion;
  };
}
