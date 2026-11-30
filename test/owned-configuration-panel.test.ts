import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogRequest } from '../src/management/catalog-client.ts';
import { mountSessionManagementOperations } from '../src/management/operations-session.ts';
import { mountOwnedConfigurationPanel } from '../src/management/owned-configuration-panel.ts';
import { tick } from './account-token-dom-fixture.ts';
import { Element, nodes, text } from './canonical-catalog-dom-fixture.ts';

const publication = { revision: 2, generation: 7 };
const configuration = {
  schemaVersion: 1,
  providers: [
    {
      id: 'direct',
      kind: 'openai',
      origin: 'https://api.openai.com',
      credentialRef: 'fixture-private-reference',
    },
    {
      id: 'router',
      kind: 'openrouter',
      origin: 'https://openrouter.ai',
      credentialRef: 'fixture-other-reference',
    },
  ],
  routes: [
    {
      id: 'route',
      alias: 'chat',
      strategy: 'administrator-priority',
      candidates: [
        {
          id: 'z',
          transportProviderId: 'direct',
          providerId: 'direct',
          upstreamModelId: 'model',
          providerSlug: null,
          priority: 10,
        },
        {
          id: 'b',
          transportProviderId: 'router',
          providerId: 'final',
          upstreamModelId: 'vendor/model',
          providerSlug: 'vendor',
          priority: -2,
        },
        {
          id: 'a',
          transportProviderId: 'direct',
          providerId: 'direct',
          upstreamModelId: 'other',
          providerSlug: null,
          priority: -2,
        },
      ],
      research: { enabled: false, environment: 'research', sharePrompt: false },
    },
  ],
};
function button(root: Element, label: string) {
  const node = nodes(root).find((n) => n.tag === 'button' && n.textContent === label);
  assert.ok(node, `Missing ${label}: ${text(root)}`);
  return node;
}
function input(root: Element, value: string) {
  const node = nodes(root).find((n) => n.tag === 'input');
  assert.ok(node);
  node.value = value;
}
function saved(extra = {}) {
  return Response.json({ publication, configuration, provenance: null, ...extra });
}
async function loaded(request?: CatalogRequest) {
  const calls: Array<{ path: string; body: unknown }> = [];
  const root = new Element();
  const panel = mountOwnedConfigurationPanel(
    root,
    request ??
      (async (path, init) => {
        const body: unknown = JSON.parse(String(init.body));
        calls.push({ path, body });
        assert.equal(init.method, 'POST');
        assert.equal(init.cache, 'no-store');
        assert.equal(init.redirect, 'error');
        return (body as { revision: unknown }).revision === null
          ? Response.json({ publication })
          : saved();
      }),
  );
  await tick();
  return { root, panel, calls };
}
async function select(root: Element, revision = '1') {
  input(root, revision);
  button(root, 'Read saved revision').listeners.click?.();
  await tick();
}

test('session expiry after publication review prevents detached confirmation from reaching HTTP', async () => {
  const root = new Element();
  let now = 1000;
  let calls = 0;
  const app = mountSessionManagementOperations(
    root,
    () => ({ save: () => 'started', dispose() {} }),
    { now: () => now, schedule: () => () => {} },
  );
  app.authorize({
    expiresAt: 2000,
    request: async (path, init) => {
      calls++;
      if (!path.includes('routing-configurations'))
        return Response.json({ object: 'list', data: [], has_more: false, next_cursor: null });
      return JSON.parse(String(init.body)).revision === null
        ? Response.json({ publication })
        : saved();
    },
  });
  await tick();
  button(root, 'Routing configuration').listeners.click?.();
  await tick();
  await select(root);
  button(root, 'Review publication or rollback').listeners.click?.();
  const confirm = button(root, 'Confirm publication');
  const before = calls;
  now = 2000;
  confirm.listeners.click?.();
  await tick();
  assert.equal(calls, before);
  assert.match(text(root), /expired/i);
  assert.doesNotMatch(text(root), /Saved revision/);
  app.dispose();
});

