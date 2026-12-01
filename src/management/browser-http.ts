import { createNodeRequestServer } from '../gateway/node-request-server.ts';

export interface ManagementBrowserHttpOptions {
  /** Trusted, bundled PUBLIC JavaScript build artifact; never credentials or user HTML.
   * Own its versioning/build separately. This server neither bundles nor authenticates it.
   */
  readonly javascript: string;
  /** Optional trusted, compiled PUBLIC stylesheet served at /management/app.css.
   * Defaults to the built-in fixed stylesheet when omitted.
   */
  readonly stylesheet?: string;
  /** Existing application boundary, with its own fresh authentication and IAM.
   * Receives non-static requests unchanged; no SSO-to-proxy authority is inferred.
   */
  readonly application: (request: Request) => Promise<Response>;
}

const document =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenGranter management</title><link rel="stylesheet" href="/management/app.css"></head><body><main id="app"><h1>OpenGranter management</h1><p role="status" aria-live="polite">Loading application. Sign-in and permission checks are required before private data can be shown.</p></main><noscript>JavaScript is required for this management application.</noscript><script type="module" src="/management/app.js"></script></body></html>';
// Fixed public presentation only; no values from requests or model metadata.
const stylesheet = [
  '*, *::before, *::after { box-sizing: border-box; }',
  'html, body { margin: 0; padding: 0; max-width: 100%; }',
  'body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 1rem; line-height: 1.5; color: #0f172a; background: #f8fafc; }',
  '#app { width: 100%; max-width: 64rem; margin: 0 auto; padding: 1rem; min-width: 0; }',
  '.management-model-description { white-space: pre-wrap; overflow-wrap: anywhere; }',
  '#app button, #app input, #app select { font-family: inherit; min-height: 44px; border-radius: 0.375rem; max-width: 100%; }',
  '#app button { min-width: 44px; padding: 0.5rem 0.875rem; font-size: 0.9375rem; font-weight: 600; line-height: 1.25; background: #ffffff; color: #0f172a; border: 1px solid #475569; cursor: pointer; }',
  '#app button:hover:not(:disabled) { background: #f1f5f9; }',
  '#app button:disabled, #app input:disabled { background: #e2e8f0; color: #334155; border-color: #94a3b8; cursor: not-allowed; }',
  '#app input { font-size: 1rem; line-height: 1.4; padding: 0.5rem 0.75rem; background: #ffffff; color: #0f172a; border: 1px solid #475569; }',
  '#app input[aria-invalid="true"] { border-color: #b91c1c; background: #fef2f2; }',
  '#app :focus-visible, #app [tabindex="-1"]:focus { outline: 3px solid #1d4ed8; outline-offset: 2px; }',
  '.og-ops-shell { display: flex; flex-direction: column; gap: 0.875rem; min-width: 0; max-width: 100%; }',
  '.og-ops-title { margin: 0; font-size: 1.5rem; line-height: 1.25; color: #0f172a; }',
  '.og-ops-nav { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: stretch; }',
  '#app button.og-ops-nav-button { background: #ffffff; color: #0f172a; border: 1px solid #64748b; }',
  '#app button.og-ops-nav-button[aria-pressed="true"] { background: #0f172a; color: #ffffff; border-color: #0f172a; }',
  '#app button.og-ops-nav-button[aria-pressed="true"]:hover:not(:disabled) { background: #1e293b; }',
  '.og-ops-notice { margin: 0; padding: 0.625rem 0.875rem; font-size: 0.875rem; color: #334155; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 0.375rem; overflow-wrap: anywhere; }',
  '.og-ops-content { min-width: 0; max-width: 100%; }',
  '.og-cfg-panel, .og-cfg-panel * { min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }',
  '.og-cfg-panel { display: flex; flex-direction: column; gap: 1rem; width: 100%; }',
  '.og-cfg-header { display: flex; flex-direction: column; gap: 0.5rem; }',
  '.og-cfg-title { margin: 0; font-size: 1.375rem; line-height: 1.3; color: #0f172a; }',
  '.og-cfg-readiness-strip { margin: 0; padding: 0.625rem 0.875rem; font-size: 0.875rem; font-weight: 600; color: #0f172a; background: #f1f5f9; border: 1px solid #94a3b8; border-left: 4px solid #475569; border-radius: 0.375rem; }',
  '.og-cfg-banner { margin: 0; padding: 0.75rem 1rem; border-radius: 0.375rem; font-weight: 500; }',
  '.og-cfg-banner-status { background: #eff6ff; color: #1e3a8a; border: 1px solid #bfdbfe; border-left: 4px solid #1d4ed8; }',
  '.og-cfg-banner-alert { background: #fef2f2; color: #7f1d1d; border: 1px solid #fecaca; border-left: 4px solid #b91c1c; }',
  '.og-cfg-banner-warning { background: #fffbeb; color: #78350f; border: 1px solid #fde68a; border-left: 4px solid #b45309; font-weight: 600; }',
  '.og-cfg-card { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 1rem; display: flex; flex-direction: column; gap: 0.875rem; }',
  '.og-cfg-toolbar { display: flex; flex-direction: column; gap: 0.875rem; }',
  '.og-cfg-pub-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; }',
  '.og-cfg-pub-summary { margin: 0; font-weight: 600; color: #0f172a; }',
  '.og-cfg-lookup { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem; }',
  '.og-cfg-field { display: flex; flex-direction: column; gap: 0.375rem; flex: 1 1 12rem; min-width: 0; }',
  '.og-cfg-field-label { font-size: 0.875rem; font-weight: 600; color: #1e293b; }',
  '.og-cfg-input { width: 100%; }',
  '.og-cfg-field-error { margin: 0; font-size: 0.875rem; font-weight: 600; color: #991b1b; }',
  '.og-cfg-revision-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 0.75rem; padding-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; }',
  '.og-cfg-revision-meta { display: flex; flex-direction: column; gap: 0.375rem; }',
  '.og-cfg-subheading { margin: 0; font-size: 1.125rem; line-height: 1.35; color: #0f172a; }',
  '.og-cfg-section-heading { margin: 0.25rem 0 0; font-size: 1rem; line-height: 1.35; color: #1e293b; }',
  '.og-cfg-badge { display: inline-flex; align-items: center; padding: 0.2rem 0.5rem; border-radius: 9999px; font-size: 0.8125rem; font-weight: 600; width: fit-content; max-width: 100%; }',
  '.og-cfg-badge-published { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }',
  '.og-cfg-badge-saved { background: #fef3c7; color: #78350f; border: 1px solid #fcd34d; }',
  '.og-cfg-badge-direct { background: #e0f2fe; color: #0c4a6e; border: 1px solid #7dd3fc; }',
  '.og-cfg-badge-openrouter { background: #ede9fe; color: #4c1d95; border: 1px solid #c4b5fd; }',
  '.og-cfg-noop-note { margin: 0; font-size: 0.875rem; font-weight: 600; color: #14532d; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 0.375rem; padding: 0.5rem 0.75rem; }',
  '#app button.og-cfg-button-primary { background: #1e3a8a; color: #ffffff; border-color: #1e3a8a; }',
  '#app button.og-cfg-button-primary:hover:not(:disabled) { background: #1e40af; }',
  '#app button.og-cfg-button-danger { background: #991b1b; color: #ffffff; border-color: #991b1b; }',
  '#app button.og-cfg-button-danger:hover:not(:disabled) { background: #7f1d1d; }',
  '.og-cfg-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }',
  '.og-cfg-item { padding: 0.75rem; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 0.375rem; display: flex; flex-direction: column; gap: 0.375rem; }',
  '.og-cfg-item-header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }',
  '.og-cfg-code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.875rem; background: #f1f5f9; color: #0f172a; padding: 0.1rem 0.35rem; border-radius: 0.25rem; }',
  '.og-cfg-meta-list { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr)); gap: 0.375rem 0.75rem; font-size: 0.9375rem; }',
  '.og-cfg-meta-pair { display: flex; flex-direction: column; gap: 0.125rem; }',
  '.og-cfg-meta-term { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; margin: 0; }',
  '.og-cfg-meta-value { margin: 0; color: #0f172a; }',
  '.og-cfg-route { padding-top: 0.75rem; border-top: 1px solid #e2e8f0; display: flex; flex-direction: column; gap: 0.625rem; }',
  '.og-cfg-muted { margin: 0; font-size: 0.875rem; color: #334155; }',
  '.og-cfg-boundaries { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 0.875rem 1rem; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.875rem; color: #334155; }',
  '.og-cfg-boundaries p { margin: 0; }',
  '.og-cfg-confirm-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; padding-top: 0.75rem; border-top: 1px solid #cbd5e1; }',
  '@media (min-width: 48rem) { #app { padding: 1.5rem 2rem; } #app button, #app input, #app select { min-height: 36px; } }',
].join('\n');
const policy =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

