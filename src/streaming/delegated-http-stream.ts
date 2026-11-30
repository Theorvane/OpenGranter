import type { GatewayAuditEvent } from '../gateway/chat-handler.ts';
import {
  type ClientErrorCode,
  type ClientErrorFormat,
  createClientErrorResponse,
} from '../gateway/client-errors.ts';
import type { UpstreamStatus } from '../providers/upstream-status.ts';
import type { DelegatedRouteAuditEvent } from '../routing/invoke-delegated-route.ts';
import type { ManagedRouteAuditEvent } from '../routing/invoke-jev-managed-route.ts';
import type { UsageRecord } from '../usage/record-usage.ts';
import {
  type DelegatedFunctionStreamInput,
  type DelegatedFunctionStreamResult,
  invokeDelegatedFunctionStream,
} from './invoke-delegated-function-stream.ts';
import {
  type DelegatedTextStreamInput,
  type DelegatedTextStreamResult,
  invokeDelegatedTextStream,
  type StreamChunkIdentity,
} from './invoke-delegated-text-stream.ts';
import {
  invokeManagedFunctionStream,
  type ManagedFunctionStreamInput,
  type ManagedFunctionStreamResult,
} from './invoke-managed-function-stream.ts';
import {
  invokeManagedTextStream,
  type ManagedTextStreamInput,
  type ManagedTextStreamResult,
} from './invoke-managed-text-stream.ts';

interface HttpStreamInput extends Omit<DelegatedTextStreamInput, 'onFrame' | 'ports' | 'signal'> {
  readonly signal: AbortSignal;
  readonly format: ClientErrorFormat;
  readonly ports: Omit<DelegatedTextStreamInput['ports'], 'writeAudit'> & {
    readonly writeAudit: (event: GatewayAuditEvent | DelegatedRouteAuditEvent) => Promise<void>;
  };
}

interface FunctionHttpStreamInput
  extends Omit<DelegatedFunctionStreamInput, 'onFrame' | 'ports' | 'signal'> {
  readonly signal: AbortSignal;
  readonly format: ClientErrorFormat;
  readonly ports: Omit<DelegatedFunctionStreamInput['ports'], 'writeAudit'> & {
    readonly writeAudit: (event: GatewayAuditEvent | DelegatedRouteAuditEvent) => Promise<void>;
  };
}

interface ManagedHttpStreamInput
  extends Omit<ManagedTextStreamInput, 'onFrame' | 'ports' | 'signal'> {
  readonly signal: AbortSignal;
  readonly format: ClientErrorFormat;
  readonly ports: Omit<ManagedTextStreamInput['ports'], 'writeAudit'> & {
    readonly writeAudit: (event: GatewayAuditEvent | ManagedRouteAuditEvent) => Promise<void>;
  };
}

interface ManagedFunctionHttpStreamInput
  extends Omit<ManagedFunctionStreamInput, 'onFrame' | 'ports' | 'signal'> {
  readonly signal: AbortSignal;
  readonly format: ClientErrorFormat;
  readonly ports: Omit<ManagedFunctionStreamInput['ports'], 'writeAudit'> & {
    readonly writeAudit: (event: GatewayAuditEvent | ManagedRouteAuditEvent) => Promise<void>;
  };
}

