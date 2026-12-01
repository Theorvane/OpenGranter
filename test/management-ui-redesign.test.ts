import assert from 'node:assert/strict';
import test from 'node:test';
import { buildManagementBrowser } from '../scripts/build-management-browser.ts';
import { startManagementPreview } from '../scripts/preview-management.ts';
import { mountManagementBoundaryView } from '../src/management/boundary-view.ts';
import { createManagementBrowserHandler } from '../src/management/browser-http.ts';
import type { CatalogElement } from '../src/management/catalog-view.ts';
import { mountManagementOperations } from '../src/management/operations-app.ts';

class Element implements CatalogElement {
  textContent: string | null = null;
  value = '';
  attributes: Record<string, string> = {};
  children: Element[] = [];
  listeners: Record<string, () => void> = {};
  ownerDocument = { createElement: (tag: string) => new Element(tag) };
  readonly tag: string;
  readonly tagName: string;
  parent: Element | null = null;
  constructor(tag = 'div') {
    this.tag = tag;
    this.tagName = tag.toUpperCase();
  }
  setAttribute(key: string, value: string) {
    this.attributes[key] = value;
  }
  append(...nodes: Element[]) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: Element[]) {
    this.children = [];
    this.textContent = null;
    this.append(...nodes);
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  closest(selector: string): Element | null {
    let cursor: Element | null = this;
    while (cursor) {
      if (cursor.tag === selector.toLowerCase()) return cursor;
      cursor = cursor.parent;
    }
    return null;
  }
  focus() {}
}

const nodes = (root: Element): Element[] => [root, ...root.children.flatMap(nodes)];
const text = (root: Element) =>
  nodes(root)
    .map((n) => n.textContent ?? '')
    .join(' ');
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function click(root: Element, label: string) {
  const node = nodes(root).find((n) => n.tag === 'button' && n.textContent === label);
  assert.ok(node, `Missing button: ${label}`);
  node.listeners.click?.();
  return node;
}
const adapter = () => ({ save: () => 'started' as const, dispose() {} });

test('app.css exposes CSP-safe FreeLLMAPI-informed monochrome tokens and unified component classes', async () => {
  const handle = createManagementBrowserHandler({
    javascript: 'export {};',
    application: async () => new Response('', { status: 404 }),
  });
  const cssRes = await handle(new Request('https://example.test/management/app.css'));
  assert.equal(cssRes.status, 200);
  const csp = cssRes.headers.get('content-security-policy') ?? '';
  assert.ok(csp.includes("style-src 'self'"));
  assert.ok(!csp.includes('unsafe-inline'));
  const css = await cssRes.text();
  for (const token of [
    '--og-bg:',
    '--og-card:',
    '--og-fg:',
    '--og-border:',
    '.og-topbar',
    '.og-page-header',
    '.og-kpi-grid',
    '.og-segmented',
    '.og-filter-grid',
    '.og-empty-card',
    '.og-boundary-card',
    '.og-secret-reveal',
    '.og-cfg-panel',
    'tabular-nums',
  ]) {
    assert.ok(css.includes(token), `Missing stylesheet rule/token: ${token}`);
  }
  assert.doesNotMatch(css, /@import|url\(/);
});

test('operations shell supports Overview landing, per-card 403 resilience, and integrated Models tab', async () => {
  const root = new Element('main');
  const calls: string[] = [];
  const app = mountManagementOperations(
    root,
    async (path) => {
      calls.push(path);
      if (path === '/management/v1/principal') {
        return Response.json({ id: 'human-admin-01', kind: 'human' });
      }
      if (path === '/management/v1/models') {
        return Response.json({
          object: 'list',
          data: [
            {
              id: 'chat/primary',
              object: 'model',
              created: 1735689600,
              owned_by: 'opengranter',
              name: 'Primary Chat',
              description: '',
              context_length: null,
            },
          ],
        });
      }
      if (path === '/management/v1/routing-configurations/read') {
        return Response.json({ publication: { revision: 2, generation: 7 } });
      }
      if (path.startsWith('/management/v1/usage')) {
        // Usage 403 on Overview must NOT lock out the entire shell!
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 404 });
    },
    adapter,
    { initialView: 'overview' },
  );
  await tick();
  await tick();
  const rendered = text(root);
  assert.match(rendered, /Overview/);
  assert.match(rendered, /human-admin-01/);
  assert.match(rendered, /1 published alias/);
  assert.match(rendered, /Rev 2 · Gen 7/);
  assert.match(rendered, /Runtime readiness: unknown/);
  assert.match(rendered, /Access denied \(HTTP 403\)/);
  assert.doesNotMatch(rendered, /Ready/);
  // Strictly 1 h1 and 0 nested <main>, 0 inline styles
  assert.equal(nodes(root).filter((n) => n.tag === 'h1').length, 1);
  assert.equal(nodes(root).filter((n) => n.tag === 'main').length, 1);
  assert.equal(
    nodes(root).some((n) => 'style' in n.attributes),
    false,
  );

  // Navigate to Models tab inside operations shell
  click(root, 'Models');
  await tick();
  await tick();
  assert.match(text(root), /Models available to your identity/);
  assert.match(text(root), /chat\/primary/);
  assert.match(text(root), /Empty description/);
  assert.equal(nodes(root).filter((n) => n.tag === 'h1').length, 1);
  assert.equal(nodes(root).filter((n) => n.tag === 'main').length, 1);
  app.dispose();
});

