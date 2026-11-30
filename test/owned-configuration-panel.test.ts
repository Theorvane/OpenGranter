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

test('invalid revision continuation offers a focused refresh recovery instead of stale choices', async () => {
  const { root, panel } = await loaded(async (_path, init) =>
    JSON.parse(String(init.body)).view === 'revisions'
      ? new Response(null, { status: 400 })
      : Response.json({ publication }),
  );
  button(root, 'Load saved revisions').listeners.click?.();
  await tick();
  assert.match(text(root), /Saved revision page is stale or invalid. Load saved revisions again/);
  assert.ok(nodes(root).some((node) => node.attributes.role === 'alert' && node.focused));
  panel.dispose();
});

test('revision list selects through actual read request, supports native keyboard controls and clears on revoked continuation', async () => {
  const calls: unknown[] = [];
  const { root, panel } = await loaded(async (_path, init) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    if (body.view === 'revisions')
      return body.cursor === null
        ? Response.json({
            revisions: Array.from({ length: 20 }, (_, i) => ({
              revision: 22 - i,
              createdAtMs: 1000,
            })),
            nextCursor: 'v1:20:3',
          })
        : new Response(null, { status: 401 });
    return body.revision === null ? Response.json({ publication }) : saved();
  });
  button(root, 'Load saved revisions').listeners.click?.();
  await tick();
  const choice = button(root, 'Inspect revision 3');
  assert.match(text(root), /Created: 1970-01-01T00:00:01.000Z/);
  assert.equal(choice.attributes.type, 'button');
  choice.listeners.click?.();
  await tick();
  assert.match(text(root), /Saved revision: 3/);
  assert.deepEqual(calls.at(-1), { revision: 3 });
  button(root, 'Older revisions').listeners.click?.();
  await tick();
  assert.match(text(root), /Sign in required/);
  assert.doesNotMatch(text(root), /Inspect revision|Saved revision: 3|fixture-private/);
  choice.listeners.click?.();
  await tick();
  assert.equal(calls.length, 4);
  panel.dispose();
});

test('revision list suppresses late responses after disposal', async () => {
  let resolve!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  const { root, panel } = await loaded(async (_path, init) => {
    if (JSON.parse(String(init.body)).view === 'revisions') {
      signal = init.signal ?? undefined;
      return new Promise<Response>((done) => {
        resolve = done;
      });
    }
    return Response.json({ publication });
  });
  button(root, 'Load saved revisions').listeners.click?.();
  await tick();
  assert.match(text(root), /Loading saved revisions/);
  panel.dispose();
  assert.equal(signal?.aborted, true);
  resolve(Response.json({ revisions: [{ revision: 3, createdAtMs: 1000 }], nextCursor: null }));
  await tick();
  assert.equal(text(root), '');
});

test('in-flight revision navigation disables competing operations and invalidates detached controls', async () => {
  let calls = 0;
  let finish!: (response: Response) => void;
  const { root, panel } = await loaded(async (_path, init) => {
    calls++;
    if (JSON.parse(String(init.body)).view === 'revisions')
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    return Response.json({ publication });
  });
  const oldLoad = button(root, 'Load saved revisions');
  const oldCreate = button(root, 'Create new revision');
  oldLoad.listeners.click?.();
  await tick();
  oldLoad.listeners.click?.();
  oldCreate.listeners.click?.();
  assert.equal(calls, 2);
  assert.ok(
    nodes(root)
      .filter((n) => n.tag === 'button')
      .every((n) => 'disabled' in n.attributes),
  );
  finish(Response.json({ revisions: [], nextCursor: null }));
  await tick();
  oldLoad.listeners.click?.();
  assert.equal(calls, 2);
  assert.match(text(root), /No saved revisions/);
  panel.dispose();
});

