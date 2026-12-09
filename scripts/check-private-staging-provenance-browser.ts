/** Explicit inert loopback protocol probe; NOT BFF/issuer/TLS login acceptance. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createPrivateStagingBrowserHandler } from '../src/gateway/private-staging-browser-http.ts';
import { stagingReadProvenance } from '../src/gateway/private-staging-provenance.ts';

async function until<T>(read: () => Promise<T>, accept: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (accept(value)) return value;
    await delay(50);
  }
  throw Error('Browser acceptance condition timed out');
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
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: unknown;
      };
      if (message.id === undefined) return;
      const callback = this.pending.get(message.id);
      if (!callback) return;
      clearTimeout(callback.timer);
      this.pending.delete(message.id);
      if (message.error) callback.reject(Error('CDP command failed'));
      else callback.resolve(message.result ?? {});
    });
    socket.addEventListener('close', () => this.close());
  }
  static async connect(url: string) {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.close();
        reject(Error('CDP connection timeout'));
      }, 15_000);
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
          reject(Error('CDP unavailable'));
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
        reject(Error('CDP command timeout'));
      }, 15_000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression: string) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw Error('Browser evaluation failed');
    return (result.result as { value?: unknown } | undefined)?.value;
  }
  close() {
    for (const callback of this.pending.values()) {
      clearTimeout(callback.timer);
      callback.reject(Error('CDP closed'));
    }
    this.pending.clear();
    this.socket.close();
  }
}

const executable = process.env.CHROMIUM_PATH;
if (!executable) throw new Error('Set CHROMIUM_PATH to a local Chromium executable');
const profile = await mkdtemp(join(tmpdir(), 'og-staging-provenance-'));
let browser: ReturnType<typeof spawn> | undefined;
let cdp: Cdp | undefined;
let origin = '';
type Observation = {
  method: string;
  site: string | null;
  mode: string | null;
  dest: string | null;
  origin: 'absent' | 'null' | 'exact' | 'other';
  referrer: 'absent' | 'origin-only' | 'other';
  acceptedRead: boolean;
};
const observations: Observation[] = [];
const modules: { site: string | undefined; mode: string | undefined; dest: string | undefined }[] =
  [];
let redirectOrigin = '';
let redirects = 0;
let unrelated = 0;
let issuerCsp = '';
const deliveries: { method: string; emptyBody: boolean; referrer: string }[] = [];
const receiver = createServer((incoming, outgoing) => {
  let bytes = 0;
  incoming.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
  });
  incoming.on('end', () => {
    if (incoming.url === '/unrelated') unrelated++;
    else if (incoming.url === '/landing') {
      redirects++;
      deliveries.push({
        method: incoming.method ?? '',
        emptyBody: bytes === 0,
        referrer:
          incoming.headers.referer === undefined
            ? 'absent'
            : incoming.headers.referer === `${origin}/`
              ? 'origin-only'
              : 'other',
      });
    }
  });
  outgoing.setHeader('cache-control', 'no-store');
  outgoing.setHeader('referrer-policy', 'no-referrer');
  outgoing.end('Inert redirect receiver');
});
const server = createServer((incoming, outgoing) => {
  const path = new URL(incoming.url ?? '/', origin || 'http://localhost').pathname;
  outgoing.setHeader('cache-control', 'no-store');
  outgoing.setHeader('x-content-type-options', 'nosniff');
  outgoing.setHeader('referrer-policy', 'no-referrer');
  if (path === '/capture') {
    const headers = new Headers();
    for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
      const name = incoming.rawHeaders[i];
      const value = incoming.rawHeaders[i + 1];
      if (name && value !== undefined) headers.append(name, value);
    }
    const sentOrigin = headers.get('origin');
    const referrer = headers.get('referer');
    observations.push({
      method: incoming.method ?? '',
      site: headers.get('sec-fetch-site'),
      mode: headers.get('sec-fetch-mode'),
      dest: headers.get('sec-fetch-dest'),
      origin:
        sentOrigin === null
          ? 'absent'
          : sentOrigin === 'null'
            ? 'null'
            : sentOrigin === origin
              ? 'exact'
              : 'other',
      referrer: referrer === null ? 'absent' : referrer === `${origin}/` ? 'origin-only' : 'other',
      acceptedRead: incoming.method === 'GET' && stagingReadProvenance(headers, origin),
    });
    incoming.resume();
    outgoing.statusCode = incoming.method === 'POST' ? 204 : 200;
    outgoing.setHeader('content-type', 'application/json');
    outgoing.end(incoming.method === 'POST' ? undefined : '{}');
    return;
  }
  if (path === '/probe.js') {
    modules.push({
      site: incoming.headers['sec-fetch-site'] as string | undefined,
      mode: incoming.headers['sec-fetch-mode'] as string | undefined,
      dest: incoming.headers['sec-fetch-dest'] as string | undefined,
    });
    outgoing.setHeader('content-type', 'text/javascript');
    outgoing.end(`window.probeRead = () => fetch('/capture',{method:'GET',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','X-OG-Staging-Read':'1'}}).then(r=>r.status);
      window.probePost = () => fetch('/capture',{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',body:''}).then(r=>r.status);
      window.probeReady=true;`);
    return;
  }
  if (path === '/redirect') {
    incoming.resume();
    outgoing.statusCode = 303;
    outgoing.setHeader(
      'location',
      new URL(incoming.url ?? '/', origin).searchParams.has('unrelated')
        ? redirectOrigin.replace('127.0.0.1', 'localhost') + '/unrelated'
        : `${redirectOrigin}/landing`,
    );
    outgoing.end();
    return;
  }
  if (path === '/probe') {
    const policy = new URL(incoming.url ?? '/', origin).searchParams.get('policy');
    if (policy !== 'strict-origin' && policy !== 'no-referrer') {
      outgoing.statusCode = 404;
      outgoing.end();
      return;
    }
    outgoing.setHeader('referrer-policy', policy);
    outgoing.setHeader('content-type', 'text/html');
    outgoing.setHeader(
      'content-security-policy',
      new URL(incoming.url ?? '/', origin).searchParams.get('forms') === 'issuer'
        ? issuerCsp
        : "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    outgoing.end(
      '<!doctype html><title>Inert provenance probe</title><form method="post" action="/capture"><button type="submit">Submit empty probe</button></form><script type="module" src="/probe.js"></script>',
    );
    return;
  }
  outgoing.statusCode = 404;
  outgoing.end();
});
try {
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  const receiverAddress = receiver.address();
  assert.ok(receiverAddress && typeof receiverAddress !== 'string');
  redirectOrigin = `http://127.0.0.1:${receiverAddress.port}`;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://localhost:${address.port}`;
  // Test the production document policy's source list with inert HTTP loopback
  // origins only. This deliberate fixture substitution is NOT HTTPS acceptance.
  const document = await createPrivateStagingBrowserHandler({
    origin: 'https://private-bff.example',
    issuerOrigin: 'https://private-issuer.example',
    javascript: 'export {};',
    application: async () => new Response(null, { status: 404 }),
  })(
    new Request('https://private-bff.example/management/staging', {
      headers: {
        host: 'private-bff.example',
        'sec-fetch-site': 'none',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    }),
  );
  assert.equal(document.status, 200);
  issuerCsp = document.headers
    .get('content-security-policy')!
    .replace('https://private-issuer.example', redirectOrigin);
  browser = spawn(
    executable,
    [
      '--headless',
      '--disable-component-update',
      '--disable-sync',
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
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
      if (failed || browser?.exitCode !== null) throw new Error('Chromium launch failed');
      return readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    },
    (value) => value.includes('\n'),
  );
  const debugPort = Number(portText.split('\n')[0]);
  assert.ok(Number.isInteger(debugPort) && debugPort > 0);
  const targets = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const target = targets.find((item) => item.type === 'page');
  assert.ok(target);
  cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  const version = await cdp.send('Browser.getVersion');
  console.log(JSON.stringify({ probeBrowser: version.product, scope: 'inert HTTP loopback only' }));
  await cdp.send('Page.enable');
  for (const policy of ['no-referrer', 'strict-origin']) {
    await cdp.send('Page.navigate', { url: `${origin}/probe?policy=${policy}` });
    await until(
      () =>
        cdp!
          .evaluate(
            `window.probeReady === true && location.search === ${JSON.stringify(`?policy=${policy}`)}`,
          )
          .catch(() => false),
      (value) => value === true,
    );
    assert.deepEqual(modules.at(-1), { site: 'same-origin', mode: 'cors', dest: 'script' });
    const beforeRead = observations.length;
    assert.equal(await cdp.evaluate('window.probeRead()'), 200);
    const read = observations[beforeRead];
    assert.ok(read);
    assert.deepEqual(
      [read.site, read.mode, read.dest, read.origin, read.acceptedRead],
      ['same-origin', 'same-origin', 'empty', 'absent', true],
    );
    const beforePost = observations.length;
    assert.equal(await cdp.evaluate('window.probePost()'), 204);
    const post = observations[beforePost];
    assert.ok(post);
    assert.deepEqual([post.site, post.mode, post.dest], ['same-origin', 'same-origin', 'empty']);
    // Baseline Origin is observed rather than invented from a spec prediction;
    // the approved document-policy path must actually supply exact Origin.
    if (policy === 'strict-origin') assert.equal(post.origin, 'exact');
    const beforeNative = observations.length;
    await cdp.evaluate('document.querySelector("form").requestSubmit(); true');
    await until(
      async () => observations.length,
      (value) => value > beforeNative,
    );
    const native = observations[beforeNative];
    assert.ok(native);
    assert.deepEqual(
      [native.site, native.mode, native.dest],
      ['same-origin', 'navigate', 'document'],
    );
    assert.equal(native.origin, policy === 'strict-origin' ? 'exact' : 'null');
    assert.equal(native.referrer, policy === 'no-referrer' ? 'absent' : 'origin-only');
  }
  await cdp.evaluate(
    `window.formBlocked=false; document.addEventListener('securitypolicyviolation',event=>{if(event.effectiveDirective==='form-action')window.formBlocked=true;}); document.querySelector('form').action='/redirect'; document.querySelector('form').requestSubmit(); true`,
  );
  await until(
    async () =>
      redirects > 0 || (await cdp!.evaluate('window.formBlocked === true').catch(() => false)),
    (value) => value === true,
  );
  const redirect =
    redirects > 0 ? 'followed-cross-origin-303' : 'blocked-by-unchanged-form-action-self';
  assert.equal(redirect, 'blocked-by-unchanged-form-action-self');
  const expandedPage = `${origin}/probe?policy=strict-origin&forms=issuer`;
  async function expandedDocument() {
    await cdp!.send('Page.navigate', { url: expandedPage });
    await until(
      () =>
        cdp!
          .evaluate(
            `window.probeReady === true && location.href === ${JSON.stringify(expandedPage)}`,
          )
          .catch(() => false),
      (value) => value === true,
    );
  }
  await expandedDocument();
  await cdp.evaluate(
    `document.querySelector('form').action='/redirect'; const input=document.createElement('input'); input.name='csrf'; input.value='inert-csrf-sentinel'; document.querySelector('form').append(input); document.querySelector('form').requestSubmit(); true`,
  );
  await until(
    async () => redirects,
    (value) => value === 1,
  );
  // The fixed 303 retains no-referrer; it suppresses Referer on the issuer GET.
  assert.deepEqual(deliveries, [{ method: 'GET', emptyBody: true, referrer: 'absent' }]);
  await expandedDocument();
  await cdp.evaluate(
    `window.formBlocked=false; document.addEventListener('securitypolicyviolation',event=>{if(event.effectiveDirective==='form-action')window.formBlocked=true;}); document.querySelector('form').action='/redirect?unrelated=1'; document.querySelector('form').requestSubmit(); true`,
  );
  await until(
    () => cdp!.evaluate('window.formBlocked === true'),
    (value) => value === true,
  );
  assert.equal(unrelated, 0);
  assert.equal(redirects, 1);
  console.log(
    JSON.stringify({
      result: 'PASS inert loopback native provenance',
      browser: version.product,
      observations,
      modules,
      redirect,
      issuerFormException: {
        allowedRedirect: 'GET-empty-body-no-referrer',
        unrelatedRedirect: 'CSP-blocked-zero-deliveries',
      },
      limits:
        'HTTP potentially-trustworthy loopback source-list substitution only; no TLS, BFF session, actual issuer, code/token, effective ingress or deployment acceptance',
    }),
  );
} finally {
  if (cdp) {
    await cdp.send('Browser.close').catch(() => {});
    cdp.close();
  }
  if (browser && browser.exitCode === null) {
    browser.kill();
    await Promise.race([once(browser, 'exit'), delay(5000)]);
  }
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  receiver.closeAllConnections();
  if (receiver.listening) await new Promise<void>((resolve) => receiver.close(() => resolve()));
  if (!browser || browser.exitCode !== null) await rm(profile, { recursive: true, force: true });
}