test('publication and known saved revision render safe ordered destinations and pending prerequisites', async () => {
  const { root, panel, calls } = await loaded();
  assert.match(text(root), /Published revision: 2/);
  assert.match(text(root), /First registration pending/);
  assert.match(text(root), /Runtime readiness: unknown/);
  assert.ok(nodes(root).some((n) => n.attributes.role === 'status' && n.focused));
  await select(root);
  const display = text(root);
  assert.match(display, /Saved revision: 1/);
  assert.match(display, /administrator-priority/);
  assert.match(display, /Jev disabled/);
  assert.ok(display.indexOf('Candidate a') < display.indexOf('Candidate b'));
  assert.ok(display.indexOf('Candidate b') < display.indexOf('Candidate z'));
  assert.doesNotMatch(display, /fixture-private-reference|fixture-other-reference|credentialRef/);
  assert.deepEqual(
    calls.map((c) => c.body),
    [{ revision: null }, { revision: 1 }],
  );
  assert.ok(
    nodes(root).some((n) => n.tag === 'label' && n.children.some((c) => c.tag === 'input')),
  );
  assert.ok(
    nodes(root)
      .filter((n) => n.tag === 'button')
      .every((n) => n.attributes.type === 'button'),
  );
  panel.dispose();
  assert.equal(text(root), '');
});

for (const revision of ['', '0', '-1', '1.5', '1e2', '9007199254740992', ' private '])
  test(`invalid revision ${JSON.stringify(revision)} never sends HTTP`, async () => {
    const { root, panel, calls } = await loaded();
    await select(root, revision);
    assert.equal(calls.length, 1);
    assert.match(text(root), /Enter a positive safe integer revision/);
    assert.ok(
      nodes(root).some((n) => n.attributes.role === 'alert' && n.attributes.tabindex === '-1'),
    );
    panel.dispose();
  });

for (const status of [401, 403])
  test(`denied navigation ${status} locks private view and detached controls`, async () => {
    let calls = 0;
    const { root, panel } = await loaded(async () =>
      ++calls === 1
        ? Response.json({ publication })
        : new Response('private diagnostics', { status }),
    );
    const read = button(root, 'Read saved revision');
    await select(root);
    assert.match(text(root), status === 401 ? /Sign in required/ : /Access denied/);
    assert.doesNotMatch(text(root), /Published revision|private diagnostics/);
    read.listeners.click?.();
    assert.equal(calls, 2);
    assert.equal(nodes(root).filter((n) => n.tag === 'button').length, 0);
    panel.dispose();
  });

test('explicit review/cancel and confirmation use captured target with CAS, then refresh', async () => {
  const requests: unknown[] = [];
  const { root, panel } = await loaded(async (path, init) => {
    const body = JSON.parse(String(init.body)) as { revision: number | null };
    requests.push(body);
    if (path.endsWith('/publish')) return Response.json({ revision: 1, generation: 8 });
    return body.revision === null ? Response.json({ publication }) : saved();
  });
  await select(root);
  button(root, 'Review publication or rollback').listeners.click?.();
  assert.match(text(root), /Target saved revision: 1/);
  button(root, 'Cancel publication').listeners.click?.();
  assert.equal(requests.length, 2);
  button(root, 'Review publication or rollback').listeners.click?.();
  const confirm = button(root, 'Confirm publication');
  confirm.listeners.click?.();
  confirm.listeners.click?.();
  await tick();
  assert.deepEqual(requests[2], { revision: 1, expectedRevision: 2, expectedGeneration: 7 });
  assert.equal(requests.length, 3);
  assert.match(text(root), /Publication acknowledged/);
  assert.equal(
    nodes(root).filter((n) => n.textContent === 'Review publication or rollback').length,
    0,
  );
  panel.dispose();
});