for (const response of [
  () => Response.json({ revisions: [], nextCursor: null }),
  () =>
    Response.json({
      revisions: [{ revision: 1, createdAtMs: 0, credentialRef: 'private-fixture' }],
      nextCursor: null,
    }),
  () =>
    Response.json({
      revisions: [
        { revision: 1, createdAtMs: 0 },
        { revision: 2, createdAtMs: 0 },
      ],
      nextCursor: null,
    }),
  () => Response.json({ revisions: [{ revision: 1, createdAtMs: 0 }], nextCursor: 'v1:20:1' }),
  () => new Response('private-fixture', { status: 409 }),
  () => new Response('private-fixture', { status: 503 }),
])
  test('revision navigation handles empty, malformed and stale/error results without private data or publish authority', async () => {
    const { root, panel } = await loaded(async (_path, init) =>
      JSON.parse(String(init.body)).view === 'revisions'
        ? response()
        : Response.json({ publication }),
    );
    const detached = button(root, 'Load saved revisions');
    detached.listeners.click?.();
    await tick();
    assert.doesNotMatch(
      text(root),
      /Inspect revision|private-fixture|Review rollback|Review publication/,
    );
    assert.match(
      text(root),
      /No saved revisions|Configuration unavailable|Saved revision page is stale/,
    );
    assert.ok(
      nodes(root).some(
        (n) => n.focused && (n.attributes.role === 'status' || n.attributes.role === 'alert'),
      ),
    );
    assert.ok(
      nodes(root).some(
        (n) =>
          n.tag === 'button' &&
          /^(Load|Refresh) saved revisions$/u.test(n.textContent ?? '') &&
          n.attributes.type === 'button',
      ),
    );
    panel.dispose();
  });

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
  button(root, 'Review rollback to revision 1').listeners.click?.();
  const confirm = button(root, 'Confirm rollback to revision 1');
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
  assert.match(text(root), /First registration uses approved registry choices/);
  assert.match(text(root), /Runtime readiness: unknown/);
  assert.ok(nodes(root).every((n) => !n.focused));
  await select(root);
  assert.ok(nodes(root).some((n) => n.attributes.role === 'status' && n.focused));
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
  button(root, 'Review rollback to revision 1').listeners.click?.();
  assert.match(text(root), /Target saved revision: 1/);
  button(root, 'Cancel rollback').listeners.click?.();
  assert.equal(requests.length, 2);
  button(root, 'Review rollback to revision 1').listeners.click?.();
  const confirm = button(root, 'Confirm rollback to revision 1');
  confirm.listeners.click?.();
  confirm.listeners.click?.();
  await tick();
  assert.deepEqual(requests[2], { revision: 1, expectedRevision: 2, expectedGeneration: 7 });
  assert.equal(requests.length, 3);
  assert.match(text(root), /Publication acknowledged/);
  assert.match(text(root), /Last acknowledged publication: revision 1, generation 8/);
  assert.equal(
    nodes(root).filter((n) => n.tag === 'button' && /Review /.test(n.textContent ?? '')).length,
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
    button(root, 'Review rollback to revision 1').listeners.click?.();
    const confirm = button(root, 'Confirm rollback to revision 1');
    confirm.listeners.click?.();
    await tick();
    confirm.listeners.click?.();
    assert.equal(mutations, 1);
    assert.doesNotMatch(text(root), /Publication acknowledged|raw-private-error/);
    assert.equal(
      nodes(root).filter((n) => n.tag === 'button' && /Review /.test(n.textContent ?? '')).length,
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
  button(root, 'Review rollback to revision 1').listeners.click?.();
  const confirm = button(root, 'Confirm rollback to revision 1');
  assert.ok(nodes(root).some((n) => n.tag === 'h2' && n.focused));
  button(root, 'Cancel rollback').listeners.click?.();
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
  button(root, 'Review rollback to revision 1').listeners.click?.();
  button(root, 'Confirm rollback to revision 1').listeners.click?.();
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
      nodes(root).filter((n) => n.tag === 'button' && /Review /.test(n.textContent ?? '')).length,
      0,
    );
    panel.dispose();
  });