test('Overview 401 still fails closed and clears private DOM immediately', async () => {
  const root = new Element('main');
  const app = mountManagementOperations(
    root,
    async () => new Response(null, { status: 401 }),
    adapter,
    { initialView: 'overview' },
  );
  await tick();
  await tick();
  assert.match(text(root), /Sign-in required/);
  assert.equal(nodes(root).filter((n) => n.tag === 'button').length, 0);
  // Boundary inside <main> does not create nested <main>
  assert.equal(nodes(root).filter((n) => n.tag === 'main').length, 1);
  app.dispose();
});

test('boundary view avoids nested <main> inside a <main> ancestor while keeping standalone <main>', () => {
  const insideMainRoot = new Element('main');
  mountManagementBoundaryView(insideMainRoot, 'denied');
  assert.equal(insideMainRoot.children[0]?.tag, 'section');
  assert.ok((insideMainRoot.children[0]?.attributes.class ?? '').includes('og-boundary-card'));

  const standaloneRoot = new Element('div');
  mountManagementBoundaryView(standaloneRoot, 'denied');
  assert.equal(standaloneRoot.children[0]?.tag, 'main');
  assert.ok((standaloneRoot.children[0]?.attributes.class ?? '').includes('og-boundary-card'));
});

test('unified preview server enforces strict CSP, synthetic read-only banner, and 405 on writes/inference', async () => {
  const preview = await startManagementPreview(0);
  try {
    const base = preview.url;
    const htmlRes = await fetch(`${base}/management`);
    assert.equal(htmlRes.status, 200);
    const csp = htmlRes.headers.get('content-security-policy') ?? '';
    assert.equal(
      csp,
      "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    );
    const html = await htmlRes.text();
    assert.doesNotMatch(html, /<style/i);
    assert.match(html, /\/management\/app\.css/);

    const cssRes = await fetch(`${base}/management/app.css`);
    assert.equal(cssRes.status, 200);
    assert.match(await cssRes.text(), /--og-bg:/);

    const jsRes = await fetch(`${base}/management/app.js`);
    assert.equal(jsRes.status, 200);
    const js = await jsRes.text();
    assert.match(js, /PREVIEW · SAMPLE DATA · INFERENCE DISABLED/);
    assert.doesNotMatch(js, /localStorage|sessionStorage/);

    // Read-only synthetic endpoints work
    const modelsRes = await fetch(`${base}/management/v1/models`);
    assert.equal(modelsRes.status, 200);
    const principalRes = await fetch(`${base}/management/v1/principal`);
    assert.equal(principalRes.status, 200);

    // All mutations & inference MUST return 405
    for (const [method, path] of [
      ['POST', '/v1/chat/completions'],
      ['POST', '/management/v1/proxy-tokens'],
      ['POST', '/management/v1/proxy-tokens/revoke'],
      ['POST', '/management/v1/routing-configurations/create'],
      ['POST', '/management/v1/routing-configurations/publish'],
    ] as const) {
      const blocked = await fetch(`${base}${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      assert.equal(blocked.status, 405, `Expected 405 for ${method} ${path}`);
    }
  } finally {
    await preview.close();
  }
});

test('redesigned operations-app builds cleanly within strict browser-only bundle boundary', async () => {
  const js = await buildManagementBrowser({
    root: process.cwd(),
    entry: 'src/management/operations-app.ts',
  });
  assert.match(js, /mountManagementOperations/);
  assert.doesNotMatch(js, /process\.env|node:|localStorage|sessionStorage/);
});
