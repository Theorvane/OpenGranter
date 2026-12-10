/** Explicit disposable native-browser regression; never connect to a real service/store. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: unknown;
      };
      if (data.id === undefined) return;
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
  close() {
    for (const callback of this.pending.values()) {
      clearTimeout(callback.timer);
      callback.reject(new Error('CDP closed'));
    }
    this.pending.clear();
    this.socket.close();
  }
}
const executable = process.env.CHROMIUM_PATH;
if (!executable) throw new Error('Set CHROMIUM_PATH to a local native Chromium executable');
const directory = await mkdtemp(join(tmpdir(), 'og-builtin-native-'));
const db = new PGlite();
let browser: ChildProcess | undefined;
let cdp: Cdp | undefined;
let application: Server | undefined;
let upstreamPort = 0;
const observed: {
  path: string;
  destination: string | undefined;
  status: number;
  exactOrigin: boolean;
}[] = [];
let origin = '';
const tls = createTlsServer();
try {
  const certificate = join(directory, 'synthetic-cert.pem'),
    key = join(directory, 'synthetic-key.pem');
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
      key,
      '-out',
      certificate,
    ],
    { stdio: 'ignore' },
  );
  assert.equal(generated.status, 0, 'Disposable loopback certificate generation must succeed');
  tls.setSecureContext({ key: await readFile(key), cert: await readFile(certificate) });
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
        if (incoming.url?.startsWith('/management/auth/'))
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
  for (const file of [
    '004_iam_snapshots.sql',
    '005_model_catalog.sql',
    '006_optional_managed_jev.sql',
    '010_model_discovery_metadata.sql',
    '018_builtin_management.sql',
  ])
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  await db.exec("INSERT INTO iam_principals VALUES ('synthetic-native-human','human',true)");
  const client = { query: (sql: string, params: readonly unknown[]) => db.query(sql, [...params]) };
  const password = 'synthetic native browser password';
  await createBuiltinManagementStore(client).enroll(
    'synthetic.native',
    'synthetic-native-human',
    await hashManagementPassword(password),
    'native-fixture',
  );
  const handle = createBuiltinManagementHandler({ client, origin });
  application = createBuiltinManagementServer(
    origin,
    async (request) => managementBrowserResponse(request, origin) ?? (await handle(request)),
    handle.canCommit,
  );
  application.listen(0, '127.0.0.1');
  await once(application, 'listening');
  const bound = application.address();
  assert.ok(bound && typeof bound === 'object');
  upstreamPort = bound.port;
  browser = spawn(
    executable,
    [
      '--headless',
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
  await cdp.send('Page.navigate', { url: `${origin}/management` });
  const active = cdp;
  const waitText = (text: string) =>
    until(
      async () => String(await active.evaluate('document.body.innerText')),
      (value) => value.includes(text),
    );
  await waitText('Sign in with an operator-enrolled account.');
  await cdp.evaluate(
    `document.querySelector('[name=account]').value='synthetic.native';document.querySelector('[name=password]').value=${JSON.stringify(password)};document.querySelector('button[type=submit]').click()`,
  );
  await waitText('Signed in as synthetic-native-human');
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/session',{mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json'}}).then(response=>response.status)",
    ),
    200,
  );
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/session',{mode:'same-origin',credentials:'same-origin',headers:{accept:'application/json'}}).then(response=>response.status)",
    ),
    403,
  );
  assert.equal(
    await cdp.evaluate(
      "fetch('/management/auth/logout',{method:'POST',mode:'same-origin',credentials:'same-origin',headers:{'x-opengranter-management':'1',accept:'application/json','content-type':'application/json'},body:JSON.stringify({csrf:'synthetic-wrong'})}).then(response=>response.status)",
    ),
    403,
  );
  await cdp.evaluate("document.querySelector('#logout').click()");
  await waitText('Sign in with an operator-enrolled account.');
  for (const path of [
    '/management/auth/bootstrap',
    '/management/auth/login',
    '/management/auth/session',
    '/management/auth/logout',
  ]) {
    const requests = observed.filter((value) => value.path === path);
    assert.ok(requests.length > 0, `${path} must be reached by native fetch`);
    assert.ok(requests.every((value) => value.destination === 'empty'));
    assert.ok(requests.some((value) => value.status === 200));
    if (path.endsWith('/login') || path.endsWith('/logout'))
      assert.ok(requests.every((value) => value.exactOrigin));
  }
  console.log(
    JSON.stringify({
      result: 'PASS',
      browser: version.Browser,
      scope:
        'isolated synthetic loopback TLS; unchanged application browser assets; native Fetch Metadata; no real services or credentials',
      observed,
    }),
  );
} catch (error) {
  console.log(JSON.stringify({ result: 'FAIL', observed }));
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
  for (const server of [application, tls])
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  await db.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
