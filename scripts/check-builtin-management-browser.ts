/** Explicit disposable native-browser regression; never connect to a real service/store. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { type Server, request as upstreamRequest } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { createBuiltinManagementHandler } from '../src/gateway/builtin-management-http.ts';
import { createBuiltinManagementServer } from '../src/gateway/builtin-management-server.ts';
import { hashManagementPassword } from '../src/identity/builtin-management-password.ts';
import { createBuiltinManagementStore } from '../src/identity/postgres-builtin-management.ts';
import { managementBrowserResponse } from '../src/management/builtin-management-browser.ts';
import type { PostgresConnection } from '../src/storage/postgres-connection.ts';
import type { MigrationTransaction } from '../src/storage/postgres-migrations.ts';

async function until<T>(read: () => Promise<T>, accept: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const value = await read();
    if (accept(value)) return value;
    await delay(50);
  }
  throw new Error('Native browser condition timed out');
}

class Cdp {
  private id = 0;
  private pending = new Map<
    number,
    {
      resolve: (value: Record<string, unknown>) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private socket: WebSocket;
  readonly consoleErrors: string[] = [];
  readonly pageExceptions: string[] = [];
  allowExpected404 = false;

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data)) as {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        result?: Record<string, unknown>;
        error?: unknown;
      };
      if (data.id === undefined) {
        if (data.method === 'Runtime.consoleAPICalled') {
          const type = String(data.params?.type ?? '');
          if (type === 'error') {
            const args = Array.isArray(data.params?.args) ? data.params.args : [];
            const text = args
              .map((arg) => {
                const row = arg as { value?: unknown; description?: string };
                return row.description ?? String(row.value ?? '');
              })
              .join(' ');
            this.consoleErrors.push(text);
          }
        } else if (data.method === 'Runtime.exceptionThrown') {
          const details = data.params?.exceptionDetails as { text?: string } | undefined;
          this.pageExceptions.push(details?.text ?? 'Uncaught exception');
        } else if (data.method === 'Log.entryAdded') {
          const entry = data.params?.entry as { level?: string; text?: string } | undefined;
          if (entry?.level === 'error') {
            const text = entry.text ?? 'Browser log error';
            // Expected unauthenticated 401/403 API checks (and explicit negative 404 probes) produce resource logs in Chrome.
            const ignored =
              text.includes('status of 401') ||
              text.includes('status of 403') ||
              (this.allowExpected404 && text.includes('status of 404'));
            if (!ignored) this.consoleErrors.push(text);
          }
        }
        return;
      }
      const callback = this.pending.get(data.id);
      if (!callback) return;
      clearTimeout(callback.timer);
      this.pending.delete(data.id);
      if (data.error) callback.reject(new Error('CDP command failed'));
      else callback.resolve(data.result ?? {});
    });
  }

  static async connect(url: string) {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('CDP connection timeout'));
      }, 15000);
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connection unavailable'));
        },
        { once: true },
      );
    });
    return new Cdp(socket);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('CDP command timeout'));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression: string): Promise<unknown> {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error('Native browser evaluation failed');
    return (result.result as { value?: unknown } | undefined)?.value;
  }

  async screenshot(path: string): Promise<void> {
    const result = await this.send('Page.captureScreenshot', { format: 'png' });
    const data = result.data;
    assert.equal(typeof data, 'string', 'Screenshot capture must return base64 PNG data');
    await writeFile(path, Buffer.from(data as string, 'base64'));
  }

  close() {
    for (const callback of this.pending.values()) {
      clearTimeout(callback.timer);
      callback.reject(new Error('CDP closed'));
    }
    this.pending.clear();
    this.socket.close();
  }
}

interface ObservedRequest {
  readonly path: string;
  readonly destination: string | undefined;
  readonly status: number;
  readonly exactOrigin: boolean;
}

async function migratePGlite(db: PGlite) {
  for (const file of [
    '004_iam_snapshots.sql',
    '005_model_catalog.sql',
    '006_optional_managed_jev.sql',
    '010_model_discovery_metadata.sql',
    '018_builtin_management.sql',
  ])
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
}

async function launchTlsStack(
  cert: Buffer,
  key: Buffer,
  createHandler: (origin: string) => ReturnType<typeof createBuiltinManagementHandler>,
) {
  let upstreamPort = 0;
  let origin = '';
  const observed: ObservedRequest[] = [];
  const tls = createTlsServer({ key, cert });
  tls.on('request', (incoming, outgoing) => {
    const upstream = upstreamRequest(
      {
        hostname: '127.0.0.1',
        port: upstreamPort,
        path: incoming.url,
        method: incoming.method,
        headers: incoming.headers,
      },
      (response) => {
        if (incoming.url?.startsWith('/management'))
          observed.push({
            path: incoming.url,
            destination: incoming.headers['sec-fetch-dest'] as string | undefined,
            status: response.statusCode ?? 0,
            exactOrigin: incoming.headers.origin === origin,
          });
        outgoing.writeHead(response.statusCode ?? 503, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on('error', () => {
      outgoing.writeHead(503);
      outgoing.end();
    });
    incoming.pipe(upstream);
  });
  tls.listen(0, '127.0.0.1');
  await once(tls, 'listening');
  const address = tls.address();
  assert.ok(address && typeof address === 'object');
  origin = `https://127.0.0.1:${address.port}`;

  const handle = createHandler(origin);
  const application: Server = createBuiltinManagementServer(
    origin,
    async (request) => managementBrowserResponse(request, origin) ?? (await handle(request)),
    handle.canCommit,
  );
  application.listen(0, '127.0.0.1');
  await once(application, 'listening');
  const bound = application.address();
  assert.ok(bound && typeof bound === 'object');
  upstreamPort = bound.port;

  return {
    origin,
    observed,
    close: async () => {
      for (const server of [application, tls])
        if (server.listening) {
          server.closeAllConnections();
          await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        }
    },
  };
}

const executable = process.env.CHROMIUM_PATH;
if (!executable) throw new Error('Set CHROMIUM_PATH to a local native Chromium executable');
const screenshotDir = process.env.SCREENSHOT_DIR;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

const directory = await mkdtemp(join(tmpdir(), 'og-builtin-native-'));
const defaultDb = new PGlite();
const bootstrapDb = new PGlite();
let browser: ChildProcess | undefined;
let cdp: Cdp | undefined;
let defaultStack: Awaited<ReturnType<typeof launchTlsStack>> | undefined;
let bootstrapStack: Awaited<ReturnType<typeof launchTlsStack>> | undefined;

try {
  const certPath = join(directory, 'synthetic-cert.pem');
  const keyPath = join(directory, 'synthetic-key.pem');
  const generated = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      keyPath,
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );
  assert.equal(generated.status, 0, 'Disposable loopback certificate generation must succeed');
  const cert = await readFile(certPath);
  const key = await readFile(keyPath);

  // Stack 1: Default disabled-by-default mode (100% identical to #1130)
  await migratePGlite(defaultDb);
  await defaultDb.exec("INSERT INTO iam_principals VALUES ('synthetic-native-human','human',true)");
  const defaultClient = {
    query: (sql: string, params: readonly unknown[]) => defaultDb.query(sql, [...params]),
  };
  const defaultPassword = 'synthetic native browser password';
  await createBuiltinManagementStore(defaultClient).enroll(
    'synthetic.native',
    'synthetic-native-human',
    await hashManagementPassword(defaultPassword),
    'native-fixture',
  );
  defaultStack = await launchTlsStack(cert, key, (origin) =>
    createBuiltinManagementHandler({ client: defaultClient, origin }),
  );

  // Stack 2: Temporary enabled 0-account bootstrap mode (THE-180)
  await migratePGlite(bootstrapDb);
  const bootstrapClient = {
    query: (sql: string, params: readonly unknown[]) => bootstrapDb.query(sql, [...params]),
  };
  const bootstrapToken = 'synthetic-chrome-bootstrap-token-32-bytes-minimum-01';
  const openBootstrapConnection = (): PostgresConnection => ({
    query: (sql, params) => bootstrapDb.query(sql, [...params]),
    transaction: <T>(callback: (tx: MigrationTransaction) => Promise<T>) =>
      bootstrapDb.transaction((tx) =>
        callback({
          query: (sql: string, params: readonly unknown[] = []) => tx.query(sql, [...params]),
          exec: (sql: string) => tx.query(sql),
        }),
      ),
    close: async () => {},
  });
  bootstrapStack = await launchTlsStack(cert, key, (origin) =>
    createBuiltinManagementHandler({
      client: bootstrapClient,
      origin,
      bootstrapSignup: {
        tokenSha256: createHash('sha256').update(bootstrapToken, 'utf8').digest(),
        openBootstrapConnection,
      },
    }),
  );

  browser = spawn(
    executable,
    [
      '--headless=new',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--ignore-certificate-errors',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      `--user-data-dir=${directory}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let failed = false;
  browser.once('error', () => {
    failed = true;
  });
  const portText = await until(
    async () => {
      if (failed || browser?.exitCode !== null || browser?.signalCode !== null)
        throw new Error('Native browser launch failed');
      return readFile(join(directory, 'DevToolsActivePort'), 'utf8').catch(() => '');
    },
    (value) => value.includes('\n'),
  );
  const debugPort = Number(portText.split('\n')[0]);
  assert.ok(Number.isInteger(debugPort) && debugPort > 0);
  const version = (await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json()) as {
    Browser: string;
  };
  const targets = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const target = targets.find((value) => value.type === 'page');
  assert.ok(target);
  cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__ogCspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__ogCspViolations.push({
          violatedDirective: event.violatedDirective,
          effectiveDirective: event.effectiveDirective,
          blockedURI: event.blockedURI,
        });
      });
    `,
  });

  const active = cdp;
  const waitCondition = (expr: string) =>
    until(
      async () => Boolean(await active.evaluate(expr)),
      (value) => value === true,
    );

  // =========================================================================
  // PART 1: Default disabled mode verification (100% identical to #1130)
  // =========================================================================
  await cdp.send('Page.navigate', { url: `${defaultStack.origin}/management` });
  await waitCondition(
    "document.querySelector('#login-view') && !document.querySelector('#login-view').classList.contains('is-hidden') && document.querySelector('#auth-tabs')?.getAttribute('data-active') === 'standard' && document.querySelector('#sso-status-badge')?.textContent === 'Not configured'",
  );
  await until(
    async () =>
      defaultStack?.observed.some(
        (r) => r.path === '/management/auth/bootstrap' && r.status === 200,
      ) ?? false,
    (ok) => ok,
  );
  await delay(500);

  // Bootstrap signup UI must be completely hidden when disabled by default
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#bootstrap-banner').classList.contains('is-hidden')",
    ),
    true,
  );
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#bootstrap-signup-form').classList.contains('is-hidden')",
    ),
    true,
  );
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#standard-login-form').classList.contains('is-hidden')",
    ),
    false,
  );

  // POST /management/auth/signup fails closed with 404 when disabled
  cdp.allowExpected404 = true;
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/signup',{method:'POST',mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json','content-type':'application/json'},body:JSON.stringify({account:'owner.nope',password:'synthetic disabled password',bootstrapToken:'synthetic-token-0123456789012345678901',csrf:'x'})}).then(r=>r.status)",
    ),
    404,
  );
  cdp.allowExpected404 = false;

  // Verify Standard login -> session -> models -> SSO seam 403 -> logout in default mode
  await cdp.evaluate("document.querySelector('#tab-sso').click()");
  await waitCondition(
    "document.querySelector('#auth-tabs').getAttribute('data-active') === 'sso' && !document.querySelector('#panel-sso').classList.contains('is-hidden')",
  );
  assert.equal(await cdp.evaluate("document.querySelector('#sso-continue-btn').disabled"), true);
  await cdp.evaluate("document.querySelector('#tab-standard').click()");
  await waitCondition(
    "document.querySelector('#auth-tabs').getAttribute('data-active') === 'standard'",
  );
  await cdp.evaluate(
    `document.querySelector('#account-input').value='synthetic.native';document.querySelector('#password-input').value=${JSON.stringify(defaultPassword)};document.querySelector('#signin-btn').click()`,
  );
  await waitCondition(
    "!document.querySelector('#session-view').classList.contains('is-hidden') && document.querySelector('#principal-name').textContent === 'synthetic-native-human'",
  );
  for (const ssoPath of [
    '/management/auth/sso/login',
    '/management/auth/sso/callback',
    '/management/auth/sso/cancel',
  ]) {
    assert.equal(
      await cdp.evaluate(
        `fetch(${JSON.stringify(ssoPath)},{mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json'}}).then(r=>r.status)`,
      ),
      403,
    );
  }
  await cdp.evaluate("document.querySelector('#signout-btn').click()");
  await waitCondition(
    "document.querySelector('#session-view').classList.contains('is-hidden') && !document.querySelector('#login-view').classList.contains('is-hidden')",
  );
  const defaultCspViolations = (await cdp.evaluate('window.__ogCspViolations')) as unknown[];
  assert.deepEqual(defaultCspViolations, [], 'Zero CSP violations allowed in default mode');

  // =========================================================================
  // PART 2: Temporary enabled 0-account bootstrap mode (THE-180)
  // =========================================================================
  await cdp.send('Page.navigate', { url: `${bootstrapStack.origin}/management` });
  await waitCondition(
    "document.querySelector('#login-view') && !document.querySelector('#login-view').classList.contains('is-hidden') && !document.querySelector('#bootstrap-banner').classList.contains('is-hidden')",
  );
  await delay(700);
  assert.equal(
    await cdp.evaluate("document.querySelector('#open-signup-btn').textContent.trim()"),
    'Initial Owner Setup',
  );
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#bootstrap-signup-form').classList.contains('is-hidden')",
    ),
    true,
  );
  if (screenshotDir) {
    await cdp.screenshot(join(screenshotDir, '01-bootstrap-enabled-toggle.png'));
  }

  // Open the one-time setup form
  await cdp.evaluate("document.querySelector('#open-signup-btn').click()");
  await waitCondition(
    "!document.querySelector('#bootstrap-signup-form').classList.contains('is-hidden') && document.querySelector('#standard-login-form').classList.contains('is-hidden')",
  );
  await delay(300);

  // Verify password visibility toggles work
  assert.equal(
    await cdp.evaluate("document.querySelector('#signup-password-input').type"),
    'password',
  );
  await cdp.evaluate("document.querySelector('#signup-pw-toggle').click()");
  assert.equal(await cdp.evaluate("document.querySelector('#signup-password-input').type"), 'text');
  await cdp.evaluate("document.querySelector('#signup-pw-toggle').click()");
  assert.equal(
    await cdp.evaluate("document.querySelector('#signup-password-input').type"),
    'password',
  );

  if (screenshotDir) {
    await cdp.screenshot(join(screenshotDir, '02-bootstrap-signup-form.png'));
  }

  // Submit wrong token first and confirm error feedback + sensitive inputs cleared in finally
  const ownerPassword = 'synthetic owner bootstrap password 2026';
  await cdp.evaluate(`
    document.querySelector('#signup-account-input').value = 'owner.bootstrap';
    document.querySelector('#signup-password-input').value = ${JSON.stringify(ownerPassword)};
    document.querySelector('#signup-confirm-input').value = ${JSON.stringify(ownerPassword)};
    document.querySelector('#signup-token-input').value = 'wrong-synthetic-bootstrap-token-value-123456';
    document.querySelector('#signup-submit-btn').click();
  `);
  await waitCondition(
    "!document.querySelector('#signup-status').classList.contains('is-empty') && document.querySelector('#signup-status').textContent.includes('Initial owner setup failed')",
  );
  assert.equal(await cdp.evaluate("document.querySelector('#signup-password-input').value"), '');
  assert.equal(await cdp.evaluate("document.querySelector('#signup-confirm-input').value"), '');
  assert.equal(await cdp.evaluate("document.querySelector('#signup-token-input').value"), '');

  // Submit valid first-owner signup
  await cdp.evaluate(`
    document.querySelector('#signup-account-input').value = 'owner.bootstrap';
    document.querySelector('#signup-password-input').value = ${JSON.stringify(ownerPassword)};
    document.querySelector('#signup-confirm-input').value = ${JSON.stringify(ownerPassword)};
    document.querySelector('#signup-token-input').value = ${JSON.stringify(bootstrapToken)};
    document.querySelector('#signup-submit-btn').click();
  `);
  await waitCondition(
    "document.querySelector('#bootstrap-signup-form').classList.contains('is-hidden') && document.querySelector('#bootstrap-banner').classList.contains('is-hidden') && !document.querySelector('#standard-login-form').classList.contains('is-hidden') && document.querySelector('#standard-status').textContent.includes('Bootstrap signup is now disabled')",
  );
  await delay(300);

  // Account prefilled, password empty, signup permanently disabled
  assert.equal(
    await cdp.evaluate("document.querySelector('#account-input').value"),
    'owner.bootstrap',
  );
  assert.equal(await cdp.evaluate("document.querySelector('#password-input').value"), '');
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/bootstrap',{mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json'}}).then(r=>r.json()).then(d=>d.signup.enabled)",
    ),
    false,
  );
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/signup',{method:'POST',mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json','content-type':'application/json'},body:JSON.stringify({account:'owner.second',password:'another synthetic password 123',bootstrapToken:'synthetic-token-0123456789012345678901',csrf:'x'})}).then(r=>r.status)",
    ),
    403,
  );

  if (screenshotDir) {
    await cdp.screenshot(join(screenshotDir, '03-post-signup-disabled-login.png'));
  }

  // Grant a permitted model for the newly enrolled owner and sign in via Standard login
  await bootstrapDb.exec(`
    INSERT INTO catalog_models(alias, created_at_seconds, enabled) VALUES ('synthetic-owner-chat', 1, true);
    INSERT INTO catalog_routes(route_id, alias, kind, version, candidates)
      VALUES ('synthetic-owner-route', 'synthetic-owner-chat', 'managed', 'v1', '[{"id":"synthetic-candidate","kind":"managed","upstreamModelId":"private-upstream","providerId":"openai"}]');
    UPDATE catalog_models SET active_route_id = 'synthetic-owner-route' WHERE alias = 'synthetic-owner-chat';
    INSERT INTO iam_policies VALUES ('synthetic-owner-allow', 'v1', '[{"effect":"Allow","actions":["llm:InvokeModel","llm:UseProvider"],"resources":["model:*","provider:*"]}]');
    INSERT INTO iam_principal_policies VALUES ('human:owner.bootstrap', 'synthetic-owner-allow');
  `);

  await cdp.evaluate(`
    document.querySelector('#password-input').value = ${JSON.stringify(ownerPassword)};
    document.querySelector('#signin-btn').click();
  `);
  await waitCondition(
    "!document.querySelector('#session-view').classList.contains('is-hidden') && document.querySelector('#principal-name').textContent === 'human:owner.bootstrap' && document.querySelector('#models-count-badge').textContent.trim() === '1 Model'",
  );
  await delay(500);
  assert.equal(
    await cdp.evaluate("document.querySelector('#models-list .model-name')?.textContent.trim()"),
    'synthetic-owner-chat',
  );

  if (screenshotDir) {
    await cdp.screenshot(join(screenshotDir, '04-signed-in-owner-session.png'));
  }

  // Sign out and confirm bootstrap UI remains permanently hidden
  await cdp.evaluate("document.querySelector('#signout-btn').click()");
  await waitCondition(
    "document.querySelector('#session-view').classList.contains('is-hidden') && !document.querySelector('#login-view').classList.contains('is-hidden')",
  );
  await delay(250);
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#bootstrap-banner').classList.contains('is-hidden')",
    ),
    true,
  );
  assert.equal(
    await cdp.evaluate(
      "document.querySelector('#bootstrap-signup-form').classList.contains('is-hidden')",
    ),
    true,
  );

  const bootstrapCspViolations = (await cdp.evaluate('window.__ogCspViolations')) as unknown[];
  assert.deepEqual(bootstrapCspViolations, [], 'Zero CSP violations allowed in bootstrap mode');
  assert.deepEqual(cdp.consoleErrors, [], 'Zero browser console errors allowed');
  assert.deepEqual(cdp.pageExceptions, [], 'Zero uncaught page exceptions allowed');

  // Verify static CSS/JS provenance and native fetch destinations across bootstrap flow
  const cssReqs = bootstrapStack.observed.filter((v) => v.path === '/management.css');
  assert.ok(
    cssReqs.length > 0 && cssReqs.every((v) => v.destination === 'style' && v.status === 200),
  );
  const jsReqs = bootstrapStack.observed.filter((v) => v.path === '/management.js');
  assert.ok(
    jsReqs.length > 0 && jsReqs.every((v) => v.destination === 'script' && v.status === 200),
  );
  const signupReqs = bootstrapStack.observed.filter((v) => v.path === '/management/auth/signup');
  assert.ok(signupReqs.some((v) => v.status === 201 && v.exactOrigin && v.destination === 'empty'));
  assert.ok(signupReqs.some((v) => v.status === 401 && v.exactOrigin && v.destination === 'empty'));
  assert.ok(signupReqs.some((v) => v.status === 403 && v.exactOrigin && v.destination === 'empty'));

  console.log(
    JSON.stringify({
      result: 'PASS',
      browser: version.Browser,
      defaultModeVerified: true,
      bootstrapModeVerified: true,
      cspViolations: 0,
      consoleErrors: cdp.consoleErrors.length,
      pageExceptions: cdp.pageExceptions.length,
      screenshots: screenshotDir
        ? [
            join(screenshotDir, '01-bootstrap-enabled-toggle.png'),
            join(screenshotDir, '02-bootstrap-signup-form.png'),
            join(screenshotDir, '03-post-signup-disabled-login.png'),
            join(screenshotDir, '04-signed-in-owner-session.png'),
          ]
        : [],
      scope:
        'isolated synthetic loopback TLS; default disabled mode + temporary 0-account bootstrap mode; native Fetch Metadata; zero CSP/console/page errors; no real services or credentials',
    }),
  );
} catch (error) {
  console.log(
    JSON.stringify({
      result: 'FAIL',
      consoleErrors: cdp?.consoleErrors ?? [],
      pageExceptions: cdp?.pageExceptions ?? [],
    }),
  );
  throw error;
} finally {
  cdp?.close();
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exited = once(browser, 'exit');
    browser.kill('SIGTERM');
    const timer = setTimeout(() => browser?.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timer);
  }
  await defaultStack?.close();
  await bootstrapStack?.close();
  await defaultDb.close();
  await bootstrapDb.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