test('classifies initial publish, forward publish, rollback, and already-published no-op distinctly', async () => {
  // 1. Initial publish: current.revision === null
  const initial = await loaded(async (_path, init) => {
    const body = JSON.parse(String(init.body)) as { revision: number | null };
    return body.revision === null
      ? Response.json({ publication: { revision: null, generation: 0 } })
      : Response.json({
          publication: { revision: null, generation: 0 },
          configuration,
          provenance: null,
        });
  });
  await select(initial.root, '1');
  button(initial.root, 'Review initial publication').listeners.click?.();
  assert.ok(button(initial.root, 'Confirm initial publication'));
  assert.doesNotMatch(text(initial.root), /Rollback warning/i);
  initial.panel.dispose();

  // 2. Forward publish: selected.revision (3) > current.revision (2)
  const forward = await loaded();
  await select(forward.root, '3');
  button(forward.root, 'Review publication of revision 3').listeners.click?.();
  assert.ok(button(forward.root, 'Confirm publication of revision 3'));
  assert.doesNotMatch(text(forward.root), /Rollback warning/i);
  forward.panel.dispose();

  // 3. Rollback: selected.revision (1) < current.revision (2)
  const rollback = await loaded();
  await select(rollback.root, '1');
  button(rollback.root, 'Review rollback to revision 1').listeners.click?.();
  const confirmText = text(rollback.root);
  assert.match(confirmText, /Rollback warning/i);
  assert.match(confirmText, /revision 2/);
  assert.match(confirmText, /revision 1/);
  assert.ok(button(rollback.root, 'Confirm rollback to revision 1'));
  assert.ok(button(rollback.root, 'Cancel rollback'));
  rollback.panel.dispose();

  // 4. Safe no-op: selected.revision (2) === current.revision (2)
  const noop = await loaded();
  await select(noop.root, '2');
  assert.equal(
    nodes(noop.root).filter((n) => n.tag === 'button' && /Review /.test(n.textContent ?? ''))
      .length,
    0,
  );
  assert.match(text(noop.root), /Revision 2 is currently published\./);
  noop.panel.dispose();
});

test('confirmation retains compact secret-free target revision summary', async () => {
  const { root, panel } = await loaded(async (_path, init) => {
    const body = JSON.parse(String(init.body)) as { revision: number | null };
    if (body.revision === null) return Response.json({ publication });
    return saved({
      provenance: { routeId: 'legacy-r', version: 'v2', kind: 'managed', policyVersions: [] },
    });
  });
  await select(root, '1');
  button(root, 'Review rollback to revision 1').listeners.click?.();
  const display = text(root);
  assert.match(display, /Target saved revision: 1/);
  assert.match(display, /direct/);
  assert.match(display, /router/);
  assert.match(display, /Route route: chat/);
  assert.ok(display.indexOf('Candidate a') < display.indexOf('Candidate b'));
  assert.ok(display.indexOf('Candidate b') < display.indexOf('Candidate z'));
  assert.match(display, /Prompt-sharing consent: not given/);
  assert.match(display, /Imported from legacy managed route legacy-r, version v2/);
  assert.doesNotMatch(display, /fixture-private-reference|fixture-other-reference|credentialRef/);
  panel.dispose();
});

test('keyboard Enter submits lookup, Escape cancels confirmation and restores trigger focus, initial mount does not steal focus', async () => {
  const { root, panel, calls } = await loaded();
  // Passive initial mount must NOT steal focus onto role="status"
  assert.equal(
    nodes(root).some((n) => n.focused),
    false,
  );

  // Enter inside revision input submits read with preventDefault()
  const field = nodes(root).find((n) => n.tag === 'input');
  assert.ok(field);
  field.value = '1';
  let prevented = false;
  field.listeners.keydown?.({
    key: 'Enter',
    preventDefault() {
      prevented = true;
    },
  });
  await tick();
  assert.equal(prevented, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1]?.body, { revision: 1 });

  // Open confirmation and press Escape on confirmation section
  button(root, 'Review rollback to revision 1').listeners.click?.();
  const confirmSection = nodes(root).find(
    (n) =>
      n.tag === 'section' && n.attributes['aria-label'] === 'Confirm configuration publication',
  );
  assert.ok(confirmSection);
  let escapePrevented = false;
  confirmSection.listeners.keydown?.({
    key: 'Escape',
    preventDefault() {
      escapePrevented = true;
    },
  });
  assert.equal(escapePrevented, true);
  assert.equal(calls.length, 2);
  assert.match(text(root), /cancelled locally/i);
  const restoredTrigger = button(root, 'Review rollback to revision 1');
  assert.equal(restoredTrigger.focused, true);

  // Clicking Cancel button also restores focus to trigger
  restoredTrigger.listeners.click?.();
  button(root, 'Cancel rollback').listeners.click?.();
  assert.equal(button(root, 'Review rollback to revision 1').focused, true);
  panel.dispose();
});

