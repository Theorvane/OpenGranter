import { managementStylesheet } from './builtin-management-css.ts';

const script = `(function () {
  const svgNs = 'http://www.w3.org/2000/svg';
  const tabsContainer = document.getElementById('auth-tabs');
  const tabStandard = document.getElementById('tab-standard');
  const tabSso = document.getElementById('tab-sso');
  const panelStandard = document.getElementById('panel-standard');
  const panelSso = document.getElementById('panel-sso');

  const standardStatusBadge = document.getElementById('standard-status-badge');
  const accountInput = document.getElementById('account-input');
  const passwordInput = document.getElementById('password-input');
  const pwToggle = document.getElementById('pw-toggle');
  const standardStatus = document.getElementById('standard-status');
  const signinBtn = document.getElementById('signin-btn');

  const ssoTabDot = document.getElementById('sso-tab-dot');
  const ssoStatusBadge = document.getElementById('sso-status-badge');
  const ssoProviderTitle = document.getElementById('sso-provider-title');
  const ssoProviderSub = document.getElementById('sso-provider-sub');
  const ssoGuidance = document.getElementById('sso-guidance');
  const ssoStateLabel = document.getElementById('sso-state-label');
  const ssoContinueBtn = document.getElementById('sso-continue-btn');

  const loginView = document.getElementById('login-view');
  const sessionView = document.getElementById('session-view');
  const principalName = document.getElementById('principal-name');
  const principalMethod = document.getElementById('principal-method');
  const modelsCountBadge = document.getElementById('models-count-badge');
  const modelsList = document.getElementById('models-list');
  const sessionStatus = document.getElementById('session-status');
  const signoutBtn = document.getElementById('signout-btn');

  let csrf = '';
  let standardAvailable = true;
  let ssoAvailable = false;

  async function api(path, body) {
    return fetch(path, {
      method: body ? 'POST' : 'GET',
      mode:'same-origin',
      credentials:'same-origin',
      cache:'no-store',
      headers:{
        'x-opengranter-management':'1',
        accept:'application/json',
        ...(body?{'content-type':'application/json'}:{}),
      },
      ...(body?{body:JSON.stringify(body)}:{}),
    });
  }

  function createSvg(width, height, stroke, strokeWidth, children) {
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', stroke);
    svg.setAttribute('stroke-width', String(strokeWidth));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const child of children) {
      const node = document.createElementNS(svgNs, child.tag);
      for (const [k, v] of Object.entries(child.attrs)) node.setAttribute(k, v);
      svg.appendChild(node);
    }
    return svg;
  }

  function createCheckIcon() {
    return createSvg(10, 10, '#3b8251', 2, [{ tag: 'polyline', attrs: { points: '20 6 9 17 4 12' } }]);
  }

  function createErrorIcon() {
    return createSvg(11, 11, '#b44444', 2, [
      { tag: 'line', attrs: { x1: '18', y1: '6', x2: '6', y2: '18' } },
      { tag: 'line', attrs: { x1: '6', y1: '6', x2: '18', y2: '18' } },
    ]);
  }

  function renderErrorInto(container, message) {
    container.classList.remove('is-empty', 'is-hidden');
    const badge = document.createElement('span');
    badge.className = 'badge badge-error';
    badge.appendChild(createErrorIcon());
    badge.appendChild(document.createTextNode(' Error'));
    const msg = document.createElement('span');
    msg.className = 'status-msg';
    msg.textContent = message;
    container.replaceChildren(badge, msg);
  }

  function clearStandardStatus() {
    standardStatus.classList.add('is-empty');
    standardStatus.replaceChildren();
  }

  function clearSessionStatus() {
    sessionStatus.classList.add('is-hidden');
    sessionStatus.replaceChildren();
  }

  function resetPasswordVisibility() {
    passwordInput.type = 'password';
    pwToggle.setAttribute('aria-pressed', 'false');
    pwToggle.setAttribute('aria-label', 'Show password');
  }

  function setActiveTab(tab) {
    const isStandard = tab === 'standard';
    tabsContainer.setAttribute('data-active', isStandard ? 'standard' : 'sso');
    tabStandard.setAttribute('aria-selected', String(isStandard));
    tabSso.setAttribute('aria-selected', String(!isStandard));
    panelStandard.classList.toggle('is-hidden', !isStandard);
    panelSso.classList.toggle('is-hidden', isStandard);
  }

  function applyMethods(methods) {
    standardAvailable = Boolean(methods && methods.standard && methods.standard.enabled);
    ssoAvailable = Boolean(methods && methods.sso && methods.sso.enabled);

    if (standardAvailable) {
      standardStatusBadge.className = 'badge badge-pass';
      standardStatusBadge.replaceChildren(createCheckIcon(), document.createTextNode(' Enabled'));
      signinBtn.disabled = false;
      signinBtn.setAttribute('aria-disabled', 'false');
    } else {
      standardStatusBadge.className = 'badge badge-muted';
      standardStatusBadge.textContent = 'Disabled';
      signinBtn.disabled = true;
      signinBtn.setAttribute('aria-disabled', 'true');
    }

    if (ssoAvailable) {
      ssoTabDot.classList.add('is-ready');
      ssoStatusBadge.className = 'badge badge-pass';
      ssoStatusBadge.replaceChildren(createCheckIcon(), document.createTextNode(' Configured'));
      ssoProviderTitle.textContent = 'Single Sign-On';
      ssoProviderSub.textContent = 'Status: Configured';
      ssoGuidance.textContent = 'Federated operator sign-in is enabled. Continue to authenticate with your configured identity provider.';
      ssoStateLabel.textContent = 'State: Ready';
      ssoContinueBtn.disabled = false;
      ssoContinueBtn.setAttribute('aria-disabled', 'false');
      ssoContinueBtn.textContent = 'Continue with SSO';
    } else {
      ssoTabDot.classList.remove('is-ready');
      ssoStatusBadge.className = 'badge badge-muted';
      ssoStatusBadge.textContent = 'Not configured';
      ssoProviderTitle.textContent = 'External Identity Provider';
      ssoProviderSub.textContent = 'Status: Unconfigured';
      ssoGuidance.textContent = 'SSO is not configured on this instance. Contact your operator or sign in with Standard Authentication.';
      ssoStateLabel.textContent = 'State: Disabled';
      ssoContinueBtn.disabled = true;
      ssoContinueBtn.setAttribute('aria-disabled', 'true');
      ssoContinueBtn.textContent = 'Continue with SSO (Not configured)';
    }
  }

  function renderModels(items) {
    const list = Array.isArray(items) ? items : [];
    const count = list.length;
    modelsCountBadge.className = count > 0 ? 'badge badge-pass' : 'badge badge-muted';
    modelsCountBadge.textContent = count === 1 ? '1 Model' : count + ' Models';

    if (count === 0) {
      const row = document.createElement('li');
      row.className = 'model-row';
      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'model-name';
      name.textContent = 'No permitted models';
      const detail = document.createElement('div');
      detail.className = 'model-route';
      detail.textContent = 'No active models are currently permitted for this principal.';
      info.appendChild(name);
      info.appendChild(detail);
      const badge = document.createElement('span');
      badge.className = 'badge badge-muted';
      badge.textContent = 'Empty';
      row.appendChild(info);
      row.appendChild(badge);
      modelsList.replaceChildren(row);
      return;
    }

    const rows = [];
    for (const model of list) {
      const row = document.createElement('li');
      row.className = 'model-row';
      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'model-name';
      name.textContent = typeof model.id === 'string' ? model.id : '';
      const detail = document.createElement('div');
      detail.className = 'model-route';
      detail.textContent = 'Owner: ' + (typeof model.owned_by === 'string' && model.owned_by ? model.owned_by : 'opengranter');
      info.appendChild(name);
      info.appendChild(detail);
      const badge = document.createElement('span');
      badge.className = 'badge badge-pass';
      badge.textContent = 'Allowed';
      row.appendChild(info);
      row.appendChild(badge);
      rows.push(row);
    }
    modelsList.replaceChildren(...rows);
  }

  async function loadCapabilities() {
    try {
      const res = await api('/management/auth/bootstrap');
      if (!res.ok) {
        applyMethods({ standard: { enabled: true }, sso: { enabled: false } });
        return;
      }
      const payload = await res.json();
      applyMethods(payload.methods);
    } catch {
      applyMethods({ standard: { enabled: true }, sso: { enabled: false } });
    }
  }

  async function refresh() {
    const result = await api('/management/auth/session');
    if (result.status === 401) {
      csrf = '';
      modelsList.replaceChildren();
      clearSessionStatus();
      sessionView.classList.add('is-hidden');
      loginView.classList.remove('is-hidden');
      await loadCapabilities();
      return;
    }
    if (!result.ok) throw new Error();
    const session = await result.json();
    csrf = session.csrf;

    const [meRes, catalogRes] = await Promise.all([
      api('/management/v1/me'),
      api('/management/v1/models'),
    ]);
    if (!meRes.ok || !catalogRes.ok) throw new Error();
    const me = await meRes.json();
    const catalog = await catalogRes.json();

    principalName.textContent = typeof me.principalId === 'string' ? me.principalId : session.principalId;
    principalMethod.textContent = 'AUTH: STANDARD';
    renderModels(catalog.data);
    clearSessionStatus();
    loginView.classList.add('is-hidden');
    sessionView.classList.remove('is-hidden');
  }

  tabStandard.addEventListener('click', function () {
    setActiveTab('standard');
  });

  tabSso.addEventListener('click', function () {
    setActiveTab('sso');
  });

  tabsContainer.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveTab('sso');
      tabSso.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveTab('standard');
      tabStandard.focus();
    }
  });

  pwToggle.addEventListener('click', function () {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    pwToggle.setAttribute('aria-pressed', String(isPassword));
    pwToggle.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
  });

  panelStandard.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!standardAvailable) {
      renderErrorInto(standardStatus, 'Standard authentication is disabled on this instance.');
      return;
    }
    const account = accountInput.value;
    const password = passwordInput.value;
    if (!account || !password) {
      renderErrorInto(standardStatus, 'Access blocked: Operator account and password required');
      if (!account) accountInput.focus();
      else passwordInput.focus();
      return;
    }
    signinBtn.disabled = true;
    clearStandardStatus();
    passwordInput.value = '';
    resetPasswordVisibility();
    try {
      const bootstrap = await api('/management/auth/bootstrap');
      if (!bootstrap.ok) throw new Error();
      const control = await bootstrap.json();
      applyMethods(control.methods);
      const result = await api('/management/auth/login', { account, password, csrf: control.csrf });
      if (!result.ok) throw new Error();
      await refresh();
      signoutBtn.focus();
    } catch {
      renderErrorInto(standardStatus, 'Sign-in unavailable. Check credentials or try again later.');
    } finally {
      passwordInput.value = '';
      resetPasswordVisibility();
      signinBtn.disabled = !standardAvailable;
    }
  });

  ssoContinueBtn.addEventListener('click', function () {
    if (!ssoAvailable) return;
    window.location.assign('/management/auth/sso/login');
  });

  signoutBtn.addEventListener('click', async function () {
    signoutBtn.disabled = true;
    clearSessionStatus();
    try {
      const result = await api('/management/auth/logout', { csrf });
      if (!result.ok) throw new Error();
      setActiveTab('standard');
      clearStandardStatus();
      passwordInput.value = '';
      resetPasswordVisibility();
      await refresh();
      accountInput.focus();
    } catch {
      renderErrorInto(sessionStatus, 'Sign-out could not be confirmed. Refresh to check the session.');
    } finally {
      signoutBtn.disabled = false;
    }
  });

  refresh().catch(function () {
    sessionView.classList.add('is-hidden');
    loginView.classList.remove('is-hidden');
    renderErrorInto(standardStatus, 'Management unavailable.');
  });
})();
`;

