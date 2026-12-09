import type { CatalogElement } from './catalog-view.ts';
export interface PrivateStagingBrowserPorts {
  readonly request: (
    path: string,
    init?: RequestInit & { cache?: 'no-store' },
  ) => Promise<Response>;
  readonly now?: () => number;
}
/** Separate cookie-session consumer. No bearer, storage, global grant API or mutations. */
export function mountPrivateStagingBrowser(
  root: CatalogElement,
  options: PrivateStagingBrowserPorts,
) {
  const { request, now = Date.now } = options;
  let revision = 0;
  let disposed = false;
  let abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expiresAt = 0;
  let csrf = '';
  function clear() {
    revision++;
    abort.abort();
    abort = new AbortController();
    if (timer) clearTimeout(timer);
    timer = undefined;
    expiresAt = 0;
    csrf = '';
    root.replaceChildren();
  }
  function node(tag: string, value?: string) {
    const element = root.ownerDocument.createElement(tag);
    if (value !== undefined) element.textContent = value;
    return element;
  }
  async function call(path: string, init: RequestInit = {}) {
    return request(path, {
      ...init,
      method: 'GET',
      cache: 'no-store',
      signal: abort.signal,
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      headers: { accept: 'application/json', 'x-og-staging-read': '1', ...init.headers },
    });
  }
  function button(label: string, action: () => void) {
    const element = node('button', label);
    element.setAttribute('type', 'button');
    const current = revision;
    element.addEventListener('click', () => {
      if (!disposed && revision === current) action();
    });
    return element;
  }
  async function signedOut(current: number) {
    const response = await call('/management/auth/bootstrap');
    const data: unknown = await response.json();
    if (
      disposed ||
      revision !== current ||
      response.status !== 200 ||
      typeof data !== 'object' ||
      data === null ||
      !('csrf' in data) ||
      typeof data.csrf !== 'string' ||
      data.csrf.length > 256
    )
      return;
    const form = node('form');
    form.setAttribute('method', 'post');
    form.setAttribute('action', '/management/auth/login');
    const field = node('input');
    field.setAttribute('type', 'hidden');
    field.setAttribute('name', 'csrf');
    field.setAttribute('value', data.csrf);
    const submit = node('button', 'Sign in to isolated staging');
    submit.setAttribute('type', 'submit');
    form.append(field, submit);
    root.replaceChildren(
      node('h1', 'OpenGranter private staging'),
      node('p', 'Login expires after 120 seconds. Use only the approved synthetic identity.'),
      form,
    );
  }
  async function refresh() {
    if (disposed) return;
    clear();
    const current = revision;
    try {
      const response = await call('/management/auth/session');
      if (disposed || current !== revision) return;
      if (response.status === 401) {
        await signedOut(current);
        return;
      }
      const data: unknown = await response.json();
      if (disposed || current !== revision) return;
      if (
        response.status !== 200 ||
        typeof data !== 'object' ||
        data === null ||
        !('principalId' in data) ||
        typeof data.principalId !== 'string' ||
        !('expiresAt' in data) ||
        typeof data.expiresAt !== 'number' ||
        !Number.isFinite(data.expiresAt) ||
        data.expiresAt <= now() ||
        !('csrf' in data) ||
        typeof data.csrf !== 'string'
      )
        throw new Error();
      expiresAt = data.expiresAt;
      csrf = data.csrf;
      timer = setTimeout(
        () => {
          clear();
          root.append(node('p', 'Session expired. Reload to sign in.'));
        },
        Math.min(300000, expiresAt - now()),
      );
      const content = node('section');
      async function read(path: string) {
        const generation = revision;
        content.replaceChildren();
        try {
          const result = await call(path);
          // Revalidate cross-tab logout/current identity before accepting a completion.
          const status = await call('/management/auth/session');
          const session: unknown = await status.json();
          if (disposed || revision !== generation) return;
          if (
            result.status !== 200 ||
            status.status !== 200 ||
            now() >= expiresAt ||
            typeof session !== 'object' ||
            session === null ||
            !('csrf' in session) ||
            session.csrf !== csrf
          ) {
            clear();
            root.append(node('p', 'Session unavailable. Reload to sign in.'));
            return;
          }
          const value: unknown = await result.json();
          if (disposed || revision !== generation || now() >= expiresAt) return;
          // Only public-boundary JSON is rendered, as text, never issuer/token data or HTML.
          content.append(node('pre', JSON.stringify(value, null, 2)));
          if (
            path === '/management/v1/models' &&
            typeof value === 'object' &&
            value !== null &&
            'data' in value &&
            Array.isArray(value.data)
          )
            for (const model of value.data) {
              if (
                typeof model === 'object' &&
                model !== null &&
                'id' in model &&
                typeof model.id === 'string' &&
                !model.id.includes('/')
              ) {
                const id = model.id;
                content.append(
                  button(`Details: ${id}`, () => {
                    void read(`/management/v1/models/${encodeURIComponent(id)}`);
                  }),
                );
              }
            }
        } catch {
          if (!disposed && generation === revision) {
            clear();
            root.append(node('p', 'Session unavailable. Reload to sign in.'));
          }
        }
      }
      const logout = button('Sign out', () => {
        const token = csrf;
        clear();
        const generation = revision;
        const unavailable = () => {
          if (!disposed && generation === revision)
            root.replaceChildren(node('p', 'Sign-out unavailable. Close this page and retry.'));
        };
        root.append(node('p', 'Signing out…'));
        void request('/management/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          mode: 'same-origin',
          redirect: 'error',
          headers: { 'x-csrf-token': token },
          body: '',
        }).then((response) => {
          if (!disposed && generation === revision) {
            if (response.status === 204) void refresh();
            else unavailable();
          }
        }, unavailable);
      });
      root.replaceChildren(
        node('h1', 'OpenGranter private staging'),
        node('p', data.principalId),
        logout,
        button('Models', () => {
          void read('/management/v1/models');
        }),
        content,
      );
    } catch {
      if (!disposed && current === revision)
        root.replaceChildren(node('p', 'Private staging unavailable.'));
    }
  }
  return Object.freeze({
    refresh,
    dispose() {
      disposed = true;
      clear();
    },
  });
}
