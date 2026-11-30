import assert from 'node:assert/strict';
import test from 'node:test';
import { mountSessionManagementOperations } from '../src/management/operations-session.ts';
import { mountOwnedConfigurationPanel } from '../src/management/owned-configuration-panel.ts';
import { tick } from './account-token-dom-fixture.ts';
import { Element, nodes, text } from './canonical-catalog-dom-fixture.ts';

const provider = {
  id: 'direct',
  kind: 'openai',
  origin: 'https://api.openai.com',
  credentialRef: 'fixture-reference',
};
const registry = {
  version: 'v1',
  providers: [provider],
  mappings: ['z-model', 'a-model'].map((upstreamModelId) => ({
    alias: 'chat',
    transportProviderId: 'direct',
    providerId: 'direct',
    upstreamModelId,
    providerSlug: null,
    verified: true,
  })),
};
function button(root: Element, label: string) {
  const result = nodes(root).find((node) => node.tag === 'button' && node.textContent === label);
  assert.ok(result, `Missing ${label}: ${text(root)}`);
  return result;
}
test('first registration uses approved references, saves without publication and ignores detached save', async () => {
  const root = new Element();
  const calls: { path: string; body: unknown }[] = [];
  const panel = mountOwnedConfigurationPanel(root, async (path, init) => {
    const body = JSON.parse(String(init.body));
    calls.push({ path, body });
    if (body.view) return Response.json({ registry });
    if (path.endsWith('/create')) return Response.json({ revision: 1 }, { status: 201 });
    return Response.json({ publication: { revision: null, generation: 0 } });
  });
  await tick();
  button(root, 'Create new revision').listeners.click?.();
  await tick();
  assert.deepEqual(calls.at(-1)?.body, { view: 'approved-registry' });
  assert.doesNotMatch(text(root), /fixture-reference/);
  button(root, 'Add approved route').listeners.click?.();
  const save = button(root, 'Save new revision');
  save.listeners.click?.();
  await tick();
  assert.match(text(root), /Saved revision: 1/);
  assert.match(text(root), /Runtime readiness: unknown/);
  const created = calls.find((call) => call.path.endsWith('/create'))?.body;
  assert.deepEqual(created, {
    configuration: {
      schemaVersion: 1,
      providers: [provider],
      routes: [
        {
          id: 'chat',
          alias: 'chat',
          strategy: 'administrator-priority',
          candidates: [
            {
              id: 'candidate-1',
              transportProviderId: 'direct',
              providerId: 'direct',
              upstreamModelId: 'a-model',
              providerSlug: null,
              priority: 0,
            },
            {
              id: 'candidate-2',
              transportProviderId: 'direct',
              providerId: 'direct',
              upstreamModelId: 'z-model',
              providerSlug: null,
              priority: 0,
            },
          ],
          research: { enabled: false, environment: 'research', sharePrompt: false },
        },
      ],
    },
  });
  const count = calls.length;
  save.listeners.click?.();
  await tick();
  assert.equal(calls.length, count);
  assert.ok(!calls.some((call) => call.path.endsWith('/publish')));
  panel.dispose();
});

test('disposal during discovery aborts and suppresses late registry completion', async () => {
  const root = new Element();
  let release!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  const panel = mountOwnedConfigurationPanel(root, async (_path, init) => {
    if (JSON.parse(String(init.body)).view) {
      signal = init.signal as AbortSignal;
      return new Promise((resolve) => {
        release = resolve;
      });
    }
    return Response.json({ publication: { revision: null, generation: 0 } });
  });
  await tick();
  button(root, 'Create new revision').listeners.click?.();
  panel.dispose();
  assert.equal(signal?.aborted, true);
  release(Response.json({ registry }));
  await tick();
  assert.equal(text(root).trim(), '');
});

