import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  hashManagementPassword,
  validManagementPassword,
  verifyManagementPassword,
} from '../identity/builtin-management-password.ts';
import {
  bootstrapFirstOwner,
  createBuiltinManagementStore,
  type ManagementAuthOperation,
  type ManagementAuthOutcome,
  validManagementAccount,
} from '../identity/postgres-builtin-management.ts';
import {
  createPostgresIdentitySnapshotStore,
  type IdentitySnapshotSqlClient,
} from '../identity/postgres-snapshots.ts';
import { type PolicyVersion, resolvePolicyAttachments } from '../policy/evaluate-attachments.ts';
import { authorizeCandidates } from '../routing/authorize-candidates.ts';
import {
  type BuiltinManagementBootstrapSignupPort,
  isValidBootstrapSignupPort,
} from './builtin-management-bootstrap-config.ts';
import { createPostgresModelCatalogReader } from './postgres-model-catalog.ts';

const cookieName = '__Host-og-management';
const idleMs = 15 * 60 * 1000;
const absoluteMs = 8 * 60 * 60 * 1000;
const controlMs = 5 * 60 * 1000;
const capacity = 1024;
/** Phase 1 unconfigured SSO seam paths; always fail closed without side effects or fallback. */
const ssoSeamPaths = new Set([
  '/management/auth/sso/login',
  '/management/auth/sso/callback',
  '/management/auth/sso/cancel',
]);
const bootstrapMethods = Object.freeze({
  standard: Object.freeze({ enabled: true }),
  sso: Object.freeze({ enabled: false }),
});
const token = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const digestBytes = (value: string) => createHash('sha256').update(value, 'utf8').digest();
const signupMaxInvalidTokens = 5;
const signupMaxAttemptsPerMinute = 10;
interface Session {
  readonly csrf: string;
  readonly birth: number;
  readonly monoBirth: number;
  wall: number;
  mono: number;
  readonly account?: string;
  readonly principalId?: string;
  readonly revision?: string;
  readonly passwordFingerprint?: string;
}
export interface BuiltinManagementPorts {
  readonly client: IdentitySnapshotSqlClient;
  readonly origin: string;
  readonly now?: () => number;
  readonly monotonic?: () => number;
  readonly bootstrapSignup?: BuiltinManagementBootstrapSignupPort;
}
export function managementOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password)
    throw new Error('Invalid management origin');
  return value;
}
function response(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'cross-origin-resource-policy': 'same-origin',
    },
  });
}
function error(status: number): Response {
  return response(status, {
    error:
      status === 400
        ? 'invalid_request'
        : status === 401
          ? 'unauthorized'
          : status === 403
            ? 'forbidden'
            : status === 429
              ? 'try_later'
              : status === 404
                ? 'not_found'
                : 'unavailable',
  });
}
function cookie(value: string, seconds: number): string {
  return `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
}
async function json(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type') !== 'application/json' || !request.body)
    throw new Error();
  const reader = request.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        void reader.cancel().catch(() => {});
        throw new Error();
      }
      chunks.push(value);
    }
    const value: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } finally {
    reader.releaseLock();
  }
}

/** Private read-only management boundary. No issuer, provider or account-enrollment port. */
export function createBuiltinManagementHandler(ports: BuiltinManagementPorts) {
  if (ports.bootstrapSignup !== undefined && !isValidBootstrapSignupPort(ports.bootstrapSignup)) {
    throw new Error('Invalid management bootstrap signup configuration');
  }
  const origin = managementOrigin(ports.origin);
  const host = new URL(origin).host;
  const now = ports.now ?? Date.now;
  const monotonic = ports.monotonic ?? (() => performance.now());
  const store = createBuiltinManagementStore(ports.client);
  const identity = createPostgresIdentitySnapshotStore(ports.client);
  const catalog = createPostgresModelCatalogReader(ports.client);
  const sessions = new Map<string, Session>();
  const commitGuards = new WeakMap<Response, () => boolean>();
  const bootstrapConfigured = ports.bootstrapSignup !== undefined;
  let bootstrapGateOpen = bootstrapConfigured;
  let bootstrapTokenDigest: Buffer | undefined = ports.bootstrapSignup
    ? Buffer.from(ports.bootstrapSignup.tokenSha256)
    : undefined;
  let openBootstrapConnection = ports.bootstrapSignup?.openBootstrapConnection;
  let invalidBootstrapTokenAttempts = 0;
  let signupWindowStart = monotonic();
  let signupAttempts = 0;
  let signupInFlight = false;
  function closeBootstrapGate() {
    bootstrapGateOpen = false;
    bootstrapTokenDigest?.fill(0);
    bootstrapTokenDigest = undefined;
    openBootstrapConnection = undefined;
  }
  function throttleSignup(): boolean {
    const time = monotonic();
    if (!Number.isFinite(time) || time < signupWindowStart) return false;
    if (time - signupWindowStart >= 60000) {
      signupWindowStart = time;
      signupAttempts = 0;
    }
    if (signupAttempts >= signupMaxAttemptsPerMinute) return false;
    signupAttempts++;
    return true;
  }
  function protect(result: Response, guard: () => boolean): Response {
    commitGuards.set(result, guard);
    return result;
  }
  const attempts = new Map<string, { count: number; start: number }>();
  let globalStart = monotonic();
  let globalAttempts = 0;
  let activeRequests = 0;
  function alive(session: Session): boolean {
    const wall = now(),
      mono = monotonic();
    const limit = session.account === undefined ? controlMs : absoluteMs;
    return (
      Number.isFinite(wall) &&
      Number.isFinite(mono) &&
      wall >= session.wall &&
      mono >= session.mono &&
      wall - session.birth < limit &&
      mono - session.monoBirth < limit &&
      wall - session.wall < idleMs &&
      mono - session.mono < idleMs
    );
  }
  function find(request: Request): { key: string; session: Session } | undefined {
    const raw = request.headers.get('cookie') ?? '';
    if (raw.length > 8192) return undefined;
    const values = raw
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.startsWith(`${cookieName}=`));
    if (values.length !== 1) return undefined;
    const value = values[0]?.slice(cookieName.length + 1) ?? '';
    if (!/^[A-Za-z0-9_-]{43}$/u.test(value)) return undefined;
    const key = digest(value),
      session = sessions.get(key);
    if (!session) return undefined;
    if (!alive(session)) {
      sessions.delete(key);
      return undefined;
    }
    return { key, session };
  }
  function sweep() {
    for (const [key, session] of sessions) if (!alive(session)) sessions.delete(key);
  }
  function throttle(account: string): boolean {
    const time = monotonic();
    if (!Number.isFinite(time) || time < globalStart) return false;
    if (time - globalStart >= 60000) {
      globalStart = time;
      globalAttempts = 0;
    }
    for (const [key, value] of attempts) if (time - value.start >= 60000) attempts.delete(key);
    if (globalAttempts >= 20) return false;
    globalAttempts++;
    const value = attempts.get(account);
    if (value) {
      if (value.count >= 5) return false;
      value.count++;
    } else {
      if (attempts.size >= capacity) return false;
      attempts.set(account, { count: 1, start: time });
    }
    return true;
  }
  async function fresh(session: Session) {
    if (!session.account || !session.principalId) return undefined;
    const credential = await store.credential(session.account);
    if (
      !credential?.enabled ||
      credential.principalId !== session.principalId ||
      credential.revision !== session.revision ||
      digest(credential.passwordRecord) !== session.passwordFingerprint
    )
      return undefined;
    const snapshot = await identity.loadSnapshot(session.principalId);
    if (!snapshot?.principal.active || snapshot.principal.kind !== 'human') return undefined;
    const policy = resolvePolicyAttachments(snapshot);
    if (!policy) throw new Error();
    return policy;
  }
  const handle = async (request: Request): Promise<Response> => {
    if (activeRequests >= 64) return error(503);
    activeRequests++;
    let operation: ManagementAuthOperation = 'session';
    const requestId = randomUUID();
    const audit = (
      outcome: ManagementAuthOutcome,
      principalId: string | null = null,
      policyVersions: readonly PolicyVersion[] | null = null,
    ) => store.audit(operation, outcome, principalId, requestId, policyVersions);
    try {
      const url = new URL(request.url);
      if (ssoSeamPaths.has(url.pathname)) return error(404);
      if (url.pathname === '/management/auth/signup' && !bootstrapConfigured) return error(404);
      const routes: Record<string, ManagementAuthOperation> = {
        '/management/auth/bootstrap': 'session',
        '/management/auth/session': 'session',
        '/management/auth/login': 'login',
        '/management/auth/logout': 'logout',
        '/management/auth/signup': 'enroll',
        '/management/v1/me': 'principal',
        '/management/v1/models': 'models',
      };
      const route = routes[url.pathname];
      if (!route) return error(404);
      operation = route;
      const mutation = operation === 'login' || operation === 'logout' || operation === 'enroll';
      if (
        request.method !== (mutation ? 'POST' : 'GET') ||
        url.search ||
        url.hash ||
        request.signal.aborted ||
        request.headers.has('authorization') ||
        request.headers.has('transfer-encoding') ||
        (!mutation &&
          (request.body !== null || !['0', null].includes(request.headers.get('content-length'))))
      ) {
        await audit('denied');
        return error(403);
      }
      const suppliedOrigin = request.headers.get('origin');
      if (
        request.headers.get('host') !== host ||
        request.headers.get('sec-fetch-site') !== 'same-origin' ||
        request.headers.get('sec-fetch-mode') !== 'same-origin' ||
        request.headers.get('sec-fetch-dest') !== 'empty' ||
        request.headers.has('sec-fetch-user') ||
        request.headers.get('x-opengranter-management') !== '1' ||
        request.headers.get('accept') !== 'application/json' ||
        (mutation
          ? suppliedOrigin !== origin
          : suppliedOrigin !== null && suppliedOrigin !== origin)
      ) {
        await audit('denied');
        return error(403);
      }
      const found = find(request);
      if (url.pathname === '/management/auth/bootstrap') {
        sweep();
        if (found?.session.account || sessions.size >= capacity) return error(429);
        let signupEnabled = false;
        if (bootstrapGateOpen) {
          const hasCredentials = await store.hasCredentials();
          if (hasCredentials) closeBootstrapGate();
          else signupEnabled = true;
        }
        if (found) sessions.delete(found.key);
        const raw = token(),
          wall = now(),
          mono = monotonic(),
          csrf = token();
        if (!Number.isFinite(wall) || !Number.isFinite(mono)) return error(503);
        const control: Session = { csrf, birth: wall, monoBirth: mono, wall, mono };
        const key = digest(raw);
        sessions.set(key, control);
        const result = response(200, {
          csrf,
          methods: bootstrapMethods,
          signup: { enabled: signupEnabled },
        });
        result.headers.set('set-cookie', cookie(raw, 300));
        return protect(
          result,
          () => !request.signal.aborted && sessions.get(key) === control && alive(control),
        );
      }
      if (operation === 'enroll') {
        if (!bootstrapGateOpen || !bootstrapTokenDigest || !openBootstrapConnection) {
          await audit('denied');
          return error(403);
        }
        if (!found || found.session.account) {
          await audit('denied');
          return error(401);
        }
        // Consume one-use control session before async parsing, hashing or SQL.
        sessions.delete(found.key);
        let body: Record<string, unknown>;
        try {
          body = await json(request);
        } catch {
          await audit('denied');
          return error(403);
        }
        if (
          Object.keys(body).some(
            (key) => !['account', 'password', 'bootstrapToken', 'csrf'].includes(key),
          ) ||
          typeof body.account !== 'string' ||
          typeof body.password !== 'string' ||
          typeof body.bootstrapToken !== 'string' ||
          typeof body.csrf !== 'string'
        ) {
          await audit('denied');
          return error(403);
        }
        if (!timingSafeEqual(digestBytes(body.csrf), digestBytes(found.session.csrf))) {
          await audit('denied');
          return error(403);
        }
        if (!throttleSignup()) {
          await audit('throttled');
          return error(429);
        }
        const suppliedTokenDigest = digestBytes(body.bootstrapToken);
        const tokenMatched =
          bootstrapTokenDigest !== undefined &&
          suppliedTokenDigest.byteLength === bootstrapTokenDigest.byteLength &&
          timingSafeEqual(suppliedTokenDigest, bootstrapTokenDigest);
        if (!tokenMatched) {
          invalidBootstrapTokenAttempts++;
          if (invalidBootstrapTokenAttempts >= signupMaxInvalidTokens) {
            closeBootstrapGate();
            await audit('throttled');
            return error(429);
          }
          await audit('denied');
          return error(401);
        }
        if (!validManagementAccount(body.account) || !validManagementPassword(body.password)) {
          await audit('denied');
          return error(400);
        }
        if (signupInFlight) {
          await audit('denied');
          return error(403);
        }
        signupInFlight = true;
        try {
          if (await store.hasCredentials()) {
            closeBootstrapGate();
            await audit('denied');
            return error(403);
          }
          const passwordRecord = await hashManagementPassword(body.password);
          if (!bootstrapGateOpen || !openBootstrapConnection || request.signal.aborted) {
            await audit('denied');
            return error(403);
          }
          const writer = await openBootstrapConnection();
          let committed = false;
          try {
            const enrolled = await bootstrapFirstOwner(
              writer,
              body.account,
              passwordRecord,
              requestId,
            );
            if (enrolled.status === 'already_initialized') {
              closeBootstrapGate();
              await audit('denied');
              return error(403);
            }
            if (enrolled.status === 'principal_conflict') {
              await audit('denied');
              return error(403);
            }
            committed = true;
            closeBootstrapGate();
            const result = response(201, { enrolled: true, principalId: enrolled.principalId });
            result.headers.set('set-cookie', cookie('', 0));
            return result;
          } finally {
            if (committed) await writer.close().catch(() => {});
            else await writer.close();
          }
        } finally {
          signupInFlight = false;
        }
      }
      if (operation === 'login') {
        if (!found || found.session.account) {
          await audit('denied');
          return error(401);
        }
        // Consume before asynchronous parsing, hashing or SQL; concurrent replay cannot log in.
        sessions.delete(found.key);
        const body = await json(request);
        if (
          Object.keys(body).some((k) => !['csrf', 'account', 'password'].includes(k)) ||
          body.csrf !== found.session.csrf ||
          typeof body.account !== 'string' ||
          !validManagementAccount(body.account) ||
          typeof body.password !== 'string'
        ) {
          await audit('denied');
          return error(401);
        }
        if (!throttle(body.account)) {
          await audit('throttled');
          return error(429);
        }
        const credential = await store.credential(body.account);
        const verified = await verifyManagementPassword(body.password, credential?.passwordRecord);
        if (!verified || !credential?.enabled) {
          await audit('denied');
          return error(401);
        }
        const candidate: Session = {
          account: credential.account,
          principalId: credential.principalId,
          revision: credential.revision,
          passwordFingerprint: digest(credential.passwordRecord),
          csrf: token(),
          birth: now(),
          monoBirth: monotonic(),
          wall: now(),
          mono: monotonic(),
        };
        if (!(await fresh(candidate))) {
          await audit('denied');
          return error(401);
        }
        await audit('allowed', credential.principalId);
        sweep();
        if (
          request.signal.aborted ||
          !alive(found.session) ||
          !alive(candidate) ||
          sessions.size >= capacity
        )
          return error(503);
        const raw = token();
        const key = digest(raw);
        sessions.set(key, candidate);
        const result = response(200, { principalId: credential.principalId, csrf: candidate.csrf });
        result.headers.set('set-cookie', cookie(raw, absoluteMs / 1000));
        return protect(
          result,
          () => !request.signal.aborted && sessions.get(key) === candidate && alive(candidate),
        );
      }
      if (!found?.session.account) {
        await audit('denied');
        return error(401);
      }
      if (operation === 'logout') {
        const body = await json(request);
        if (Object.keys(body).some((k) => k !== 'csrf') || body.csrf !== found.session.csrf) {
          await audit('denied');
          return error(403);
        }
        sessions.delete(found.key);
        await audit('allowed', found.session.principalId ?? null);
        const result = response(200, { signedOut: true });
        result.headers.set('set-cookie', cookie('', 0));
        return result;
      }
      const policy = await fresh(found.session);
      if (!policy) {
        sessions.delete(found.key);
        await audit('denied');
        return error(401);
      }
      let data: unknown = {
        principalId: found.session.principalId,
        ...(operation === 'session' ? { csrf: found.session.csrf } : {}),
      };
      if (operation === 'models') {
        const models = await catalog.listPublishedModels();
        data = {
          object: 'list',
          data: models
            .filter(
              (model) =>
                model.enabled &&
                model.routes.some(
                  (route) =>
                    authorizeCandidates({
                      principalActive: true,
                      modelAlias: model.alias,
                      routeKind: route.kind,
                      candidates: route.candidates,
                      statements: policy.statements,
                    }).candidates.length > 0,
                ),
            )
            .map((model) => ({
              id: model.alias,
              object: 'model',
              created: model.created,
              owned_by: 'opengranter',
            })),
        };
      }
      await audit('allowed', found.session.principalId ?? null, policy.policyVersions);
      if (
        request.signal.aborted ||
        sessions.get(found.key) !== found.session ||
        !alive(found.session)
      )
        return error(401);
      found.session.wall = now();
      found.session.mono = monotonic();
      const { key, session } = found;
      return protect(
        response(200, data),
        () => !request.signal.aborted && sessions.get(key) === session && alive(session),
      );
    } catch {
      // Fixed errors never include passwords, SQL, hashes, headers or private bodies.
      try {
        await audit('unavailable');
      } catch {
        /* Audit failure always denies. */
      }
      return error(503);
    } finally {
      activeRequests--;
    }
  };
  return Object.assign(handle, {
    canCommit: (result: Response) => commitGuards.get(result)?.() ?? true,
  });
}
