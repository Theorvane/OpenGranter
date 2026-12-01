import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import test from 'node:test';
import { buildManagementShadcnAssets } from '../scripts/build-management-shadcn.ts';
import {
  parseShadcnPreviewCliOptions,
  startShadcnManagementPreview,
} from '../scripts/preview-management-shadcn.ts';
import { createManagementBrowserHandler } from '../src/management/browser-http.ts';
import {
  buildProviderUsageSummary,
  STACKED_BAR_VIEWBOX_WIDTH,
} from '../src/management/shadcn/lib/provider-usage.ts';
import type { UsageRecord } from '../src/usage/record-usage.ts';

const EXPECTED_CSP =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const SCRIPT_PATH = 'scripts/preview-management-shadcn.ts';

function cleanEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.PORT;
  delete env.HOST;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

async function allocateFreeLoopbackPort(): Promise<number> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const port = await new Promise<number>((resolvePort, rejectPort) => {
      const probe = createServer();
      probe.once('error', rejectPort);
      probe.listen(0, '127.0.0.1', () => {
        const address = probe.address();
        if (!address || typeof address === 'string') {
          probe.close(() => rejectPort(new Error('Failed to allocate loopback port')));
          return;
        }
        const chosen = address.port;
        probe.close((error) => (error ? rejectPort(error) : resolvePort(chosen)));
      });
    });
    if (port !== 18778) return port;
  }
  throw new Error('Could not allocate non-default loopback port');
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolveStop) => {
    const killTimer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 3000);
    child.once('exit', () => {
      clearTimeout(killTimer);
      resolveStop();
    });
    child.kill('SIGTERM');
  });
}