async function editor(options: { discovery?: Response; create?: Response } = {}) {
  const root = new Element();
  const calls: string[] = [];
  let created: unknown;
  const panel = mountOwnedConfigurationPanel(root, async (path, init) => {
    const body = JSON.parse(String(init.body));
    calls.push(path);
    if (body.view) return options.discovery ?? Response.json({ registry });
    if (path.endsWith('/create')) {
      created = body;
      return options.create ?? Response.json({ revision: 3 }, { status: 201 });
    }
    return Response.json({ publication: { revision: 2, generation: 4 } });
  });
  await tick();
  button(root, 'Create new revision').listeners.click?.();
  await tick();
  return { root, panel, calls, created: () => created };
}
for (const status of [401, 403]) {
  for (const phase of ['discovery', 'create'] as const) {
    test(`${status} during ${phase} clears registration and locks all controls`, async () => {
      const { root, panel, calls } = await editor({
        [phase]: new Response('private-token-reference', { status }),
      });
      if (phase === 'create') {
        button(root, 'Add approved route').listeners.click?.();
        button(root, 'Save new revision').listeners.click?.();
        await tick();
      }
      assert.match(text(root), status === 401 ? /Sign in required/ : /Access denied/);
      assert.doesNotMatch(
        text(root),
        /private-token-reference|fixture-reference|chat|Prompt-sharing/,
      );
      assert.ok(!nodes(root).some((node) => node.tag === 'button'));
      const count = calls.length;
      await tick();
      assert.equal(calls.length, count);
      panel.dispose();
    });
  }
}
for (const priority of [
  '1.1',
  '1e2',
  '',
  '9007199254740992',
  '-9007199254740992',
  'untrusted-value',
]) {
  test(`invalid priority ${JSON.stringify(priority)} cannot save or silently revert after consent changes`, async () => {
    const { root, panel, calls } = await editor();
    button(root, 'Add approved route').listeners.click?.();
    const field = nodes(root).find((node) => node.tag === 'input');
    assert.ok(field);
    field.value = priority;
    field.listeners.input?.();
    button(root, 'Record prompt-sharing consent').listeners.click?.();
    button(root, 'Save new revision').listeners.click?.();
    await tick();
    assert.ok(!calls.some((path) => path.endsWith('/create')));
    assert.ok(nodes(root).some((node) => node.attributes.role === 'alert' && node.focused));
    panel.dispose();
  });
}
test('safe integer priorities and separate explicit consent are included in an immutable save', async () => {
  const { root, panel, created } = await editor();
  button(root, 'Add approved route').listeners.click?.();
  const field = nodes(root).find((node) => node.tag === 'input');
  assert.ok(field);
  field.value = '-9007199254740991';
  field.listeners.input?.();
  button(root, 'Record prompt-sharing consent').listeners.click?.();
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  const value = created() as {
    configuration: { routes: { candidates: { priority: number }[]; research: unknown }[] };
  };
  assert.equal(value.configuration.routes[0]?.candidates[0]?.priority, Number.MIN_SAFE_INTEGER);
  assert.deepEqual(value.configuration.routes[0]?.research, {
    enabled: false,
    environment: 'research',
    sharePrompt: true,
  });
  panel.dispose();
});
for (const status of [400, 409, 503, 200]) {
  test(`unconfirmed save ${status} clears draft and does not retry`, async () => {
    const { root, panel, calls } = await editor({
      create: Response.json({ revision: 3, private: 'private-body' }, { status }),
    });
    button(root, 'Add approved route').listeners.click?.();
    const save = button(root, 'Save new revision');
    save.listeners.click?.();
    await tick();
    assert.match(text(root), /Save not confirmed/);
    assert.doesNotMatch(text(root), /private-body|fixture-reference|candidate-1/);
    save.listeners.click?.();
    assert.equal(calls.filter((path) => path.endsWith('/create')).length, 1);
    panel.dispose();
  });
}
for (const bad of [
  { ...registry, providers: [{ ...provider, token: 'private-data' }] },
  { ...registry, mappings: [{ ...registry.mappings[0], verified: false }] },
  { ...registry, providers: [] },
  { ...registry, mappings: [...registry.mappings, registry.mappings[0]] },
]) {
  test('malformed or unapproved discovery is withheld without raw error display', async () => {
    const { root, panel } = await editor({ discovery: Response.json({ registry: bad }) });
    assert.match(text(root), /Approved registry unavailable/);
    assert.doesNotMatch(text(root), /private-data|fixture-reference|candidate-1/);
    panel.dispose();
  });
}
test('empty discovery is honest and cannot save', async () => {
  const { root, panel, calls } = await editor({
    discovery: Response.json({ registry: { version: 'empty', providers: [], mappings: [] } }),
  });
  assert.match(text(root), /No approved mappings/);
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  assert.ok(!calls.some((path) => path.endsWith('/create')));
  panel.dispose();
});

