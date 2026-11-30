import type { CatalogRequest } from './catalog-client.ts';

export interface ConfigurationPublication {
  readonly revision: number | null;
  readonly generation: number;
}
interface Destination {
  readonly id: string;
  readonly transportProviderId: string;
  readonly providerId: string;
  readonly upstreamModelId: string;
  readonly providerSlug: string | null;
  readonly priority: number;
}
export interface ConfigurationDisplay {
  readonly providers: readonly {
    readonly id: string;
    readonly kind: string;
    readonly origin: string;
  }[];
  readonly routes: readonly {
    readonly id: string;
    readonly alias: string;
    readonly strategy: 'administrator-priority';
    readonly candidates: readonly Destination[];
    readonly sharePrompt: boolean;
  }[];
}
export interface ConfigurationRead {
  readonly publication: ConfigurationPublication;
  readonly configuration?: ConfigurationDisplay;
  readonly provenance?: {
    readonly routeId: string;
    readonly version: string;
    readonly kind: string;
  } | null;
}
export type ConfigurationOutcome<T> =
  | { readonly state: 'ready'; readonly data: T }
  | {
      readonly state:
        | 'invalid'
        | 'missing'
        | 'conflict'
        | 'denied'
        | 'unauthenticated'
        | 'unavailable';
    };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
  return value as Record<string, unknown>;
}
function integer(value: unknown, minimum: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    throw new Error();
  return value;
}
function id(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[A-Za-z0-9][A-Za-z0-9._+:/@-]*$/u.test(value)
  )
    throw new Error();
  return value;
}
function list(value: unknown, maximum = 128): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > maximum) throw new Error();
  return value;
}
function unique(values: readonly string[]) {
  if (new Set(values).size !== values.length) throw new Error();
}
function publication(value: unknown): ConfigurationPublication {
  const row = object(value);
  const generation = integer(row.generation, 0);
  if (generation > Number.MAX_SAFE_INTEGER - 1) throw new Error();
  return { revision: row.revision === null ? null : integer(row.revision, 1), generation };
}
/** Project only display fields; never retain a credential reference in UI state. */
function display(value: unknown): ConfigurationDisplay {
  const row = object(value);
  if (row.schemaVersion !== 1) throw new Error();
  const providers = list(row.providers).map((value) => {
    const item = object(value);
    const origin = item.origin;
    if (typeof origin !== 'string' || origin.length > 2048) throw new Error();
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password)
      throw new Error();
    if (!['openai', 'anthropic', 'google', 'openrouter'].includes(String(item.kind)))
      throw new Error();
    return { id: id(item.id), kind: String(item.kind), origin };
  });
  unique(providers.map((p) => p.id));
  const routes = list(row.routes).map((value) => {
    const route = object(value);
    if (route.strategy !== 'administrator-priority') throw new Error();
    const research = object(route.research);
    if (
      research.enabled !== false ||
      research.environment !== 'research' ||
      typeof research.sharePrompt !== 'boolean'
    )
      throw new Error();
    const candidates = list(route.candidates).map((value) => {
      const candidate = object(value);
      const result = {
        id: id(candidate.id),
        transportProviderId: id(candidate.transportProviderId),
        providerId: id(candidate.providerId),
        upstreamModelId: id(candidate.upstreamModelId),
        providerSlug: candidate.providerSlug === null ? null : id(candidate.providerSlug),
        priority: integer(candidate.priority, Number.MIN_SAFE_INTEGER),
      };
      const provider = providers.find((p) => p.id === result.transportProviderId);
      if (
        !provider ||
        (provider.kind === 'openrouter'
          ? result.providerSlug === null
          : result.providerSlug !== null || result.providerId !== provider.id)
      )
        throw new Error();
      return result;
    });
    unique(candidates.map((c) => c.id));
    unique(
      candidates.map((c) =>
        JSON.stringify([c.transportProviderId, c.providerId, c.upstreamModelId]),
      ),
    );
    return {
      id: id(route.id),
      alias: id(route.alias),
      strategy: 'administrator-priority' as const,
      candidates,
      sharePrompt: research.sharePrompt,
    };
  });
  unique(routes.map((r) => r.id));
  unique(routes.map((r) => r.alias));
  return { providers, routes };
}
function read(value: unknown, revision: number | null): ConfigurationRead {
  const row = object(value);
  const current = publication(row.publication);
  if (revision === null) {
    if (Object.keys(row).length !== 1) throw new Error();
    return { publication: current };
  }
  const configuration = display(row.configuration);
  const source = row.provenance;
  if (source === null) return { publication: current, configuration, provenance: null };
  const provenance = object(source);
  if (provenance.kind !== 'managed' && provenance.kind !== 'delegated') throw new Error();
  return {
    publication: current,
    configuration,
    provenance: {
      routeId: id(provenance.routeId),
      version: id(provenance.version),
      kind: provenance.kind,
    },
  };
}
async function execute<T>(
  request: CatalogRequest,
  operation: 'read' | 'publish',
  input: unknown,
  decode: (value: unknown) => T,
  signal: AbortSignal,
): Promise<ConfigurationOutcome<T>> {
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let response: Response | undefined;
  const cancelBody = () => {
    try {
      void (reader ? reader.cancel() : response?.body?.cancel())?.catch(() => undefined);
    } catch {
      /* Best effort. */
    }
  };
  const abort = () => {
    controller.abort();
    cancelBody();
  };
  let onAbort!: () => void;
  const interrupted = new Promise<ConfigurationOutcome<T>>((resolve) => {
    onAbort = () => resolve({ state: 'unavailable' });
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 30_000);
  if (signal.aborted) abort();
  const run = async (): Promise<ConfigurationOutcome<T>> => {
    if (controller.signal.aborted) return { state: 'unavailable' };
    try {
      response = await request(`/management/v1/routing-configurations/${operation}`, {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        cancelBody();
        return { state: 'unavailable' };
      }
      if (response.status === 400) return { state: 'invalid' };
      if (response.status === 401) return { state: 'unauthenticated' };
      if (response.status === 403) return { state: 'denied' };
      if (response.status === 404) return { state: 'missing' };
      if (response.status === 409) return { state: 'conflict' };
      if (
        response.status !== 200 ||
        response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
          'application/json' ||
        !response.body
      )
        return { state: 'unavailable' };
      reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let size = 0;
      let text = '';
      while (!controller.signal.aborted) {
        const next = await reader.read();
        if (next.done) {
          const value: unknown = JSON.parse(text + decoder.decode());
          return controller.signal.aborted
            ? { state: 'unavailable' }
            : { state: 'ready', data: decode(value) };
        }
        size += next.value.byteLength;
        // Provider/mapping fields can make a valid saved revision larger than its create envelope.
        if (size > 1048576) return { state: 'unavailable' };
        text += decoder.decode(next.value, { stream: true });
      }
      return { state: 'unavailable' };
    } catch {
      return { state: 'unavailable' };
    } finally {
      cancelBody();
    }
  };
  try {
    return await Promise.race([interrupted, run()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', onAbort);
  }
}
export function readOwnedConfiguration(
  request: CatalogRequest,
  revision: number | null,
  signal: AbortSignal,
) {
  return execute(request, 'read', { revision }, (value) => read(value, revision), signal);
}
export function publishOwnedConfiguration(
  request: CatalogRequest,
  revision: number,
  expected: ConfigurationPublication,
  signal: AbortSignal,
) {
  return execute(
    request,
    'publish',
    { revision, expectedRevision: expected.revision, expectedGeneration: expected.generation },
    (value) => {
      const row = object(value);
      if (
        Object.keys(row).length !== 2 ||
        row.revision !== revision ||
        row.generation !== expected.generation + 1
      )
        throw new Error();
      return publication(row);
    },
    signal,
  );
}