test('createManagementBrowserHandler serves custom compiled stylesheet under exact strict CSP', async () => {
  const customCss = ':root { --background: oklch(0.985 0 0); }\n';
  const handler = createManagementBrowserHandler({
    javascript: 'export {};',
    stylesheet: customCss,
    application: async () => new Response('not found', { status: 404 }),
  });
  const res = await handler(new Request('http://127.0.0.1/management/app.css'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-security-policy'), EXPECTED_CSP);
  assert.equal(res.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal(await res.text(), customCss);
});

test('buildManagementShadcnAssets compiles Tailwind v4 shadcn/ui CSS and React 19 browser bundle cleanly', async () => {
  const assets = await buildManagementShadcnAssets(process.cwd());
  assert.match(assets.stylesheet, /--background:/);
  assert.match(assets.stylesheet, /--card:/);
  assert.match(assets.stylesheet, /--primary:/);
  assert.match(assets.stylesheet, /--ring:/);
  assert.doesNotMatch(assets.stylesheet, /url\(\s*['"]?https?:|@import\s+url\s*\(/i);
  assert.match(assets.stylesheetSha256, /^[0-9a-f]{64}$/u);

  assert.match(assets.javascript, /OpenGranter/);
  assert.match(assets.javascript, /Runtime readiness: unknown/);
  assert.doesNotMatch(assets.javascript, /localStorage|sessionStorage|process\.env|['"]node:/);
  assert.match(assets.javascriptSha256, /^[0-9a-f]{64}$/u);
});

test('startShadcnManagementPreview enforces strict CSP, synthetic read-only data, and RFC 9110 405/Allow', async () => {
  const preview = await startShadcnManagementPreview(0);
  try {
    const base = preview.url;
    const htmlRes = await fetch(`${base}/management/`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('content-security-policy'), EXPECTED_CSP);
    const html = await htmlRes.text();
    assert.doesNotMatch(html, /<style/i);
    assert.match(html, /\/management\/app\.css/);

    const cssRes = await fetch(`${base}/management/app.css`);
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get('content-security-policy'), EXPECTED_CSP);
    assert.match(await cssRes.text(), /--background:/);

    const jsRes = await fetch(`${base}/management/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(await jsRes.text(), /PREVIEW · SAMPLE DATA · INFERENCE DISABLED/);

    const headModels = await fetch(`${base}/management/v1/models`, { method: 'HEAD' });
    assert.equal(headModels.status, 200);

    for (const [method, path] of [
      ['DELETE', '/management/v1/models'],
      ['POST', '/management/v1/principal'],
      ['PUT', '/management/v1/usage'],
      ['DELETE', '/management/v1/audit'],
    ] as const) {
      const res = await fetch(`${base}${path}`, { method });
      assert.equal(res.status, 405, `Expected 405 for ${method} ${path}`);
      assert.equal(res.headers.get('allow'), 'GET, HEAD');
    }

    const readGet = await fetch(`${base}/management/v1/routing-configurations/read`, {
      method: 'GET',
    });
    assert.equal(readGet.status, 405);
    assert.equal(readGet.headers.get('allow'), 'POST');

    for (const [method, path, body] of [
      ['POST', '/v1/chat/completions', '{}'],
      ['POST', '/management/v1/proxy-tokens', '{}'],
      ['POST', '/management/v1/proxy-tokens/revoke', '{}'],
      ['POST', '/management/v1/routing-configurations/create', '{}'],
      ['POST', '/management/v1/routing-configurations/publish', '{}'],
      ['POST', '/management/v1/routing-configurations/approved-registry', '{}'],
      ['POST', '/management/v1/routing-configurations/read', '{"view":"approved-registry"}'],
      ['GET', '/management/v1/usage?format=csv', undefined],
    ] as const) {
      const init: RequestInit =
        body !== undefined
          ? { method, headers: { 'content-type': 'application/json' }, body }
          : { method };
      const res = await fetch(`${base}${path}`, init);
      assert.equal(res.status, 405, `Expected 405 for ${method} ${path}`);
      assert.equal(res.headers.get('allow'), '');
    }

    const missing = await fetch(`${base}/management/v1/unknown-route`);
    assert.equal(missing.status, 404);
  } finally {
    await preview.close();
  }
});

test('parseShadcnPreviewCliOptions and CLI honor PORT/HOST precedence and strict loopback-only bind', async () => {
  assert.deepEqual(parseShadcnPreviewCliOptions([], {}), { host: '127.0.0.1', port: 18778 });
  assert.deepEqual(parseShadcnPreviewCliOptions([], { PORT: '41088', HOST: 'localhost' }), {
    host: '127.0.0.1',
    port: 41088,
  });
  assert.deepEqual(
    parseShadcnPreviewCliOptions(['--port=41099', '--host=::1'], {
      PORT: '41088',
      HOST: '127.0.0.1',
    }),
    { host: '::1', port: 41099 },
  );
  assert.throws(() => parseShadcnPreviewCliOptions([], { PORT: '65536' }), /port/i);
  assert.throws(() => parseShadcnPreviewCliOptions([], { HOST: '0.0.0.0' }), /loopback|host/i);

  const port = await allocateFreeLoopbackPort();
  const child = spawn(process.execPath, ['--experimental-strip-types', SCRIPT_PATH], {
    cwd: process.cwd(),
    env: cleanEnv({ PORT: String(port), HOST: '127.0.0.1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  try {
    const url = await new Promise<string>((resolveUrl, rejectUrl) => {
      const timer = setTimeout(
        () => rejectUrl(new Error(`Timeout stdout=${stdout} stderr=${stderr}`)),
        20000,
      );
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        const m = stdout.match(/Read-only shadcn management preview:\s+(http:\/\/\S+)/u);
        if (m?.[1]) {
          clearTimeout(timer);
          resolveUrl(m[1]);
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        rejectUrl(new Error(`Exited early code=${code} stderr=${stderr}`));
      });
    });
    const parsed = new URL(url);
    assert.equal(parsed.hostname, '127.0.0.1');
    assert.equal(Number(parsed.port), port);
    const res = await fetch(`${parsed.origin}/management/`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), EXPECTED_CSP);
  } finally {
    await stopChild(child);
  }
});

function makeUsageRecord(
  overrides: Partial<UsageRecord> & Pick<UsageRecord, 'requestId' | 'attemptId'>,
): UsageRecord {
  return {
    principalId: 'sample-human-01',
    credentialId: 'cred-sample-001',
    policyVersions: [{ id: 'org-default-policy', version: 'v4' }],
    modelAlias: 'chat/primary',
    routeKind: 'managed',
    upstreamModelId: 'gpt-4.1-mini',
    selectedCandidateId: 'cand-openai-direct',
    actualInferenceProviderId: 'openai',
    occurredAt: 1796090400000,
    latencyMs: 500,
    outcome: 'succeeded',
    possiblyBilled: false,
    possibleDuplicate: false,
    usage: { status: 'reported', promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    estimatedCost: null,
    upstreamBilledCost: null,
    ...overrides,
  };
}

test('buildProviderUsageSummary aggregates tokens by provider and computes contiguous SVG stacked segments', () => {
  const summary = buildProviderUsageSummary([
    makeUsageRecord({
      requestId: 'r1',
      attemptId: 'a1',
      actualInferenceProviderId: 'openai',
      usage: { status: 'reported', promptTokens: 1200, completionTokens: 400, totalTokens: 1600 },
    }),
    makeUsageRecord({
      requestId: 'r2',
      attemptId: 'a2',
      actualInferenceProviderId: 'anthropic',
      modelAlias: 'code/reasoning',
      upstreamModelId: 'claude-sonnet-4',
      usage: { status: 'reported', promptTokens: 2000, completionTokens: 1000, totalTokens: 3000 },
    }),
    makeUsageRecord({
      requestId: 'r3',
      attemptId: 'a3',
      actualInferenceProviderId: 'openai',
      usage: { status: 'partial', promptTokens: 400, completionTokens: null, totalTokens: 400 },
    }),
    makeUsageRecord({
      requestId: 'r4',
      attemptId: 'a4',
      actualInferenceProviderId: null,
      outcome: 'unknown',
      usage: { status: 'missing', promptTokens: null, completionTokens: null, totalTokens: null },
    }),
  ]);

  assert.equal(summary.totalTokens, 5000);
  assert.equal(summary.reportedRecords, 3);
  assert.equal(summary.excludedMissingRecords, 1);
  assert.equal(summary.segments.length, 2);

  // Sorted largest-first: anthropic (3000 = 60%) then openai (2000 = 40%)
  const [first, second] = summary.segments;
  assert.ok(first && second);
  assert.equal(first.providerId, 'anthropic');
  assert.equal(first.totalTokens, 3000);
  assert.equal(first.requestCount, 1);
  assert.equal(first.sharePct, 60);
  assert.equal(first.x, 0);
  assert.equal(first.width, 600);
  assert.match(first.fillClass, /^fill-/);
  assert.match(first.swatchClass, /^bg-/);

  assert.equal(second.providerId, 'openai');
  assert.equal(second.totalTokens, 2000);
  assert.equal(second.requestCount, 2);
  assert.equal(second.sharePct, 40);
  assert.equal(second.x, 600);
  assert.equal(second.width, 400);
  assert.equal(second.x + second.width, STACKED_BAR_VIEWBOX_WIDTH);

  // Empty and missing-only pages return zero segments honestly
  const empty = buildProviderUsageSummary([
    makeUsageRecord({
      requestId: 'r5',
      attemptId: 'a5',
      actualInferenceProviderId: null,
      usage: { status: 'missing', promptTokens: null, completionTokens: null, totalTokens: null },
    }),
  ]);
  assert.equal(empty.totalTokens, 0);
  assert.equal(empty.segments.length, 0);
  assert.equal(empty.excludedMissingRecords, 1);
});