function failure(
  result: Exclude<
    | DelegatedTextStreamResult
    | DelegatedFunctionStreamResult
    | ManagedTextStreamResult
    | ManagedFunctionStreamResult,
    { status: 'invoked' }
  >,
): {
  status: number;
  code: ClientErrorCode;
  upstreamStatus?: UpstreamStatus;
  retryAfterSeconds?: number;
} {
  switch (result.reason) {
    case 'no-candidates':
      return { status: 403, code: 'forbidden' };
    case 'limit':
      return { status: 429, code: 'limit_exceeded' };
    case 'provider-failed':
    case 'upstream-failed':
      return {
        status: 502,
        code: 'upstream_failed',
        ...(result.upstreamStatus === undefined ? {} : { upstreamStatus: result.upstreamStatus }),
        ...(result.retryAfterSeconds === undefined
          ? {}
          : { retryAfterSeconds: result.retryAfterSeconds }),
      };
    case 'secret-unavailable':
    case 'credential-unavailable':
      return { status: 503, code: 'credential_unavailable' };
    case 'usage-unavailable':
      return { status: 503, code: 'usage_unavailable' };
    case 'outcome-audit-unavailable':
    case 'audit-unavailable':
      return { status: 503, code: 'audit_unavailable' };
    default:
      return { status: 503, code: 'route_unavailable' };
  }
}

/** Stream one controlled delegated attempt with a bounded, awaited HTTP body handoff. */
export function createDelegatedHttpStreamResponse(input: HttpStreamInput): Promise<Response> {
  return createControlledHttpStreamResponse(input, invokeDelegatedTextStream);
}

/** Function response content shares the same bounded delivery and interruption controls. */
export function createDelegatedFunctionHttpStreamResponse(
  input: FunctionHttpStreamInput,
): Promise<Response> {
  return createControlledHttpStreamResponse(input, invokeDelegatedFunctionStream);
}

/** Managed streams share bounded delivery, cancellation and safe interruption projection. */
export function createManagedHttpStreamResponse(input: ManagedHttpStreamInput): Promise<Response> {
  return createControlledHttpStreamResponse(input, invokeManagedTextStream);
}

export function createManagedFunctionHttpStreamResponse(
  input: ManagedFunctionHttpStreamInput,
): Promise<Response> {
  return createControlledHttpStreamResponse(input, invokeManagedFunctionStream);
}

export interface ControlledHttpStreamInput {
  /** Audit observation only; never authorizes terminal success or replay. */
  readonly isUpstreamCompleted?: () => boolean;
  readonly signal: AbortSignal;
  readonly format: ClientErrorFormat;
  readonly principalId: string;
  readonly credentialId: string;
  readonly policyVersions: ManagedTextStreamInput['policyVersions'];
  readonly requestId: string;
  readonly routeVersion: string;
  readonly modelAlias: string;
  readonly ports: {
    readonly writeAudit: (event: GatewayAuditEvent) => Promise<void>;
    readonly writeUsage?: (record: UsageRecord) => Promise<void>;
  };
}