test('administrators can omit an approved destination without renumbering remaining candidate IDs', async () => {
  const { root, panel, created } = await editor();
  button(root, 'Add approved route').listeners.click?.();
  button(root, 'Remove candidate candidate-1 from chat').listeners.click?.();
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  const value = created() as {
    configuration: { routes: { candidates: { id: string; upstreamModelId: string }[] }[] };
  };
  assert.equal(value.configuration.routes[0]?.candidates.length, 1);
  assert.equal(value.configuration.routes[0]?.candidates[0]?.id, 'candidate-2');
  assert.equal(value.configuration.routes[0]?.candidates[0]?.upstreamModelId, 'z-model');
  panel.dispose();
});

test('created revisions require a fresh read and explicit publication CAS; stale publication is rejected', async () => {
  const root = new Element();
  let configuration: unknown;
  const publications: unknown[] = [];
  const panel = mountOwnedConfigurationPanel(root, async (path, init) => {
    const body = JSON.parse(String(init.body));
    if (body.view) return Response.json({ registry });
    if (path.endsWith('/create')) {
      configuration = body.configuration;
      return Response.json({ revision: 3 }, { status: 201 });
    }
    if (path.endsWith('/publish')) {
      publications.push(body);
      return new Response('private-conflict', { status: 409 });
    }
    const publication = { revision: 2, generation: 8 };
    return body.revision === null
      ? Response.json({ publication })
      : Response.json({ publication, configuration, provenance: null });
  });
  await tick();
  button(root, 'Create new revision').listeners.click?.();
  await tick();
  button(root, 'Add approved route').listeners.click?.();
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  assert.ok(
    !nodes(root).some(
      (node) => node.tag === 'button' && node.textContent?.startsWith('Review publication'),
    ),
  );
  const input = nodes(root).find((node) => node.tag === 'input');
  assert.ok(input);
  input.value = '3';
  button(root, 'Read saved revision').listeners.click?.();
  await tick();
  button(root, 'Review publication of revision 3').listeners.click?.();
  assert.equal(publications.length, 0);
  button(root, 'Confirm publication of revision 3').listeners.click?.();
  await tick();
  assert.deepEqual(publications, [{ revision: 3, expectedRevision: 2, expectedGeneration: 8 }]);
  assert.match(text(root), /Publication conflict/);
  assert.doesNotMatch(text(root), /private-conflict|Confirm publication|Saved revision: 3/);
  panel.dispose();
});

test('session expiry after editing clears registration before create reaches HTTP', async () => {
  const root = new Element();
  let now = 1000;
  let creates = 0;
  const app = mountSessionManagementOperations(
    root,
    () => ({ save: () => 'started', dispose() {} }),
    { now: () => now, schedule: () => () => {} },
  );
  app.authorize({
    expiresAt: 2000,
    request: async (path, init) => {
      if (!path.includes('routing-configurations'))
        return Response.json({ object: 'list', data: [], has_more: false, next_cursor: null });
      const body = JSON.parse(String(init.body));
      if (body.view) return Response.json({ registry });
      if (path.endsWith('/create')) creates++;
      return Response.json({ publication: { revision: null, generation: 0 } });
    },
  });
  await tick();
  button(root, 'Routing configuration').listeners.click?.();
  await tick();
  button(root, 'Create new revision').listeners.click?.();
  await tick();
  button(root, 'Add approved route').listeners.click?.();
  const save = button(root, 'Save new revision');
  now = 2000;
  save.listeners.click?.();
  await tick();
  assert.equal(creates, 0);
  assert.match(text(root), /expired/i);
  assert.doesNotMatch(text(root), /candidate-1|Prompt-sharing|fixture-reference/);
  save.listeners.click?.();
  await tick();
  assert.equal(creates, 0);
  app.dispose();
});
