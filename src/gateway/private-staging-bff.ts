import { createHash, randomBytes } from 'node:crypto';
import { createPrivateStagingTokenValidator } from '../identity/private-staging-tokens.ts';
import type { SsoAccessTokenConfiguration } from '../identity/rfc9068-sso-access-tokens.ts';
import { stagingMetadata, stagingReadProvenance } from './private-staging-provenance.ts';

export interface PrivateStagingBffPorts extends SsoAccessTokenConfiguration {
  readonly origin: string;
  readonly clientId: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly clientSecret: () => string;
  /** Trusted issuer-only transport; must enforce TLS and abort semantics. */
  readonly tokenRequest: (
    url: string,
    init: RequestInit & { cache: 'no-store' },
  ) => Promise<Response>;
  readonly monotonic: () => number;
  /** Existing fresh human binding authenticator, not a browser identity decoder. */
  readonly authenticate: (token: string) => Promise<string>;
  /** Existing bearer boundary with fresh binding, IAM and mandatory durable audit. */
  readonly management: (request: Request) => Promise<Response>;
}
type Deadline = { wall: number; mono: number };
type Control = { csrf: string; generation: number; deadline: Deadline; attempts: number };
type Transaction = {
  control: string;
  generation: number;
  state: string;
  nonce: string;
  verifier: string;
  startedAt: number;
  deadline: Deadline;
  abort: AbortController;
  consumed: boolean;
};
type Session = {
  control: string;
  generation: number;
  csrf: string;
  token: string;
  principalId: string;
  deadline: Deadline;
  abort: AbortController;
};
const base = '/management/auth/';
const names = {
  control: '__Host-og-control',
  login: '__Host-og-login',
  session: '__Host-og-session',
};
const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
function hasControls(value: string) {
  return Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}
function cookie(name: string, value: string, mode = 'Lax', age = '') {
  return `${name}=${value}; Secure; HttpOnly; Path=/; SameSite=${mode}${age}`;
}
function safe(response: Response) {
  response.headers.set('cache-control', 'no-store');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'no-referrer');
  response.headers.set(
    'content-security-policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  return response;
}
function failure(status: number) {
  return safe(Response.json({ error: 'Private staging unavailable' }, { status }));
}
function origin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.origin !== value ||
    url.hostname.match(/^[\d.]+$/u) ||
    url.hostname.startsWith('[')
  )
    throw new Error();
  return url;
}
function readPath(path: string) {
  if (path === '/management/v1/me' || path === '/management/v1/models') return true;
  const prefix = '/management/v1/models/';
  if (!path.startsWith(prefix)) return false;
  try {
    const raw = path.slice(prefix.length);
    const id = decodeURIComponent(raw);
    return (
      id.length > 0 &&
      id.length <= 256 &&
      id !== '.' &&
      id !== '..' &&
      !/[\s/\\]/u.test(id) &&
      !hasControls(id) &&
      encodeURIComponent(id) === raw
    );
  } catch {
    return false;
  }
}

/** Separate opt-in synthetic composition. Owns no listener, provider, trust discovery,
 * persistence or default bundle. Caller must provide dedicated trusted TLS ingress.
 */