const document = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OpenGranter — Management Console</title>
  <link rel="stylesheet" href="/management.css">
</head>
<body>
  <div class="canvas-glows" aria-hidden="true"></div>

  <main class="stage">
    <!-- LOGIN SCREEN -->
    <section class="card" id="login-view" aria-labelledby="login-title">
      <header class="brand-row">
        <div class="brand-lockup">
          <div class="emblem" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round">
              <g class="emblem-rings">
                <circle cx="12" cy="12" r="9" stroke-dasharray="5 3.5" />
                <circle cx="12" cy="12" r="6" stroke-dasharray="3.5 3" />
                <circle cx="12" cy="12" r="3" stroke-dasharray="2 2.5" />
              </g>
            </svg>
          </div>
          <span class="wordmark">OpenGranter</span>
        </div>
        <span class="route-pill">/management</span>
      </header>

      <div class="header-copy">
        <h1 class="title" id="login-title">Unified Built-in<br>Management Login Screen</h1>
        <p class="description">Sign in to access the private LLM routing and IAM console. Authorized operators only.</p>
      </div>

      <div class="auth-body">
        <!-- Segmented Switcher -->
        <div class="tabs" role="tablist" aria-label="Authentication method" data-active="standard" id="auth-tabs">
          <div class="tab-indicator" aria-hidden="true"></div>
          <button
            type="button"
            class="tab-btn"
            role="tab"
            id="tab-standard"
            aria-selected="true"
            aria-controls="panel-standard"
          >Standard Authentication</button>
          <button
            type="button"
            class="tab-btn"
            role="tab"
            id="tab-sso"
            aria-selected="false"
            aria-controls="panel-sso"
          >
            <span class="tab-dot" id="sso-tab-dot" aria-hidden="true"></span>
            <span>SSO Authentication</span>
          </button>
        </div>

        <!-- Panel 1: Standard Authentication (Active Default) -->
        <form id="panel-standard" role="tabpanel" aria-labelledby="tab-standard" novalidate>
          <div class="form-panel">
            <span class="tick tick-tl" aria-hidden="true"></span>
            <span class="tick tick-tr" aria-hidden="true"></span>
            <span class="tick tick-bl" aria-hidden="true"></span>
            <span class="tick tick-br" aria-hidden="true"></span>

            <div class="badge-row">
              <span class="badge badge-secure">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#444444" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
                </svg>
                Secure Access
              </span>
              <span class="badge badge-pass" id="standard-status-badge">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#3b8251" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Enabled
              </span>
            </div>

            <div class="field-group">
              <div class="field">
                <label class="field-label" for="account-input">Account</label>
                <div class="input-wrap">
                  <input
                    class="input"
                    id="account-input"
                    name="account"
                    type="text"
                    autocomplete="username"
                    maxlength="64"
                    placeholder="Enter your operator account"
                    required
                  >
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="password-input">Password</label>
                <div class="input-wrap">
                  <input
                    class="input has-toggle"
                    id="password-input"
                    name="password"
                    type="password"
                    autocomplete="current-password"
                    placeholder="Enter your password"
                    required
                  >
                  <button
                    type="button"
                    class="pw-toggle"
                    id="pw-toggle"
                    aria-label="Show password"
                    aria-pressed="false"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            <!-- Inline Status & Error Feedback Area -->
            <div class="status-area is-empty" id="standard-status" role="status" aria-live="polite"></div>
          </div>

          <button type="submit" class="btn-primary" id="signin-btn">Sign in</button>
        </form>

        <!-- Panel 2: SSO Authentication (OIDC / Keycloak) -->
        <div id="panel-sso" role="tabpanel" aria-labelledby="tab-sso" class="is-hidden">
          <div class="form-panel">
            <span class="tick tick-tl" aria-hidden="true"></span>
            <span class="tick tick-tr" aria-hidden="true"></span>
            <span class="tick tick-bl" aria-hidden="true"></span>
            <span class="tick tick-br" aria-hidden="true"></span>

            <div class="badge-row">
              <span class="badge badge-secure">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#444444" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
                </svg>
                OIDC / Keycloak
              </span>
              <span class="badge badge-muted" id="sso-status-badge">Not configured</span>
            </div>

            <div class="sso-box">
              <div class="sso-provider-row">
                <div>
                  <div class="sso-provider-title" id="sso-provider-title">External Identity Provider</div>
                  <div class="sso-provider-sub" id="sso-provider-sub">Status: Unconfigured</div>
                </div>
              </div>

              <p class="sso-guidance" id="sso-guidance">
                SSO is not configured on this instance. Contact your operator or sign in with Standard Authentication.
              </p>

              <div class="sso-state-switch">
                <span class="sso-state-label" id="sso-state-label">State: Disabled</span>
              </div>
            </div>
          </div>

          <button type="button" class="btn-primary" id="sso-continue-btn" disabled aria-disabled="true">
            Continue with SSO (Not configured)
          </button>
        </div>

        <div class="help-block">
          <p>Operator-enrolled accounts only. Contact your administrator if you need access.</p>
          <p>Remember: This is a sensitive system. Handle with care.</p>
        </div>
      </div>
    </section>

    <!-- POST-LOGIN MINIMAL SUMMARY SHELL -->
    <section class="card is-hidden" id="session-view" aria-labelledby="session-title">
      <header class="brand-row">
        <div class="brand-lockup">
          <div class="emblem" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round">
              <circle cx="12" cy="12" r="9" stroke-dasharray="5 3.5" />
              <circle cx="12" cy="12" r="6" stroke-dasharray="3.5 3" />
              <circle cx="12" cy="12" r="3" stroke-dasharray="2 2.5" />
            </svg>
          </div>
          <span class="wordmark">OpenGranter</span>
        </div>
        <span class="badge badge-pass">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#3b8251" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          Active Session
        </span>
      </header>

      <h1 class="title" id="session-title">Management Session</h1>

      <!-- Signed-in Principal Header / Badge -->
      <div class="principal-header">
        <div>
          <div class="principal-id" id="principal-name"></div>
          <div class="principal-meta" id="principal-method">AUTH: STANDARD</div>
        </div>
        <span class="badge badge-secure">Principal</span>
      </div>

      <!-- Permitted Models List -->
      <div class="form-panel">
        <span class="tick tick-tl" aria-hidden="true"></span>
        <span class="tick tick-tr" aria-hidden="true"></span>
        <span class="tick tick-bl" aria-hidden="true"></span>
        <span class="tick tick-br" aria-hidden="true"></span>

        <div class="badge-row">
          <span class="badge badge-secure">Permitted Models</span>
          <span class="badge badge-muted" id="models-count-badge">0 Models</span>
        </div>

        <ul class="models-list" id="models-list" aria-label="Permitted models"></ul>

        <div class="status-area is-hidden" id="session-status" role="status" aria-live="polite"></div>
      </div>

      <button type="button" class="btn-secondary" id="signout-btn">Sign out</button>
    </section>
  </main>

  <!-- Bottom Monospace Status Line -->
  <footer class="status-bar" aria-label="System status">
    <span class="status-item">
      <span class="status-dot" aria-hidden="true"></span>
      <span>Secure Connection</span>
    </span>

    <span class="status-item">
      <span class="status-dot" aria-hidden="true"></span>
      <span>Management Console</span>
    </span>

    <span class="status-item">
      <span class="status-dot" aria-hidden="true"></span>
      <span>All Systems Operational</span>
    </span>
  </footer>

  <script src="/management.js" defer></script>
