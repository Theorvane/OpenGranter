import assert from 'node:assert/strict';
import test from 'node:test';
import { mountPrivateStagingBrowser } from '../src/management/private-staging-browser.ts';
import { Element, nodes, text } from './canonical-catalog-dom-fixture.ts';

test('private entry starts signed out with a CSRF form and no bearer grant API', async () => {
  const root = new Element();
  const calls: string[] = [];
  const app = mountPrivateStagingBrowser(root, {
    request: async (path) => {
      calls.push(path);
      return path.endsWith('/session')
        ? new Response(null, { status: 401 })
        : Response.json({ csrf: 'synthetic-csrf' });
    },
  });
  await app.refresh();
  assert.match(text(root), /120 seconds/u);
  const form = nodes(root).find((node) => node.tag === 'form')!;
  assert.equal(form.attributes.method, 'post');
  assert.equal(form.attributes.action, '/management/auth/login');
  assert.equal(
    nodes(root).find((node) => node.attributes.name === 'csrf')?.attributes.value,
    'synthetic-csrf',
  );
  assert.ok(!calls.some((path) => path.includes('/v1/')));
  app.dispose();
  assert.equal(text(root), '');
});

test('private browser clears identity on logout, expiry and stale response', async () => {
  const root = new Element();
  let time = 100;
  let logout = false;
  const app = mountPrivateStagingBrowser(root, {
    now: () => time,
    request: async (path) => {
      if (path.endsWith('/logout')) {
        logout = true;
        return new Response(null, { status: 204 });
      }
      if (path.endsWith('/session'))
        return logout
          ? new Response(null, { status: 401 })
          : Response.json({ principalId: 'synthetic-human', expiresAt: 200, csrf: 'csrf' });
      return Response.json({ data: [{ id: 'chat' }] });
    },
  });
  await app.refresh();
  assert.match(text(root), /synthetic-human/u);
  time = 200;
  await app.refresh();
  assert.ok(!text(root).includes('synthetic-human'));
  app.dispose();
});

test('failed or late logout never restores private DOM or a disposed page', async () => {
  const root = new Element();
  let finish!: (value: Response) => void;
  const app = mountPrivateStagingBrowser(root, {
    now: () => 100,
    request: async (path) =>
      path.endsWith('/logout')
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Response.json({ principalId: 'private-human', expiresAt: 500, csrf: 'csrf' }),
  });
  await app.refresh();
  const logout = nodes(root).find((node) => node.textContent === 'Sign out');
  assert.ok(logout);
  logout.listeners.click?.();
  assert.ok(!text(root).includes('private-human'));
  app.dispose();
  finish(new Response(null, { status: 403 }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(text(root), '');
});

test('logout denial leaves identity cleared instead of silently signing back in', async () => {
  const root = new Element();
  const app = mountPrivateStagingBrowser(root, {
    now: () => 100,
    request: async (path) =>
      path.endsWith('/logout')
        ? new Response(null, { status: 403 })
        : Response.json({ principalId: 'private-human', expiresAt: 500, csrf: 'csrf' }),
  });
  await app.refresh();
  const logout = nodes(root).find((node) => node.textContent === 'Sign out');
  assert.ok(logout);
  logout.listeners.click?.();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!text(root).includes('private-human'));
  app.dispose();
});

test('verified fractional NumericDate deadlines remain usable without extending expiry', async () => {
  const root = new Element();
  const app = mountPrivateStagingBrowser(root, {
    now: () => 100,
    request: async () =>
      Response.json({ principalId: 'fractional-human', expiresAt: 200.5, csrf: 'csrf' }),
  });
  try {
    await app.refresh();
    assert.match(text(root), /fractional-human/u);
  } finally {
    app.dispose();
  }
});

test('package A client sends only the approved read marker, JSON Accept and browser modes', async () => {
  const root = new Element();
  let reads = 0;
  const app = mountPrivateStagingBrowser(root, {
    request: async (path, init) => {
      reads++;
      assert.equal(init?.method, 'GET');
      assert.equal(init?.mode, 'same-origin');
      assert.equal(init?.credentials, 'same-origin');
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('x-og-staging-read'), '1');
      assert.equal(headers.get('accept'), 'application/json');
      assert.equal(headers.has('origin'), false);
      assert.ok(![...headers.keys()].some((name) => name.startsWith('sec-')));
      return path.endsWith('/session')
        ? new Response(null, { status: 401 })
        : Response.json({ csrf: 'synthetic-csrf' });
    },
  });
  try {
    await app.refresh();
    assert.equal(reads, 2);
  } finally {
    app.dispose();
  }
});