/** Optional static HTTP entry only. The shell is public and contains no identity/data.
 * There is deliberately no SPA fallback, filesystem resolution, cookie or token bridge.
 */
export function createManagementBrowserHandler(options: ManagementBrowserHttpOptions) {
  const { javascript, application, stylesheet: customStylesheet = stylesheet } = options;
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const script = url.pathname === '/management/app.js';
    const style = url.pathname === '/management/app.css';
    if (!script && !style && url.pathname !== '/management' && url.pathname !== '/management/')
      return application(request);

    const headers = new Headers({
      'cache-control': 'no-store',
      'content-security-policy': policy,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-type': 'text/plain; charset=utf-8',
    });
    function respond(body: string, status: number) {
      return new Response(request.method === 'HEAD' ? null : body, { status, headers });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      headers.set('allow', 'GET, HEAD');
      return respond('Method not allowed', 405);
    }
    // Node drops GET/HEAD bodies before Fetch adaptation: inspect framing as well.
    const length = request.headers.get('content-length');
    if (
      url.search ||
      request.body !== null ||
      request.headers.has('transfer-encoding') ||
      (length !== null && length !== '0')
    )
      return respond('Invalid request', 400);
    headers.set(
      'content-type',
      script
        ? 'text/javascript; charset=utf-8'
        : style
          ? 'text/css; charset=utf-8'
          : 'text/html; charset=utf-8',
    );
    return respond(script ? javascript : style ? customStylesheet : document, 200);
  };
}

/** Caller owns bind address/TLS/ingress/lifetime; this never starts a listener itself. */
export function createManagementBrowserServer(options: ManagementBrowserHttpOptions) {
  return createNodeRequestServer(createManagementBrowserHandler(options));
}