test('pending loading disables controls without wiping DOM and 404/400 preserves known publication summary', async () => {
  let finish!: (response: Response) => void;
  let calls = 0;
  const root = new Element();
  const panel = mountOwnedConfigurationPanel(root, async (_path, init) => {
    calls++;
    const body = JSON.parse(String(init.body)) as { revision: number | null };
    if (body.revision === null) {
      return new Promise((resolve) => {
        finish = resolve;
      });
    }
    if (body.revision === 999) return new Response(null, { status: 404 });
    if (body.revision === 888) return new Response(null, { status: 400 });
    return saved();
  });
  // During initial pending load, section is aria-busy="true" and controls exist in disabled state
  const busySection = nodes(root).find((n) => n.tag === 'section');
  assert.equal(busySection?.attributes['aria-busy'], 'true');
  const pendingButtons = nodes(root).filter((n) => n.tag === 'button');
  assert.ok(pendingButtons.length >= 2);
  assert.ok(pendingButtons.every((n) => n.attributes.disabled === ''));
  assert.equal(nodes(root).find((n) => n.tag === 'input')?.attributes.disabled, '');
  // Clicking disabled button while pending sends no extra HTTP
  pendingButtons[0]?.listeners.click?.();
  assert.equal(calls, 1);

  finish(Response.json({ publication }));
  await tick();
  assert.match(text(root), /Published revision: 2\. Publication generation: 7\./);

  // 404 lookup preserves known publication summary while clearing selected revision
  await select(root, '999');
  assert.match(text(root), /Saved revision not found/);
  assert.match(text(root), /Published revision: 2\. Publication generation: 7\./);
  assert.equal(
    nodes(root).filter((n) => n.tag === 'button' && /Review /.test(n.textContent ?? '')).length,
    0,
  );

  // 400 lookup also preserves known publication summary
  await select(root, '888');
  assert.match(text(root), /Validation failed/);
  assert.match(text(root), /Published revision: 2\. Publication generation: 7\./);
  panel.dispose();
});

test('heading hierarchy, validation aria links, direct routing copy, and zero inline styles', async () => {
  const { root, panel } = await loaded();
  // Numeric typo retains non-secret draft and sets aria-invalid + aria-describedby
  await select(root, '0');
  const invalidInput = nodes(root).find((n) => n.tag === 'input');
  assert.ok(invalidInput);
  assert.equal(invalidInput.attributes['aria-invalid'], 'true');
  const errorId = invalidInput.attributes['aria-describedby'];
  assert.ok(errorId);
  const errorNode = nodes(root).find((n) => n.attributes.id === errorId);
  assert.ok(errorNode);
  assert.match(errorNode.textContent ?? '', /Enter a positive safe integer revision/);
  assert.equal(invalidInput.value, '0');

  // Non-numeric arbitrary input clears input value instead of retaining accidental paste
  await select(root, ' private ');
  const clearedInput = nodes(root).find((n) => n.tag === 'input');
  assert.equal(clearedInput?.value, '');
  assert.equal(clearedInput?.attributes['aria-invalid'], 'true');

  // Valid read clears aria-invalid, renders h2 -> h3 -> h4 hierarchy and direct-provider copy
  await select(root, '1');
  const validInput = nodes(root).find((n) => n.tag === 'input');
  assert.equal(validInput?.attributes['aria-invalid'], undefined);
  const headings = nodes(root)
    .filter((n) => /^h[1-6]$/.test(n.tag))
    .map((n) => `${n.tag}:${n.textContent}`);
  assert.ok(headings.includes('h2:Owned routing configuration'));
  assert.ok(headings.includes('h3:Saved revision: 1'));
  assert.ok(headings.includes('h4:Registered destinations'));
  assert.ok(headings.includes('h4:Route route: chat'));

  const display = text(root);
  assert.match(display, /routing: direct \(no OpenRouter slug\)/);
  assert.match(display, /OpenRouter provider slug: vendor/);
  assert.doesNotMatch(display, /provider slug direct/);

  // Zero inline style attributes anywhere and semantic class hooks present
  assert.equal(
    nodes(root).some((n) => 'style' in n.attributes),
    false,
  );
  assert.ok(nodes(root).some((n) => (n.attributes.class ?? '').includes('og-cfg-panel')));
  panel.dispose();
});