for (const status of [400, 404, 409, 503, 401, 403])
  test(`publication failure ${status} never retries or claims success`, async () => {
    let mutations = 0;
    const { root, panel } = await loaded(async (path, init) => {
      if (path.endsWith('/publish')) {
        mutations++;
        return new Response('raw-private-error', { status });
      }
      return JSON.parse(String(init.body)).revision === null
        ? Response.json({ publication })
        : saved();
    });
    await select(root);
    button(root, 'Review publication or rollback').listeners.click?.();
    const confirm = button(root, 'Confirm publication');
    confirm.listeners.click?.();
    await tick();
    confirm.listeners.click?.();
    assert.equal(mutations, 1);
    assert.doesNotMatch(text(root), /Publication acknowledged|raw-private-error/);
    assert.equal(
      nodes(root).filter((n) => n.textContent === 'Review publication or rollback').length,
      0,
    );
    if (status === 401 || status === 403)
      assert.equal(nodes(root).filter((n) => n.tag === 'button').length, 0);
    else assert.match(text(root), /Refresh publication/);
    panel.dispose();
  });

test('disposal aborts identity-bound request and ignores its late completion', async () => {
  let finish!: (r: Response) => void;
  let signal: AbortSignal | undefined;
  const root = new Element();
  const panel = mountOwnedConfigurationPanel(root, async (_path, init) => {
    signal = init.signal ?? undefined;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  panel.dispose();
  assert.equal(signal?.aborted, true);
  finish(saved());
  await tick();
  assert.equal(text(root), '');
});

test('import provenance and separate prompt consent are read-only; cancelled confirmation is inert', async () => {
  let mutations = 0;
  const { root, panel } = await loaded(async (path, init) => {
    if (path.endsWith('/publish')) mutations++;
    if (JSON.parse(String(init.body)).revision === null) return Response.json({ publication });
    return saved({
      configuration: {
        ...configuration,
        routes: configuration.routes.map((r) => ({
          ...r,
          research: { ...r.research, sharePrompt: true },
        })),
      },
      provenance: { routeId: 'legacy', version: 'v1', kind: 'delegated', policyVersions: [] },
    });
  });
  await select(root);
  assert.match(text(root), /Imported from legacy delegated route legacy, version v1/);
  assert.match(text(root), /Prompt-sharing consent: recorded/);
  assert.match(text(root), /Jev disabled/);
  button(root, 'Review publication or rollback').listeners.click?.();
  const confirm = button(root, 'Confirm publication');
  assert.ok(nodes(root).some((n) => n.tag === 'h2' && n.focused));
  button(root, 'Cancel publication').listeners.click?.();
  confirm.listeners.click?.();
  await tick();
  assert.equal(mutations, 0);
  panel.dispose();
});

test('malformed publication acknowledgement and oversized read are sanitized unavailable', async () => {
  const { root, panel } = await loaded(async (path, init) => {
    if (path.endsWith('/publish'))
      return Response.json({ revision: 1, generation: 999, private: 'never show' });
    return JSON.parse(String(init.body)).revision === null
      ? Response.json({ publication })
      : saved();
  });
  await select(root);
  button(root, 'Review publication or rollback').listeners.click?.();
  button(root, 'Confirm publication').listeners.click?.();
  await tick();
  assert.match(text(root), /unavailable/);
  assert.doesNotMatch(text(root), /never show|acknowledged/);
  panel.dispose();
  const oversized = await loaded(
    async () =>
      new Response('x'.repeat(1048577), { headers: { 'content-type': 'application/json' } }),
  );
  assert.match(text(oversized.root), /unavailable/);
  oversized.panel.dispose();
});

for (const response of [
  () => Response.json({ publication: { revision: -1, generation: 7 } }),
  () =>
    Response.json({
      publication,
      configuration: {
        ...configuration,
        routes: [{ ...configuration.routes[0], research: { enabled: true } }],
      },
      provenance: null,
    }),
  () => new Response('private error', { status: 503 }),
  () => new Response('not json', { headers: { 'content-type': 'application/json' } }),
])
  test('unavailable or malformed reads never expose data or offer publication', async () => {
    const { root, panel } = await loaded(async () => response());
    assert.match(text(root), /unavailable/);
    assert.doesNotMatch(text(root), /fixture-private|private error/);
    assert.equal(
      nodes(root).filter((n) => n.textContent === 'Review publication or rollback').length,
      0,
    );
    panel.dispose();
  });
