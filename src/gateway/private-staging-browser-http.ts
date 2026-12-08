import { createNodeRequestServer } from './node-request-server.ts';

const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenGranter private staging</title></head><body><main id="app">Private staging requires synthetic sign-in.</main><script type="module" src="/management/staging-app.js"></script></body></html>';
export interface PrivateStagingBrowserOptions {
  readonly origin: string;
  readonly javascript: string;
  readonly application: (request: Request) => Promise<Response>;
  readonly beforeCommit?: (response: Response) => boolean;
}
/** Explicit separate reviewed build. No default listener or existing public entry changes. */
export function createPrivateStagingBrowserHandler(options: PrivateStagingBrowserOptions) {
  const { origin, javascript, application } = options;
  const approved = new URL(origin);
  if (
    approved.protocol !== 'https:' ||
    approved.origin !== origin ||
    !javascript.trim() ||
    javascript.includes('\0')
  )
    throw new Error('Invalid private staging configuration');
  return async (request: Request) => {
    const url = new URL(request.url);
    if (
      url.origin !== origin ||
      (request.headers.has('host') && request.headers.get('host') !== approved.host) ||
      request.headers.has('forwarded') ||
      [...request.headers.keys()].some((name) => name.startsWith('x-forwarded-'))
    )
      return new Response(null, { status: 400, headers: { 'cache-control': 'no-store' } });
    const staticPath =
      url.pathname === '/management/staging' || url.pathname === '/management/staging-app.js';
    if (!staticPath) return application(request);
    const headers = {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    };
    if (
      request.method !== 'GET' ||
      url.search ||
      request.body ||
      request.headers.has('authorization')
    )
      return new Response(null, { status: 404, headers });
    const script = url.pathname.endsWith('.js');
    return new Response(script ? javascript : html, {
      headers: {
        ...headers,
        'content-type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8',
      },
    });
  };
}
/** Unbound; caller owns dedicated HTTPS ingress and lifecycle. */
export function createPrivateStagingBrowserServer(options: PrivateStagingBrowserOptions) {
  return createNodeRequestServer(
    createPrivateStagingBrowserHandler(options),
    () => new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } }),
    { origin: options.origin, beforeCommit: options.beforeCommit ?? (() => true) },
  );
}