export function createPrivateStagingBff(ports: PrivateStagingBffPorts) {
  const {
    origin: app,
    issuer,
    audience,
    jwks,
    clientId,
    now,
    monotonic,
    authorizationEndpoint,
    tokenEndpoint,
    clientSecret,
    tokenRequest,
    authenticate,
    management,
  } = ports;
  let appUrl: URL;
  let issuerOrigin: string;
  try {
    appUrl = origin(app);
    issuerOrigin = new URL(issuer).origin;
    origin(issuerOrigin);
    if (new URL(issuer).hostname === appUrl.hostname) throw new Error();
    for (const endpoint of [authorizationEndpoint, tokenEndpoint]) {
      const url = new URL(endpoint);
      if (
        url.origin !== issuerOrigin ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        /\s/u.test(endpoint)
      )
        throw new Error();
    }
    if (
      [monotonic, clientSecret, tokenRequest, authenticate, management].some(
        (port) => typeof port !== 'function',
      )
    )
      throw new Error();
  } catch {
    throw new Error('Invalid private staging configuration');
  }
  const validate = createPrivateStagingTokenValidator({ issuer, audience, jwks, clientId, now });
  const controls = new Map<string, Control>();
  const transactions = new Map<string, Transaction>();
  const sessions = new Map<string, Session>();
  const commitGuards = new WeakMap<Response, () => boolean>();
  const currentPrincipals = new WeakMap<Response, string>();
  let disposed = false;
  let lastWall = -1;
  let lastMono = -1;
  function destroySession(key: string, session: Session) {
    session.token = '';
    session.abort.abort();
    sessions.delete(key);
  }
  function invalidate(controlKey: string) {
    const control = controls.get(controlKey);
    if (control) control.generation++;
    for (const [key, tx] of transactions)
      if (tx.control === controlKey) {
        tx.abort.abort();
        tx.verifier = '';
        transactions.delete(key);
      }
    for (const [key, session] of sessions)
      if (session.control === controlKey) destroySession(key, session);
  }
  function dispose() {
    disposed = true;
    clearInterval(timer);
    for (const key of controls.keys()) invalidate(key);
    controls.clear();
  }
  function clock() {
    const wall = now();
    const mono = monotonic();
    if (
      !Number.isSafeInteger(wall) ||
      wall < 0 ||
      !Number.isFinite(mono) ||
      mono < 0 ||
      wall < lastWall ||
      mono < lastMono
    ) {
      dispose();
      throw new Error();
    }
    lastWall = wall;
    lastMono = mono;
    return { wall, mono };
  }
  function deadline(duration: number, time: Deadline): Deadline {
    return { wall: time.wall + duration, mono: time.mono + duration };
  }
  function live(end: Deadline, time: Deadline) {
    return time.wall < end.wall && time.mono < end.mono;
  }
  function sweep(time: Deadline) {
    for (const [key, session] of sessions)
      if (!live(session.deadline, time)) destroySession(key, session);
    for (const [key, tx] of transactions)
      if (!live(tx.deadline, time)) {
        tx.abort.abort();
        tx.verifier = '';
        transactions.delete(key);
      }
    for (const [key, control] of controls)
      if (!live(control.deadline, time)) {
        invalidate(key);
        controls.delete(key);
      }
  }
  const timer = setInterval(() => {
    try {
      if (!disposed) sweep(clock());
    } catch {
      dispose();
    }
  }, 250);
  timer.unref();
  function active(control: string, generation: number, end: Deadline) {
    return !disposed && controls.get(control)?.generation === generation && live(end, clock());
  }
  async function bounded(
    body: ReadableStream<Uint8Array> | null,
    limit: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    if (signal.aborted) throw new Error();
    if (!body) return new Uint8Array();
    const reader = body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    const onAbort = () => {
      void reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      while (true) {
        if (signal.aborted) throw new Error();
        const result = await reader.read();
        if (signal.aborted) throw new Error();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > limit) throw new Error();
        parts.push(result.value);
      }
      return Buffer.concat(parts, size);
    } finally {
      signal.removeEventListener('abort', onAbort);
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  function cookies(request: Request) {
    const header = request.headers.get('cookie') ?? '';
    if (header.length > 8192) throw new Error();
    const result = new Map<string, string>();
    for (const part of header.split(';')) {
      if (!part.trim()) continue;
      const match = /^([^=\s]+)=([^;\s]*)$/u.exec(part.trim());
      if (!match || result.has(match[1]!)) throw new Error();
      result.set(match[1]!, match[2]!);
    }
    return result;
  }
  function clearLogin(response: Response) {
    response.headers.append('set-cookie', cookie(names.login, '', 'None', '; Max-Age=0'));
    return response;
  }
  async function cancellable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    let abort: () => void = () => {};
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          abort = () => reject(new Error());
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        }),
      ]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  async function handle(request: Request): Promise<Response> {
    let callbackKey: string | undefined;
    try {
      if (disposed) return failure(503);
      const time = clock();
      sweep(time);
      const url = new URL(request.url);
      if (
        url.origin !== app ||
        request.headers.get('host') !== appUrl.host ||
        request.headers.has('forwarded') ||
        [...request.headers.keys()].some((name) => name.startsWith('x-forwarded-'))
      )
        return failure(400);
      if (request.headers.has('authorization')) return failure(400);
      const jar = cookies(request);
      const controlKey = digest(jar.get(names.control) ?? '');
      const control = controls.get(controlKey);
      const sessionKey = digest(jar.get(names.session) ?? '');
      const session = sessions.get(sessionKey);
      const path = url.pathname;
      const callback = path === `${base}callback`;
      if (callback) callbackKey = digest(jar.get(names.login) ?? '');
      const post = ['login', 'cancel', 'logout'].some((name) => path === base + name);
      const read = readPath(path);
      if (
        url.href.includes('?') ||
        url.href.includes('#') ||
        !(callback || post || read || path === `${base}bootstrap` || path === `${base}session`)
      )
        return failure(404);
      if (request.method !== (callback || post ? 'POST' : 'GET')) return failure(404);
      if (request.signal.aborted) return failure(400);
      const provenance =
        request.method === 'GET'
          ? stagingReadProvenance(request.headers, app)
          : request.headers.get('origin') === (callback ? issuerOrigin : app) &&
            stagingMetadata(
              request.headers,
              callback ? 'cross-site' : 'same-origin',
              callback || path === `${base}login` ? 'navigate' : 'same-origin',
              callback || path === `${base}login` ? 'document' : 'empty',
            );
      if (!provenance) {
        if (callbackKey) {
          const tx = transactions.get(callbackKey);
          if (tx) invalidate(tx.control);
          return clearLogin(failure(403));
        }
        return failure(403);
      }
      if (
        request.method === 'GET' &&
        (request.body ||
          request.headers.has('transfer-encoding') ||
          !['0', null].includes(request.headers.get('content-length')))
      )
        return failure(400);
      if (path === `${base}bootstrap`) {
        if (control) return safe(Response.json({ csrf: control.csrf }));
        if (controls.size >= 128) return failure(503);
        const handle = random();
        const fresh = {
          csrf: random(),
          generation: 0,
          attempts: 0,
          deadline: deadline(600000, time),
        };
        controls.set(digest(handle), fresh);
        const response = safe(Response.json({ csrf: fresh.csrf }));
        response.headers.append('set-cookie', cookie(names.control, handle));
        return response;
      }
      if (post) {
        if (!control) return failure(403);
        if (path === `${base}login` && request.headers.has('x-csrf-token')) return failure(403);
        let csrf = request.headers.get('x-csrf-token');
        const generation = control.generation;
        const bytes = await bounded(
          request.body,
          4096,
          AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
        );
        if (bytes.length !== 0) {
          if (
            path !== `${base}login` ||
            csrf !== null ||
            request.headers.get('content-type') !== 'application/x-www-form-urlencoded'
          )
            return failure(400);
          const form = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          if ([...form.keys()].length !== 1 || form.getAll('csrf').length !== 1)
            return failure(400);
          csrf = form.get('csrf');
        }
        if (path === `${base}login` && bytes.length === 0) return failure(403);
        if (
          path === `${base}login`
            ? control.csrf !== csrf
            : session
              ? session.control !== controlKey || session.csrf !== csrf
              : control.csrf !== csrf
        )
          return failure(403);
        // Body completion may race another request or expiry.
        if (
          !active(controlKey, generation, control.deadline) ||
          (session && sessions.get(sessionKey) !== session)
        )
          return failure(401);
        invalidate(controlKey);
        if (path !== `${base}login`) {
          const response = clearLogin(safe(new Response(null, { status: 204 })));
          response.headers.append('set-cookie', cookie(names.session, '', 'Lax', '; Max-Age=0'));
          return response;
        }
        if (++control.attempts > 8 || transactions.size >= 128) return clearLogin(failure(429));
        const handle = random();
        const tx: Transaction = {
          control: controlKey,
          generation: control.generation,
          state: random(),
          nonce: random(),
          verifier: random(),
          startedAt: time.wall,
          deadline: deadline(120000, time),
          abort: new AbortController(),
          consumed: false,
        };
        transactions.set(digest(handle), tx);
        const target = new URL(authorizationEndpoint);
        for (const [key, value] of Object.entries({
          response_type: 'code',
          response_mode: 'form_post',
          client_id: clientId,
          redirect_uri: `${app + base}callback`,
          scope: 'openid',
          state: tx.state,
          nonce: tx.nonce,
          code_challenge: digest(tx.verifier),
          code_challenge_method: 'S256',
          prompt: 'login',
          max_age: '0',
        }))
          target.searchParams.set(key, value);
        const response = safe(
          new Response(null, { status: 303, headers: { location: target.href } }),
        );
        response.headers.append('set-cookie', cookie(names.login, handle, 'None', '; Max-Age=120'));
        response.headers.append('set-cookie', cookie(names.session, '', 'Lax', '; Max-Age=0'));
        return response;
      }
      if (callback) {
        const tx = transactions.get(callbackKey!);
        if (!tx || tx.consumed || !active(tx.control, tx.generation, tx.deadline))
          return clearLogin(failure(401));
        tx.consumed = true;
        const exchangeEnd = deadline(10000, clock());
        const signal = AbortSignal.any([
          tx.abort.signal,
          request.signal,
          AbortSignal.timeout(10000),
        ]);
        try {
          if (request.headers.get('content-type') !== 'application/x-www-form-urlencoded')
            throw new Error();
          const bytes = await bounded(request.body, 32768, signal);
          const form = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          const allowed = [
            'iss',
            'state',
            'code',
            'error',
            'error_description',
            'error_uri',
            'session_state',
          ];
          for (const key of form.keys())
            if (!allowed.includes(key) || form.getAll(key).length !== 1) throw new Error();
          const code = form.get('code');
          if (
            form.get('iss') !== issuer ||
            form.get('state') !== tx.state ||
            form.has('error') ||
            !code ||
            code.length > 4096 ||
            !active(tx.control, tx.generation, tx.deadline)
          )
            throw new Error();
          const secret = clientSecret();
          if (typeof secret !== 'string' || !secret || secret.length > 4096) throw new Error();
          const auth = Buffer.from(
            `${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`,
          ).toString('base64');
          const exchange = tokenRequest(tokenEndpoint, {
            method: 'POST',
            headers: {
              authorization: `Basic ${auth}`,
              'content-type': 'application/x-www-form-urlencoded',
              accept: 'application/json',
            },
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              code,
              redirect_uri: `${app + base}callback`,
              code_verifier: tx.verifier,
            }).toString(),
            redirect: 'error',
            credentials: 'omit',
            cache: 'no-store',
            signal,
          });
          void exchange.then(
            (response) => {
              if (signal.aborted) void response.body?.cancel().catch(() => undefined);
            },
            () => undefined,
          );
          const upstream = await cancellable(exchange, signal);
          if (
            upstream.status !== 200 ||
            upstream.redirected ||
            !upstream.headers.get('content-type')?.startsWith('application/json')
          ) {
            void upstream.body?.cancel().catch(() => undefined);
            throw new Error();
          }
          const data: unknown = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(
              await bounded(upstream.body, 65536, signal),
            ),
          );
          if (
            typeof data !== 'object' ||
            data === null ||
            !('access_token' in data) ||
            !('id_token' in data) ||
            !('token_type' in data) ||
            data.token_type !== 'Bearer' ||
            typeof data.access_token !== 'string' ||
            typeof data.id_token !== 'string'
          )
            throw new Error();
          const identity = await validate(data.access_token, data.id_token, tx.nonce, tx.startedAt);
          if (!identity) throw new Error();
          const principalId = await cancellable(authenticate(data.access_token), signal);
          if (
            typeof principalId !== 'string' ||
            !principalId ||
            principalId.length > 256 ||
            hasControls(principalId)
          )
            throw new Error();
          const current = clock();
          if (
            signal.aborted ||
            !live(exchangeEnd, current) ||
            !active(tx.control, tx.generation, tx.deadline) ||
            identity.expiresAt <= current.wall ||
            sessions.size >= 128
          )
            throw new Error();
          const handle = random();
          const session: Session = {
            control: tx.control,
            generation: tx.generation,
            csrf: random(),
            token: data.access_token,
            principalId,
            deadline: deadline(Math.min(300000, identity.expiresAt - current.wall), current),
            abort: new AbortController(),
          };
          sessions.set(digest(handle), session);
          const response = clearLogin(
            safe(
              new Response(null, {
                status: 303,
                headers: { location: `${app}/management/staging` },
              }),
            ),
          );
          response.headers.append('set-cookie', cookie(names.session, handle));
          commitGuards.set(
            response,
            () =>
              sessions.get(digest(handle)) === session &&
              active(session.control, session.generation, session.deadline),
          );
          return response;
        } catch {
          return clearLogin(failure(401));
        } finally {
          tx.verifier = '';
          tx.abort.abort();
          transactions.delete(callbackKey!);
        }
      }
      if (!session || !active(session.control, session.generation, session.deadline))
        return failure(401);
      const readDeadline = deadline(10000, clock());
      const readRequest = new Request(request, {
        signal: AbortSignal.any([request.signal, session.abort.signal, AbortSignal.timeout(10000)]),
      });
      function complete(response: Response) {
        if (!live(readDeadline, clock())) {
          void response.body?.cancel().catch(() => undefined);
          return failure(503);
        }
        const guard = commitGuards.get(response);
        commitGuards.set(response, () => live(readDeadline, clock()) && (guard?.() ?? true));
        return response;
      }
      // A session owns one principal. Fresh binding changes require a new login,
      // including when the first request after the change is a model read.
      const identity = await bridge('/management/v1/me', readRequest, sessionKey, session);
      if (identity.status !== 200) return identity;
      if (path === '/management/v1/me') return complete(identity);
      const principalId = currentPrincipals.get(identity);
      void identity.body?.cancel().catch(() => undefined);
      if (!principalId) {
        invalidate(session.control);
        return failure(503);
      }
      if (path === `${base}session`) {
        const projection = safe(
          Response.json({
            principalId,
            expiresAt: session.deadline.wall,
            csrf: session.csrf,
          }),
        );
        commitGuards.set(
          projection,
          () =>
            sessions.get(sessionKey) === session &&
            active(session.control, session.generation, session.deadline),
        );
        return complete(projection);
      }
      const response = await bridge(path, readRequest, sessionKey, session);
      if (response.status !== 200) return response;
      // The canonical model boundary rechecks current IAM independently. Suppress
      // its buffered result if a principal remap is observed during that read.
      const after = await bridge('/management/v1/me', readRequest, sessionKey, session);
      if (after.status !== 200) {
        void response.body?.cancel().catch(() => undefined);
        return after;
      }
      void after.body?.cancel().catch(() => undefined);
      return complete(response);
    } catch {
      if (callbackKey) {
        const tx = transactions.get(callbackKey);
        if (tx) invalidate(tx.control);
        return clearLogin(failure(401));
      }
      return failure(disposed ? 503 : 400);
    }
  }
  async function bridge(path: string, request: Request, key: string, session: Session) {
    const end = deadline(10000, clock());
    const signal = AbortSignal.any([
      session.abort.signal,
      request.signal,
      AbortSignal.timeout(10000),
    ]);
    try {
      const pending = management(
        new Request(app + path, {
          headers: { authorization: `Bearer ${session.token}`, accept: 'application/json' },
          signal,
        }),
      );
      void pending.then(
        (response) => {
          if (signal.aborted) void response.body?.cancel().catch(() => undefined);
        },
        () => undefined,
      );
      const upstream = await cancellable(pending, signal);
      if (upstream.status === 401 || upstream.status === 403) {
        void upstream.body?.cancel().catch(() => undefined);
        invalidate(session.control);
        return failure(upstream.status);
      }
      if (upstream.status === 404) {
        void upstream.body?.cancel().catch(() => undefined);
        return failure(404);
      }
      if (
        upstream.status !== 200 ||
        upstream.redirected ||
        upstream.headers.has('location') ||
        !upstream.headers.get('content-type')?.startsWith('application/json')
      ) {
        void upstream.body?.cancel().catch(() => undefined);
        return failure(503);
      }
      const bytes = await bounded(
        upstream.body,
        path === '/management/v1/me' ? 16384 : 1048576,
        signal,
      );
      if (
        signal.aborted ||
        sessions.get(key) !== session ||
        !live(end, clock()) ||
        !active(session.control, session.generation, session.deadline)
      )
        return failure(401);
      let principalId: string | undefined;
      if (path === '/management/v1/me') {
        try {
          const value: unknown = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          );
          if (
            typeof value !== 'object' ||
            value === null ||
            Array.isArray(value) ||
            Object.keys(value).length !== 1 ||
            !('principalId' in value) ||
            typeof value.principalId !== 'string'
          )
            throw new Error();
          if (value.principalId !== session.principalId) {
            invalidate(session.control);
            return failure(401);
          }
          principalId = value.principalId;
        } catch {
          invalidate(session.control);
          return failure(503);
        }
      }
      const response = safe(
        new Response(bytes, { headers: { 'content-type': 'application/json' } }),
      );
      if (principalId) currentPrincipals.set(response, principalId);
      commitGuards.set(
        response,
        () =>
          sessions.get(key) === session &&
          active(session.control, session.generation, session.deadline),
      );
      return response;
    } catch {
      return failure(503);
    }
  }
  return Object.freeze({
    handle,
    canCommit(response: Response) {
      try {
        return !disposed && (commitGuards.get(response)?.() ?? true);
      } catch {
        return false;
      }
    },
    dispose() {
      clearInterval(timer);
      dispose();
    },
  });
}
