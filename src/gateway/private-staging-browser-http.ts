import { createNodeRequestServer } from './node-request-server.ts';
import { stagingMetadata, stagingOptionalOrigin } from './private-staging-provenance.ts';

const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenGranter private staging</title></head><body><main id="app">Private staging requires synthetic sign-in.</main><script type="module" src="/management/staging-app.js"></script></body></html>';
export interface PrivateStagingBrowserOptions {
  readonly origin: string;
  /** Public, preconfigured dedicated issuer origin; never derived from request data. */
  readonly issuerOrigin: string;
  readonly javascript: string;
  readonly application: (request: Request) => Promise<Response>;
  readonly beforeCommit?: (response: Response) => boolean;
}
/** Explicit separate reviewed build. No default listener or existing public entry changes. */
export function createPrivateStagingBrowserHandler(options: PrivateStagingBrowserOptions) {
  const { origin, javascript, application } = options;
  const approved = new URL(origin);
  let issuerOrigin: string;
  try {
    const issuer = new URL(options.issuerOrigin);
    if (
      issuer.protocol !== 'https:' ||
      issuer.origin !== options.issuerOrigin ||
      issuer.port ||
      issuer.hostname === approved.hostname ||
      !issuer.hostname
        .split('.')
        .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    )
      throw new Error();
    issuerOrigin = issuer.origin;
  } catch {
    throw new Error('Invalid private staging configuration');
  }
  if (
    approved.protocol !== 'https:' ||
    approved.origin !== origin ||
    !javascript.trim() ||
    javascript.includes('\0')
  )
    throw new Error('Invalid private staging configuration');
  return async (request: Request) => {
    const headers = {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    };
    const url = new URL(request.url);
    if (
      url.origin !== origin ||
      request.headers.get('host') !== approved.host ||
      request.headers.has('forwarded') ||
      [...request.headers.keys()].some((name) => name.startsWith('x-forwarded-'))
    )
      return new Response(null, { status: 400, headers });
    const staticPath =
      url.pathname === '/management/staging' || url.pathname === '/management/staging-app.js';
    if (!staticPath) return application(request);
    if (
      request.method !== 'GET' ||
      url.href.includes('?') ||
      url.href.includes('#') ||
      request.body ||
      request.headers.has('transfer-encoding') ||
      ![null, '0'].includes(request.headers.get('content-length')) ||
      request.headers.has('authorization')
    )
      return new Response(null, { status: 404, headers });
    const script = url.pathname.endsWith('.js');
    const site = request.headers.get('sec-fetch-site');
    const permitted = script
      ? stagingMetadata(request.headers, 'same-origin', 'cors', 'script')
      : site !== null &&
        ['none', 'same-origin', 'same-site', 'cross-site'].includes(site) &&
        stagingMetadata(request.headers, site, 'navigate', 'document') &&
        (!request.headers.has('sec-fetch-user') || request.headers.get('sec-fetch-user') === '?1');
    if (!permitted || !stagingOptionalOrigin(request.headers, origin))
      return new Response(script ? '' : 'Unsupported private staging browser.', {
        status: 403,
        headers,
      });
    return new Response(script ? javascript : html, {
      headers: {
        ...headers,
        'content-security-policy': script
          ? headers['content-security-policy']
          : headers['content-security-policy'].replace(
              "form-action 'self'",
              `form-action 'self' ${issuerOrigin}`,
            ),
        'referrer-policy': script ? 'no-referrer' : 'strict-origin',
        'content-type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8',
      },
    });
  };
}
/** Unbound; caller owns dedicated HTTPS ingress and lifecycle. */
export function createPrivateStagingBrowserServer(options: PrivateStagingBrowserOptions) {
  return createNodeRequestServer(
    createPrivateStagingBrowserHandler(options),
    () =>
      new Response(null, {
        status: 503,
        headers: {
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
        },
      }),
    { origin: options.origin, beforeCommit: options.beforeCommit ?? (() => true) },
  );
}