export function createControlledHttpStreamResponse<T extends ControlledHttpStreamInput>(
  input: T,
  invokeStream: (
    input: T & {
      readonly onFrame: (frame: string, identity: StreamChunkIdentity) => void | Promise<void>;
    },
  ) => Promise<
    | Exclude<
        | DelegatedTextStreamResult
        | DelegatedFunctionStreamResult
        | ManagedTextStreamResult
        | ManagedFunctionStreamResult,
        { status: 'invoked' }
      >
    | { readonly status: 'invoked'; readonly finalFrames: readonly string[] }
  >,
): Promise<Response> {
  const writeUsage = input.ports.writeUsage;
  const cancellation = new AbortController();
  const encoder = new TextEncoder();
  let resolveResponse!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    resolveResponse = resolve;
  });
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let pending:
    | { bytes: Uint8Array; resolve: () => void; reject: (error: Error) => void }
    | undefined;
  let demand = false;
  let closed = false;
  let started = false;
  let upstreamCompleted = false;
  let interruption: Promise<boolean> | undefined;
  let delivered: StreamChunkIdentity | undefined;

  function flush() {
    if (!demand || !pending || closed) return;
    const frame = pending;
    pending = undefined;
    demand = false;
    controller.enqueue(frame.bytes);
    frame.resolve();
  }
  function abort() {
    cancellation.abort();
    pending?.reject(new Error('Client stream unavailable'));
    pending = undefined;
    if (!closed) {
      closed = true;
      controller.error(new Error('Client stream unavailable'));
    }
  }
  const body = new ReadableStream<Uint8Array>(
    {
      start(value) {
        controller = value;
      },
      pull() {
        demand = true;
        flush();
      },
      cancel() {
        closed = true;
        abort();
      },
    },
    { highWaterMark: 0 },
  );
  input.signal.addEventListener('abort', abort, { once: true });
  if (input.signal.aborted) abort();

  async function send(frame: string) {
    if (closed || cancellation.signal.aborted) throw new Error('Client stream unavailable');
    if (!started) {
      started = true;
      resolveResponse(
        new Response(body, {
          headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-store',
            'x-request-id': input.requestId,
          },
        }),
      );
    }
    await new Promise<void>((resolve, reject) => {
      pending = { bytes: encoder.encode(frame), resolve, reject };
      flush();
    });
  }
  function interrupted(): Promise<boolean> {
    interruption ??= recordInterruption();
    return interruption;
  }
  async function recordInterruption(): Promise<boolean> {
    try {
      await input.ports.writeAudit({
        kind: 'stream-interrupted',
        principalId: input.principalId,
        credentialId: input.credentialId,
        policyVersions: input.policyVersions,
        requestId: input.requestId,
        routeVersion: input.routeVersion,
        modelAlias: input.modelAlias,
        outcome: cancellation.signal.aborted ? 'cancelled' : 'failed',
        upstreamCompleted: upstreamCompleted || input.isUpstreamCompleted?.() === true,
      });
      return true;
    } catch {
      return false;
    }
  }
  async function fail(
    status: number,
    code: ClientErrorCode,
    recordInterruption: boolean,
    retryAfterSeconds?: number,
  ) {
    if (recordInterruption && !(await interrupted())) {
      status = 503;
      code = 'audit_unavailable';
    }
    const error = createClientErrorResponse(
      status,
      code,
      input.requestId,
      input.format,
      retryAfterSeconds,
    );
    if (!started) {
      resolveResponse(error);
      return;
    }
    if (!closed) {
      if (input.format === 'openrouter' && delivered) {
        const payload: unknown = await error.json();
        if (typeof payload !== 'object' || payload === null || !('error' in payload))
          throw new Error('Invalid client error payload');
        await send(
          `data: ${JSON.stringify({
            ...delivered,
            object: 'chat.completion.chunk',
            error: payload.error,
            request_id: input.requestId,
            choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }],
          })}\n\n`,
        );
      } else await send(`data: ${await error.text()}\n\n`);
    }
  }
  async function run() {
    try {
      const result = await invokeStream(
        Object.assign({}, input, {
          signal: cancellation.signal,
          onFrame: async (frame: string, identity: StreamChunkIdentity): Promise<void> => {
            await send(frame);
            delivered = identity;
          },
          ports: {
            ...input.ports,
            ...(writeUsage
              ? {
                  writeUsage: async (record: UsageRecord) => {
                    if (record.outcome === 'succeeded') upstreamCompleted = true;
                    await writeUsage(record);
                  },
                }
              : {}),
          },
        }),
      );
      if (result.status === 'invoked') {
        upstreamCompleted = true;
        try {
          for (const frame of result.finalFrames) await send(frame);
        } catch {
          await interrupted();
        }
      } else {
        const error = failure(result);
        const preStream = !started && !cancellation.signal.aborted;
        const status =
          preStream && input.format === 'openrouter'
            ? (error.upstreamStatus ?? error.status)
            : error.status;
        await fail(
          status,
          error.code,
          started || cancellation.signal.aborted,
          preStream ? error.retryAfterSeconds : undefined,
        );
      }
    } catch {
      await fail(503, 'route_unavailable', true).catch(() => {});
    } finally {
      input.signal.removeEventListener('abort', abort);
      if (!closed) {
        closed = true;
        controller.close();
      }
    }
  }
  void run();
  return response;
}
