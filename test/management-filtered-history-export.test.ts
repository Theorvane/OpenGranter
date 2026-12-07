import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportFilteredHistoryCsv } from '../src/management/filtered-history-export.ts';

const usageCursor = Buffer.from(JSON.stringify([100, 'attempt'])).toString('base64url');
const header = '"event","label"\r\n';
function csv(body: string, next: string | null = null) {
  const headers = new Headers({
    'content-type': 'text/csv; charset=utf-8',
    'x-has-more': String(next !== null),
  });
  if (next !== null) headers.set('x-next-cursor', next);
  return new Response(body, { headers });
}

for (const kind of ['usage', 'audit'] as const) {
  test(`${kind} joins authorized pages within a captured scope and preserves multiline rows`, async () => {
    const cursor = kind === 'audit' ? '42' : usageCursor;
    const filters = { model: 'applied', cursor, limit: 2 };
    const paths: URL[] = [];
    const first = '"1","line\r\nsecond line"\r\n';
    const second = '"2","é"\r\n';
    const result = await exportFilteredHistoryCsv(
      kind,
      async (path) => {
        paths.push(new URL(path, 'https://local.invalid'));
        filters.model = 'changed';
        return paths.length === 1
          ? csv(`\ufeff${header}${first}`, cursor)
          : csv(`${header}${second}`);
      },
      filters,
      { signal: new AbortController().signal },
    );
    assert.deepEqual(
      paths.map((url) => [
        url.pathname,
        url.searchParams.get('model'),
        url.searchParams.get('cursor'),
      ]),
      [
        [`/management/v1/${kind}`, 'applied', null],
        [`/management/v1/${kind}`, 'applied', cursor],
      ],
    );
    assert.deepEqual(result, {
      state: 'ready',
      csv: header + first + second,
      pages: 2,
      bytes: Buffer.byteLength(header + first + second),
    });
  });
}

test('denied or malformed later pages never return a partial export', async () => {
  for (const [response, expected] of [
    [new Response('private', { status: 403 }), 'denied'],
    [csv('"different"\r\n"2"\r\n'), 'unavailable'],
    [csv(header, '41'), 'unavailable'],
    [csv(header + '"2","duplicate cursor"\r\n', '42'), 'unavailable'],
  ] as const) {
    let calls = 0;
    const result = await exportFilteredHistoryCsv(
      'audit',
      async () => (++calls === 1 ? csv(header + '"1","first"\r\n', '42') : response),
      {},
      { signal: new AbortController().signal },
    );
    assert.deepEqual(result, { state: expected });
  }
});

test('provides no CSV when byte or page limits are reached', async () => {
  const page = () => csv(header + '"1","first"\r\n', '42');
  for (const limits of [{ maxPages: 1 }, { maxBytes: 4 }]) {
    let calls = 0;
    const result = await exportFilteredHistoryCsv(
      'audit',
      async () => {
        calls++;
        return page();
      },
      {},
      { signal: new AbortController().signal, ...limits },
    );
    assert.deepEqual(result, { state: 'limit_exceeded' });
    assert.equal(calls, 1);
  }
});

test('whole-action deadline and caller cancellation interrupt a stalled page', async () => {
  for (const cancel of [false, true]) {
    const caller = new AbortController();
    let downstream: AbortSignal | null | undefined;
    const result = await exportFilteredHistoryCsv(
      'audit',
      async (_path, init) => {
        downstream = init.signal;
        if (cancel) queueMicrotask(() => caller.abort());
        return new Promise<Response>(() => {});
      },
      {},
      { signal: caller.signal, maxDurationMs: 80 },
    );
    assert.deepEqual(result, { state: cancel ? 'cancelled' : 'unavailable' });
    assert.equal(downstream?.aborted, true);
  }
});
