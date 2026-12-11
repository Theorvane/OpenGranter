import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverApprovedConfigurationRegistry } from '../src/configuration/owned-configuration.ts';
import { mountSessionManagementOperations } from '../src/management/operations-session.ts';
import {
  type RegistrationConfiguration,
  readOwnedConfiguration,
  readRegistrationRegistry,
  registrationDisplay,
} from '../src/management/owned-configuration-client.ts';
import { mountOwnedConfigurationPanel } from '../src/management/owned-configuration-panel.ts';
import { mountConfigurationRegistration } from '../src/management/owned-configuration-registration.ts';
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

const copiedConfiguration = {
  schemaVersion: 1,
  providers: [provider, { ...provider, id: 'unused' }],
  routes: [
    {
      id: 'stable-route',
      alias: 'chat',
      strategy: 'administrator-priority',
      candidates: [
        {
          id: 'stable-candidate',
          transportProviderId: 'direct',
          providerId: 'direct',
          upstreamModelId: 'z-model',
          providerSlug: null,
          priority: -17,
        },
      ],
      research: { enabled: false, environment: 'research', sharePrompt: true },
    },
  ],
} satisfies RegistrationConfiguration;

async function collisionEditor() {
  const root = new Element();
  const configuration: RegistrationConfiguration = {
    ...copiedConfiguration,
    providers: [provider],
    routes: ['first', 'third'].map((alias, index) => ({
      ...copiedConfiguration.routes[0]!,
      id: index === 0 ? 'second' : 'route-1',
      alias,
    })),
  };
  let created: RegistrationConfiguration | undefined;
  const editor = mountConfigurationRegistration(
    root,
    async (path, init) => {
      if (path.endsWith('/create')) {
        created = JSON.parse(String(init.body)).configuration;
        return Response.json({ revision: 9 }, { status: 201 });
      }
      return Response.json({
        registry: {
          ...registry,
          mappings: ['first', 'second', 'third'].map((alias) => ({
            ...registry.mappings[0]!,
            alias,
          })),
        },
      });
    },
    {
      saved() {},
      denied() {
        assert.fail('unexpected denial');
      },
      cancel() {},
    },
    { revision: 2, configuration: registrationDisplay(configuration) },
  );
  await tick();
  button(root, 'Add approved route').listeners.click?.();
  return { root, editor, created: () => created };
}
test('adding an alias matching a copied route ID isolates consent', async () => {
  const { root, editor, created } = await collisionEditor();
  const consent = nodes(root).filter(
    (n) => n.tag === 'button' && n.textContent === 'Record prompt-sharing consent',
  )[2];
  assert.ok(consent);
  consent.listeners.click?.();
  assert.equal((text(root).match(/Prompt-sharing consent: recorded/g) ?? []).length, 1);
  assert.equal((text(root).match(/Prompt-sharing consent: not given/g) ?? []).length, 2);
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  assert.deepEqual(
    created()?.routes.map((route) => route.research.sharePrompt),
    [false, false, true],
  );
  editor.dispose();
});
test('adding an alias matching copied IDs allocates a unique ID and saves', async () => {
  const { root, editor, created } = await collisionEditor();
  assert.doesNotThrow(() => button(root, 'Save new revision').listeners.click?.());
  await tick();
  assert.deepEqual(
    created()?.routes.map((r) => [r.id, r.alias]),
    [
      ['second', 'first'],
      ['route-1', 'third'],
      ['route-2', 'second'],
    ],
  );
  editor.dispose();
});
test('removing a newly added colliding alias preserves both copied routes', async () => {
  const { root, editor, created } = await collisionEditor();
  button(root, 'Remove route route-2').listeners.click?.();
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  assert.deepEqual(
    created()?.routes.map((r) => [r.id, r.alias]),
    [
      ['second', 'first'],
      ['route-1', 'third'],
    ],
  );
  editor.dispose();
});
async function copiedEditor(
  options: {
    registry?: unknown;
    discoveryStatus?: number;
    createStatus?: number;
    enter?: boolean;
  } = {},
) {
  const root = new Element();
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const panel = mountOwnedConfigurationPanel(root, async (path, init) => {
    const body = JSON.parse(String(init.body));
    calls.push({ path, body });
    if (body.view === 'revisions')
      return Response.json({ revisions: [{ revision: 2, createdAtMs: 0 }], nextCursor: null });
    if (body.view === 'approved-registry')
      return Response.json(
        {
          registry: options.registry ?? {
            ...registry,
            providers: copiedConfiguration.providers.map((p) => ({
              ...p,
              credentialRef: 'rotated-reference',
            })),
          },
        },
        { status: options.discoveryStatus ?? 200 },
      );
    if (path.endsWith('/create'))
      return options.createStatus
        ? new Response('private-error', { status: options.createStatus })
        : Response.json({ revision: 9 }, { status: 201 });
    return Response.json({
      publication: { revision: 2, generation: 4 },
      ...(body.revision ? { configuration: copiedConfiguration, provenance: null } : {}),
    });
  });
  await tick();
  const input = nodes(root).find((n) => n.tag === 'input');
  assert.ok(input);
  input.value = '2';
  button(root, 'Read saved revision').listeners.click?.();
  await tick();
  const copy = button(root, 'Copy revision 2 to draft');
  if (options.enter !== false) {
    copy.listeners.click?.();
    await tick();
  }
  return { root, calls, panel, copy };
}
for (const transition of ['list', 'read', 'refresh', 'dispose']) {
  test(`old copy control is inert after ${transition}`, async () => {
    const { root, panel, calls, copy } = await copiedEditor({ enter: false });
    if (transition === 'list') button(root, 'Load saved revisions').listeners.click?.();
    if (transition === 'refresh') button(root, 'Refresh publication').listeners.click?.();
    if (transition === 'read') {
      const input = nodes(root).find((n) => n.tag === 'input');
      assert.ok(input);
      input.value = '3';
      button(root, 'Read saved revision').listeners.click?.();
    }
    if (transition === 'dispose') panel.dispose();
    copy.listeners.click?.();
    await tick();
    const count = calls.length;
    copy.listeners.click?.();
    await tick();
    assert.equal(calls.length, count);
    assert.ok(!calls.some((call) => call.body.view === 'approved-registry'));
    panel.dispose();
  });
}
test('copied seed is isolated, erased on identity teardown and ignores late discovery', async () => {
  const root = new Element();
  const seed = registrationDisplay(copiedConfiguration);
  let release!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  let saves = 0;
  const editor = mountConfigurationRegistration(
    root,
    async (_path, init) => {
      signal = init.signal as AbortSignal;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    {
      saved() {
        saves++;
      },
      denied() {
        assert.fail('late denial');
      },
      cancel() {},
    },
    { revision: 2, configuration: seed },
  );
  editor.dispose();
  assert.equal(signal?.aborted, true);
  release(Response.json({ registry }));
  await tick();
  assert.equal(text(root).trim(), '');
  assert.equal(saves, 0);
});
for (const changed of [
  'none',
  'alias',
  'transportProviderId',
  'providerId',
  'upstreamModelId',
  'providerSlug',
]) {
  test(`OpenRouter copy requires exact approved mapping: ${changed}`, async () => {
    const root = new Element();
    const providers = ['router', 'other-router'].map((id) => ({
      id,
      kind: 'openrouter',
      origin: 'https://router.example',
      credentialRef: 'synthetic-current-reference',
    }));
    const candidate = {
      id: 'stable-router',
      transportProviderId: 'router',
      providerId: 'final-vendor',
      upstreamModelId: 'vendor/model',
      providerSlug: 'vendor',
      priority: 8,
    };
    const configuration: RegistrationConfiguration = {
      schemaVersion: 1,
      providers,
      routes: [
        {
          id: 'non-alias-id',
          alias: 'chat',
          strategy: 'administrator-priority',
          candidates: [candidate],
          research: { enabled: false, environment: 'research', sharePrompt: true },
        },
      ],
    };
    const mapping = {
      alias: 'chat',
      transportProviderId: 'router',
      providerId: 'final-vendor',
      upstreamModelId: 'vendor/model',
      providerSlug: 'vendor',
      verified: true,
    };
    if (changed !== 'none')
      mapping[changed as keyof Omit<typeof mapping, 'verified'>] =
        changed === 'transportProviderId' ? 'other-router' : 'changed';
    let created: unknown;
    const editor = mountConfigurationRegistration(
      root,
      async (path, init) => {
        if (path.endsWith('/create')) {
          created = JSON.parse(String(init.body));
          return Response.json({ revision: 7 }, { status: 201 });
        }
        return Response.json({ registry: { version: 'fresh', providers, mappings: [mapping] } });
      },
      {
        saved() {},
        denied() {
          assert.fail('unexpected denial');
        },
        cancel() {},
      },
      { revision: 2, configuration: registrationDisplay(configuration) },
    );
    await tick();
    if (changed === 'none') {
      button(root, 'Save new revision').listeners.click?.();
      await tick();
      assert.deepEqual(created, {
        configuration: {
          ...configuration,
          routes: configuration.routes.map((route) => ({
            ...route,
            research: { ...route.research, sharePrompt: false },
          })),
        },
      });
    } else {
      assert.match(text(root), /Copy blocked/);
      assert.ok(!nodes(root).some((n) => n.textContent === 'Save new revision'));
    }
    assert.doesNotMatch(text(root), /synthetic-current-reference/);
    editor.dispose();
  });
}
test('copy preserves exact identities and membership, resets consent and uses current references without lineage', async () => {
  const { root, calls, panel, copy } = await copiedEditor();
  assert.match(text(root), /Source revision: 2/);
  assert.match(text(root), /consent.*reset/i);
  assert.doesNotMatch(text(root), /rotated-reference|fixture-reference/);
  const count = calls.length;
  copy.listeners.click?.();
  assert.equal(calls.length, count);
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  assert.deepEqual(calls.find((c) => c.path.endsWith('/create'))?.body, {
    configuration: {
      ...copiedConfiguration,
      providers: copiedConfiguration.providers.map((p) => ({
        ...p,
        credentialRef: 'rotated-reference',
      })),
      routes: copiedConfiguration.routes.map((r) => ({
        ...r,
        research: { ...r.research, sharePrompt: false },
      })),
    },
  });
  assert.doesNotMatch(text(root), /Source revision/);
  assert.ok(!calls.some((c) => c.path.endsWith('/publish')));
  assert.ok(!nodes(root).some((n) => n.textContent === 'Copy revision 9 to draft'));
  panel.dispose();
});
for (const change of ['missing-provider', 'kind', 'origin', 'mapping', 'slug', 'unused-provider']) {
  test(`copy blocks the entire draft for changed ${change}`, async () => {
    const fresh = structuredClone({ ...registry, providers: copiedConfiguration.providers });
    if (change === 'missing-provider') fresh.providers = [];
    if (change === 'unused-provider') fresh.providers = [provider];
    if (change === 'kind') fresh.providers[0]!.kind = 'anthropic';
    if (change === 'origin') fresh.providers[0]!.origin = 'https://changed.example';
    if (change === 'mapping')
      fresh.mappings = fresh.mappings.filter((m) => m.upstreamModelId !== 'z-model');
    const discovery =
      change === 'slug'
        ? { ...fresh, mappings: fresh.mappings.map((m) => ({ ...m, providerSlug: 'changed' })) }
        : fresh;
    const { root, calls, panel } = await copiedEditor({ registry: discovery });
    assert.match(text(root), /Copy blocked/);
    assert.ok(!nodes(root).some((n) => n.textContent === 'Save new revision'));
    assert.doesNotMatch(text(root), /stable-candidate|fixture-reference/);
    assert.ok(!calls.some((c) => c.path.endsWith('/create')));
    panel.dispose();
  });
}
test('copy allows explicit re-consent without enabling Jev', async () => {
  const { root, calls, panel } = await copiedEditor();
  button(root, 'Record prompt-sharing consent').listeners.click?.();
  button(root, 'Save new revision').listeners.click?.();
  await tick();
  const body = calls.find((c) => c.path.endsWith('/create'))?.body;
  assert.ok(body);
  assert.deepEqual((body.configuration as typeof copiedConfiguration).routes[0]?.research, {
    enabled: false,
    environment: 'research',
    sharePrompt: true,
  });
  panel.dispose();
});
for (const status of [401, 403, 422, 503]) {
  for (const phase of ['discovery', 'create'] as const)
    test(`copied draft handles ${phase} ${status} without retry or private errors`, async () => {
      const { root, calls, panel } = await copiedEditor(
        phase === 'discovery' ? { discoveryStatus: status } : { createStatus: status },
      );
      if (phase === 'create') {
        const save = button(root, 'Save new revision');
        save.listeners.click?.();
        await tick();
        save.listeners.click?.();
      }
      assert.doesNotMatch(text(root), /private-error|stable-candidate|rotated-reference/);
      assert.ok(!nodes(root).some((n) => n.textContent === 'Save new revision'));
      assert.equal(
        calls.filter((c) => c.path.endsWith('/create')).length,
        phase === 'create' ? 1 : 0,
      );
      panel.dispose();
    });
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

test('Jev-enabled deployment approved-registry discovery stays compatible with readRegistrationRegistry and mountConfigurationRegistration', async () => {
  const discovered = discoverApprovedConfigurationRegistry({
    ...registry,
    jev: { origin: 'https://jev.sanhouse.kr', credentialRefs: ['secret:jev-homeserver'] },
  });
  const outcome = await readRegistrationRegistry(
    async () => Response.json({ registry: discovered }),
    new AbortController().signal,
  );
  assert.equal(outcome.state, 'ready');
  assert.equal(JSON.stringify(outcome).includes('secret:jev-homeserver'), false);

  const { root, panel } = await editor({
    discovery: Response.json({ registry: discovered }),
  });
  assert.match(text(root), /Approved registry snapshot: v1/);
  assert.doesNotMatch(text(root), /secret:jev-homeserver/);
  panel.dispose();
});

test('owned-configuration-client rejects administrator-priority credentialRef and Unicode format/separator controls in description', async () => {
  const baseRoute = {
    id: 'route-1',
    alias: 'chat',
    strategy: 'administrator-priority',
    candidates: [
      {
        id: 'candidate-1',
        transportProviderId: 'direct',
        providerId: 'direct',
        upstreamModelId: 'gpt-fixture',
        providerSlug: null,
        priority: 0,
      },
    ],
    research: { enabled: false, environment: 'research', sharePrompt: false },
  };
  const badConfigs = [
    {
      schemaVersion: 1,
      providers: [provider],
      routes: [
        {
          ...baseRoute,
          research: {
            enabled: false,
            environment: 'research',
            sharePrompt: false,
            credentialRef: 'secret:unexpected',
          },
        },
      ],
    },
    {
      schemaVersion: 1,
      providers: [provider],
      routes: [
        {
          ...baseRoute,
          candidates: [{ ...baseRoute.candidates[0], description: 'bidi\u202Etext' }],
        },
      ],
    },
    {
      schemaVersion: 1,
      providers: [provider],
      routes: [
        {
          ...baseRoute,
          candidates: [{ ...baseRoute.candidates[0], description: 'sep\u2028text' }],
        },
      ],
    },
  ];
  for (const config of badConfigs) {
    const res = await readOwnedConfiguration(
      async () =>
        Response.json({
          publication: { revision: 1, generation: 1 },
          configuration: config,
          provenance: null,
        }),
      1,
      new AbortController().signal,
    );
    assert.equal(res.state, 'unavailable');
  }
});