</body>
</html>`;

const contentSecurityPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

/** Fixed assets only; private API data is rendered with safe DOM APIs and textContent, never HTML. */
export function managementBrowserResponse(request: Request, origin: string): Response | undefined {
  const url = new URL(request.url);
  if (!['/management', '/management.js', '/management.css'].includes(url.pathname))
    return undefined;
  const html = url.pathname === '/management';
  const css = url.pathname === '/management.css';
  const site = request.headers.get('sec-fetch-site');
  const mode = request.headers.get('sec-fetch-mode');
  const dest = request.headers.get('sec-fetch-dest');
  const valid =
    request.method === 'GET' &&
    !url.search &&
    !url.hash &&
    request.body === null &&
    request.headers.get('host') === new URL(origin).host &&
    !request.headers.has('authorization') &&
    (html
      ? ['none', 'same-origin'].includes(site ?? '') && mode === 'navigate' && dest === 'document'
      : css
        ? site === 'same-origin' && mode === 'no-cors' && dest === 'style'
        : site === 'same-origin' && mode === 'no-cors' && dest === 'script') &&
    (!request.headers.has('origin') || request.headers.get('origin') === origin);
  const headers = {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': html ? 'strict-origin' : 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy': contentSecurityPolicy,
    'content-type': html
      ? 'text/html; charset=utf-8'
      : css
        ? 'text/css; charset=utf-8'
        : 'application/javascript; charset=utf-8',
  };
  const body = html ? document : css ? managementStylesheet : script;
  return new Response(valid ? body : '', {
    status: valid ? 200 : 403,
    headers,
  });
}
