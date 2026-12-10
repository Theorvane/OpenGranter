const script = `
const status = document.querySelector('#status');
const form = document.querySelector('form');
const logout = document.querySelector('#logout');
const models = document.querySelector('#models');
let csrf = '';
async function api(path, body) {
  return fetch(path, { method: body ? 'POST' : 'GET', mode:'same-origin', credentials:'same-origin', cache:'no-store',
    headers:{'x-opengranter-management':'1',accept:'application/json',...(body?{'content-type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}) });
}
async function refresh() {
  const result = await api('/management/auth/session');
  if (result.status === 401) { csrf='';form.hidden=false;logout.hidden=true;models.textContent='';status.textContent='Sign in with an operator-enrolled account.';return; }
  if (!result.ok) throw new Error();
  const session = await result.json();csrf=session.csrf;status.textContent='Signed in as '+session.principalId;form.hidden=true;logout.hidden=false;
  const catalog = await api('/management/v1/models');
  if (!catalog.ok) throw new Error();
  const value = await catalog.json();models.textContent=value.data.map(model=>model.id).join('\\n') || 'No permitted models.';
}
form.addEventListener('submit', async event => {
  event.preventDefault();const submit=form.querySelector('button');submit.disabled=true;
  try {
    const bootstrap=await api('/management/auth/bootstrap');if(!bootstrap.ok)throw new Error();
    const control=await bootstrap.json();
    const account=form.elements.namedItem('account').value;const password=form.elements.namedItem('password').value;
    form.elements.namedItem('password').value='';
    const result=await api('/management/auth/login',{account,password,csrf:control.csrf});
    if(!result.ok)throw new Error();await refresh();
  } catch { status.textContent='Sign-in unavailable. Check credentials or try again later.'; }
  finally {form.elements.namedItem('password').value='';submit.disabled=false;}
});
logout.addEventListener('click',async()=>{
  logout.disabled=true;
  try {const result=await api('/management/auth/logout',{csrf});if(!result.ok)throw new Error();await refresh();}
  catch {status.textContent='Sign-out could not be confirmed. Refresh to check the session.';models.textContent='';}
  finally {logout.disabled=false;}
});
refresh().catch(()=>{status.textContent='Management unavailable.';models.textContent='';});
`;
const document = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenGranter Management</title><body><main><h1>OpenGranter Management</h1><p>Built-in authentication</p><p id="status" role="status">Checking session…</p><form hidden><p><label>Account <input name="account" autocomplete="username" required maxlength="64"></label></p><p><label>Password <input name="password" type="password" autocomplete="current-password" required></label></p><button type="submit">Sign in</button></form><button id="logout" hidden>Sign out</button><pre id="models"></pre></main><script src="/management.js" defer></script></body></html>`;

/** Fixed assets only; private API data is rendered with textContent, never HTML. */
export function managementBrowserResponse(request: Request, origin: string): Response | undefined {
  const url = new URL(request.url);
  if (!['/management', '/management.js'].includes(url.pathname)) return undefined;
  const html = url.pathname === '/management';
  const site = request.headers.get('sec-fetch-site');
  const valid =
    request.method === 'GET' &&
    !url.search &&
    !url.hash &&
    request.body === null &&
    request.headers.get('host') === new URL(origin).host &&
    !request.headers.has('authorization') &&
    (html
      ? ['none', 'same-origin'].includes(site ?? '') &&
        request.headers.get('sec-fetch-mode') === 'navigate' &&
        request.headers.get('sec-fetch-dest') === 'document'
      : site === 'same-origin' &&
        request.headers.get('sec-fetch-mode') === 'no-cors' &&
        request.headers.get('sec-fetch-dest') === 'script') &&
    (!request.headers.has('origin') || request.headers.get('origin') === origin);
  const headers = {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': html ? 'strict-origin' : 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy':
      "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'content-type': html ? 'text/html; charset=utf-8' : 'application/javascript; charset=utf-8',
  };
  return new Response(valid ? (html ? document : script) : '', {
    status: valid ? 200 : 403,
    headers,
  });
}
