/**
 * Built-in /management admin dashboard.
 *
 * This function is serialized with Function.prototype.toString() into /management.js, so it
 * must stay self-contained: no imports, no module-scope values, only erasable type syntax.
 * Every browser capability arrives through `env`, which keeps it testable with a fake DOM.
 * All text is written with textContent; no HTML parsing, inline styles or handlers are used.
 */

export interface DashboardEvent {
  preventDefault(): void;
  readonly key?: string;
}
export interface DashboardNode {
  textContent: string | null;
  value: string;
  disabled: boolean;
  type: string;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(...nodes: (DashboardNode | string)[]): void;
  replaceChildren(...nodes: DashboardNode[]): void;
  addEventListener(type: string, listener: (event: DashboardEvent) => void): void;
  focus(): void;
}
export interface DashboardDocument {
  createElement(tag: string): DashboardNode;
  createElementNS(namespace: string, tag: string): DashboardNode;
}
export interface DashboardResponse {
  readonly status: number;
  readonly ok: boolean;
  json(): Promise<unknown>;
  text(): Promise<string>;
  readonly headers: { get(name: string): string | null };
}
export interface DashboardSession {
  readonly principalId: string;
  readonly authMethod: 'standard' | 'sso';
  readonly capabilities: {
    readonly usage: boolean;
    readonly audit: boolean;
    readonly routingConfiguration: boolean;
    readonly approvedRegistry: boolean;
    readonly tokenWrites: boolean;
    readonly routingWrites: boolean;
  };
}
export interface DashboardEnv {
  readonly document: DashboardDocument;
  readonly root: DashboardNode;
  /** Same-origin private request; the host adds markers and the session CSRF header. */
  readonly request: (
    path: string,
    init?: { readonly method: 'POST'; readonly body: unknown },
  ) => Promise<DashboardResponse>;
  readonly now: () => number;
  readonly unauthorized: () => void;
  readonly signOut: () => void;
  readonly download: (filename: string, text: string) => void;
  readonly copy: (text: string) => Promise<void>;
}
export interface DashboardController {
  open(session: DashboardSession): void;
  close(): void;
  clearSecrets(): void;
}

export function mountManagementDashboard(env: DashboardEnv): DashboardController {
  const doc = env.document;
  const svgNs = 'http://www.w3.org/2000/svg';
  type Child = DashboardNode | string | null | undefined | false;
  type Json = Record<string, unknown>;
  type ViewId = 'overview' | 'models' | 'routing' | 'tokens' | 'history' | 'account';
  type Load<T> =
    | { readonly state: 'idle' | 'loading' }
    | { readonly state: 'ready'; readonly data: T }
    | { readonly state: 'error'; readonly status: number };
  type Settled =
    | { readonly state: 'idle' }
    | { readonly state: 'ready'; readonly data: unknown }
    | { readonly state: 'error'; readonly status: number };

  const views: readonly { id: ViewId; label: string; route: string; subtitle: string }[] = [
    {
      id: 'overview',
      label: 'Overview',
      route: '/overview',
      subtitle: 'Observed usage, authorized models and capability boundaries for this session.',
    },
    {
      id: 'models',
      label: 'Models',
      route: '/models',
      subtitle: 'IAM-filtered catalog with administrator-published metadata.',
    },
    {
      id: 'routing',
      label: 'Providers & Routing',
      route: '/routing',
      subtitle: 'Owned routing revisions, registered destinations and ordered candidates.',
    },
    {
      id: 'tokens',
      label: 'Proxy Tokens',
      route: '/proxy-tokens',
      subtitle: 'Issue and revoke proxy credentials under iam:Manage.',
    },
    {
      id: 'history',
      label: 'Usage & Audit',
      route: '/history',
      subtitle: 'Paginated usage ledger and gateway audit history with current-page export.',
    },
    {
      id: 'account',
      label: 'Account',
      route: '/account',
      subtitle: 'Signed-in principal, session policy and operational boundaries.',
    },
  ];

  let session: DashboardSession | undefined;
  let epoch = 0;
  let view: ViewId = 'overview';
  let models: Load<Json[]> = { state: 'idle' };
  let overviewUsage: Load<Json[]> = { state: 'idle' };
  let publication: Load<Json> = { state: 'idle' };
  let modelDetail: { alias: string; load: Load<Json> } | undefined;
  let modelFilter = { search: '', input: '', parameter: '' };
  let historyMode: 'usage' | 'audit' = 'usage';
  let historyFilters = { principal: '', model: '', requestId: '', from: '', to: '' };
  let historyCursor: string | null = null;
  let historyCursors: (string | null)[] = [];
  let historyPage: Load<{ data: Json[]; nextCursor: string | null }> = { state: 'idle' };
  let revisions: Load<Json[]> = { state: 'idle' };
  let inspected: { revision: number; load: Load<Json> } | undefined;
  let registry: Load<Json> = { state: 'idle' };
  /** Advanced whenever secrets are cleared; a late issuance response must match to be shown. */
  let secretEpoch = 0;
  let issuedSecret: { credentialId: string; token: string } | undefined;
  let tokenNotice: { tone: 'pass' | 'error' | 'info'; text: string } | undefined;
  let routingNotice: { tone: 'pass' | 'error' | 'info'; text: string } | undefined;
  let pendingIssue: { principalId: string; expiresAt: number } | undefined;
  let pendingRevoke: string | undefined;
  let pendingPublish:
    | { revision: number; expectedRevision: number | null; expectedGeneration: number }
    | undefined;
  let createDraft = '';
  let busy = false;

  // ---------- small safe helpers ----------
  function el(tag: string, className?: string, ...children: Child[]): DashboardNode {
    const node = doc.createElement(tag);
    if (className) node.setAttribute('class', className);
    for (const child of children) if (child) node.append(child);
    return node;
  }
  function text(tag: string, className: string | undefined, value: string): DashboardNode {
    const node = el(tag, className);
    node.textContent = value;
    return node;
  }
  function svg(tag: string, attributes: Record<string, string>): DashboardNode {
    const node = doc.createElementNS(svgNs, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }
  function button(label: string, className: string, onClick: () => void): DashboardNode {
    const node = text('button', className, label);
    node.setAttribute('type', 'button');
    node.addEventListener('click', (event) => {
      event.preventDefault();
      onClick();
    });
    return node;
  }
  function badge(label: string, tone: 'pass' | 'error' | 'muted' | 'secure' | 'dashed') {
    return text('span', `badge badge-${tone}`, label);
  }
  function ticks(node: DashboardNode): DashboardNode {
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const tick = el('span', `tick tick-${corner}`);
      tick.setAttribute('aria-hidden', 'true');
      node.append(tick);
    }
    return node;
  }
  function panel(className: string, ...children: Child[]): DashboardNode {
    return ticks(el('div', `form-panel ${className}`.trim(), ...children));
  }
  function card(title: string, tag: string | undefined, ...children: Child[]): DashboardNode {
    const head = el('div', 'dash-card-head', text('h2', 'dash-card-title', title));
    if (tag) head.append(text('span', 'dash-card-tag', tag));
    return el('section', 'dash-card', head, ...children);
  }
  function field(label: string, input: DashboardNode, hint?: string): DashboardNode {
    const id = `dash-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${++fieldSeq}`;
    input.setAttribute('id', id);
    const caption = text('label', 'field-label', label);
    caption.setAttribute('for', id);
    return el('div', 'field', caption, input, hint ? text('span', 'field-hint', hint) : null);
  }
  let fieldSeq = 0;
  function input(value: string, placeholder: string, type = 'text'): DashboardNode {
    const node = el('input', 'input');
    node.type = type;
    node.value = value;
    node.setAttribute('placeholder', placeholder);
    node.setAttribute('autocomplete', 'off');
    return node;
  }
  function obj(value: unknown): Json | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Json)
      : undefined;
  }
  function str(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
  }
  function num(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }
  function list(value: unknown): Json[] {
    return Array.isArray(value)
      ? value.map(obj).filter((item): item is Json => item !== undefined)
      : [];
  }
  function strings(value: unknown): string[] {
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  }
  function integer(value: number): string {
    const digits = String(Math.trunc(Math.abs(value)));
    let out = '';
    for (let index = 0; index < digits.length; index++) {
      if (index > 0 && (digits.length - index) % 3 === 0) out += ',';
      out += digits[index];
    }
    return (value < 0 ? '-' : '') + out;
  }
  function utc(ms: unknown): string {
    const value = num(ms);
    if (value === undefined) return 'Unknown';
    return `${new Date(value).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  }
  /** Sum validated decimal strings per currency without floating-point money. */
  function moneyTotals(rows: readonly Json[], key: 'estimatedCost' | 'upstreamBilledCost'): string {
    const totals = new Map<string, { units: bigint; scale: number }>();
    let counted = 0;
    for (const row of rows) {
      const cost = obj(row[key]);
      const amount = str(cost?.amountDecimal);
      const currency = str(cost?.currency);
      if (!amount || !currency || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(amount)) continue;
      counted++;
      const [whole = '0', fraction = ''] = amount.split('.');
      const previous = totals.get(currency) ?? { units: 0n, scale: 0 };
      const scale = Math.max(previous.scale, fraction.length);
      totals.set(currency, {
        units:
          previous.units * 10n ** BigInt(scale - previous.scale) +
          BigInt(whole + fraction) * 10n ** BigInt(scale - fraction.length),
        scale,
      });
    }
    if (counted === 0) return 'None reported';
    return [...totals.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([currency, { units, scale }]) => {
        const digits = units.toString().padStart(scale + 1, '0');
        const decimal =
          scale === 0
            ? digits
            : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
                .replace(/0+$/, '')
                .replace(/\.$/, '');
        return `${decimal} ${currency}`;
      })
      .join(' · ');
  }
  function statusMessage(status: number, subject: string): { label: string; detail: string } {
    if (status === 403)
      return { label: 'Denied', detail: `Your IAM policy does not allow ${subject}.` };
    if (status === 404)
      return { label: 'Not available', detail: `${subject} is not configured on this runtime.` };
    if (status === 400)
      return { label: 'Invalid', detail: 'The request was rejected. Check the filters.' };
    if (status === 409)
      return {
        label: 'Conflict',
        detail: 'Publication changed since it was read. Refresh and review again.',
      };
    return {
      label: 'Unavailable',
      detail: `${subject} is unavailable: backend, database grant or durable audit not ready.`,
    };
  }
  function errorState(status: number, subject: string): DashboardNode {
    const message = statusMessage(status, subject);
    const node = el(
      'div',
      status === 404 ? 'dash-state' : 'dash-state is-error',
      badge(message.label, status === 404 ? 'dashed' : 'error'),
      text('span', 'dash-state-text', message.detail),
    );
    node.setAttribute('role', 'status');
    return node;
  }
  function emptyState(label: string, detail: string): DashboardNode {
    return el('div', 'dash-state', badge(label, 'dashed'), text('span', 'dash-state-text', detail));
  }
  function loadingState(): DashboardNode {
    return el('div', 'dash-state', badge('Loading', 'muted'), text('span', 'dash-state-text', '…'));
  }
  function notice(value: { tone: 'pass' | 'error' | 'info'; text: string } | undefined) {
    if (!value) return null;
    const node = el(
      'div',
      `dash-notice is-${value.tone}`,
      badge(
        value.tone === 'pass' ? 'Done' : value.tone === 'error' ? 'Error' : 'Info',
        value.tone === 'pass' ? 'pass' : value.tone === 'error' ? 'error' : 'muted',
      ),
      text('span', 'dash-state-text', value.text),
    );
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    return node;
  }
  function table(headers: readonly string[], rows: readonly Child[][]): DashboardNode {
    const head = el('tr', undefined);
    for (const header of headers) {
      const cell = text('th', undefined, header);
      cell.setAttribute('scope', 'col');
      head.append(cell);
    }
    const body = el('tbody', undefined);
    for (const row of rows) {
      const tr = el('tr', undefined);
      for (const value of row) {
        const cell = el('td', undefined);
        if (value) cell.append(value);
        tr.append(cell);
      }
      body.append(tr);
    }
    return el(
      'div',
      'dash-table-wrap',
      el('table', 'dash-table', el('thead', undefined, head), body),
    );
  }
  function mono(value: string): DashboardNode {
    return text('span', 'mono', value);
  }
  function definitions(pairs: readonly [string, Child][]): DashboardNode {
    const dl = el('dl', 'dash-dl');
    for (const [term, value] of pairs) {
      dl.append(el('div', 'dash-dl-row', text('dt', undefined, term), el('dd', undefined, value)));
    }
    return dl;
  }

  // ---------- data ----------
  async function read(path: string, body?: unknown): Promise<Settled> {
    const started = epoch;
    try {
      const response = await env.request(
        path,
        body === undefined ? undefined : { method: 'POST', body },
      );
      if (started !== epoch) return { state: 'idle' };
      if (response.status === 401) {
        env.unauthorized();
        return { state: 'idle' };
      }
      if (!response.ok) return { state: 'error', status: response.status };
      const data = await response.json();
      return started === epoch ? { state: 'ready', data } : { state: 'idle' };
    } catch {
      return started === epoch ? { state: 'error', status: 503 } : { state: 'idle' };
    }
  }
  function current(started: number): boolean {
    return started === epoch && session !== undefined;
  }
  async function loadModels() {
    const started = epoch;
    models = { state: 'loading' };
    render();
    const result = await read('/management/v1/models');
    if (!current(started) || result.state === 'idle') return;
    models =
      result.state === 'ready' ? { state: 'ready', data: list(obj(result.data)?.data) } : result;
    render();
  }
  async function loadOverviewUsage() {
    const started = epoch;
    if (!session?.capabilities.usage) {
      overviewUsage = { state: 'error', status: 404 };
      return;
    }
    overviewUsage = { state: 'loading' };
    const result = await read('/management/v1/usage?limit=100');
    if (!current(started) || result.state === 'idle') return;
    overviewUsage =
      result.state === 'ready' ? { state: 'ready', data: list(obj(result.data)?.data) } : result;
    render();
  }
  async function loadPublication() {
    const started = epoch;
    if (!session?.capabilities.routingConfiguration) {
      publication = { state: 'error', status: 404 };
      return;
    }
    publication = { state: 'loading' };
    const result = await read('/management/v1/routing-configurations/read', { revision: null });
    if (!current(started) || result.state === 'idle') return;
    publication =
      result.state === 'ready'
        ? { state: 'ready', data: obj(obj(result.data)?.publication) ?? {} }
        : result;
    render();
  }
  async function loadRevisions() {
    const started = epoch;
    if (!session?.capabilities.routingConfiguration) {
      revisions = { state: 'error', status: 404 };
      return;
    }
    revisions = { state: 'loading' };
    render();
    const result = await read('/management/v1/routing-configurations/read', {
      view: 'revisions',
      limit: 20,
      cursor: null,
    });
    if (!current(started) || result.state === 'idle') return;
    revisions =
      result.state === 'ready'
        ? { state: 'ready', data: list(obj(result.data)?.revisions) }
        : result;
    render();
  }
  async function inspect(revision: number) {
    const started = epoch;
    inspected = { revision, load: { state: 'loading' } };
    render();
    const result = await read('/management/v1/routing-configurations/read', { revision });
    if (!current(started) || result.state === 'idle') return;
    inspected = {
      revision,
      load: result.state === 'ready' ? { state: 'ready', data: obj(result.data) ?? {} } : result,
    };
    render();
  }
  async function loadRegistry() {
    const started = epoch;
    registry = { state: 'loading' };
    render();
    const result = await read('/management/v1/routing-configurations/read', {
      view: 'approved-registry',
    });
    if (!current(started) || result.state === 'idle') return;
    registry =
      result.state === 'ready'
        ? { state: 'ready', data: obj(obj(result.data)?.registry) ?? {} }
        : result;
    render();
  }
  async function openModel(alias: string) {
    const started = epoch;
    modelDetail = { alias, load: { state: 'loading' } };
    render();
    const result = await read(`/management/v1/models/${encodeURIComponent(alias)}`);
    if (!current(started) || result.state === 'idle') return;
    modelDetail = {
      alias,
      load: result.state === 'ready' ? { state: 'ready', data: obj(result.data) ?? {} } : result,
    };
    render();
  }
  function historyQuery(format: 'json' | 'csv'): string {
    const params: string[] = ['limit=25'];
    const add = (key: string, value: string) => {
      if (value.trim()) params.push(`${key}=${encodeURIComponent(value.trim())}`);
    };
    add('principal_id', historyFilters.principal);
    add('model', historyFilters.model);
    add('request_id', historyFilters.requestId);
    add('from_ms', historyFilters.from);
    add('to_ms', historyFilters.to);
    if (historyCursor) params.push(`cursor=${encodeURIComponent(historyCursor)}`);
    if (format === 'csv') params.push('format=csv');
    return `/management/v1/${historyMode}?${params.join('&')}`;
  }
  async function loadHistory() {
    const started = epoch;
    if (!session?.capabilities[historyMode]) {
      historyPage = { state: 'error', status: 404 };
      render();
      return;
    }
    historyPage = { state: 'loading' };
    render();
    const result = await read(historyQuery('json'));
    if (!current(started) || result.state === 'idle') return;
    if (result.state === 'ready') {
      const body = obj(result.data);
      historyPage = {
        state: 'ready',
        data: { data: list(body?.data), nextCursor: str(body?.next_cursor) ?? null },
      };
    } else historyPage = result;
    render();
  }
  async function exportHistory() {
    const started = epoch;
    try {
      const response = await env.request(historyQuery('csv'));
      if (!current(started)) return;
      if (response.status === 401) {
        env.unauthorized();
        return;
      }
      if (!response.ok) {
        historyPage = { state: 'error', status: response.status };
        render();
        return;
      }
      env.download(`${historyMode}-current-page.csv`, await response.text());
    } catch {
      historyPage = { state: 'error', status: 503 };
      render();
    }
  }
  async function mutate(path: string, body: unknown): Promise<Settled> {
    busy = true;
    render();
    try {
      return await read(path, body);
    } finally {
      busy = false;
    }
  }

  // ---------- shell ----------
  const rail = el('nav', 'console-nav');
  rail.setAttribute('aria-label', 'Management sections');
  const titleNode = text('h1', 'console-title', 'Overview');
  const routeNode = text('span', 'route-pill', '/management/overview');
  const subtitleNode = text('p', 'console-subtitle', '');
  const principalNode = text('span', 'console-principal mono', '');
  principalNode.setAttribute('id', 'principal-name');
  const methodNode = text('span', 'badge badge-secure', 'AUTH: STANDARD');
  methodNode.setAttribute('id', 'principal-method');
  const signOutNode = button('Sign out', 'btn-secondary btn-compact', () => env.signOut());
  signOutNode.setAttribute('id', 'signout-btn');
  const content = el('div', 'console-content');
  content.setAttribute('id', 'console-content');
  const emblem = svg('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: '#ffffff',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
  });
  for (const [r, dash] of [
    ['9', '5 3.5'],
    ['6', '3.5 3'],
    ['3', '2 2.5'],
  ] as const)
    emblem.append(svg('circle', { cx: '12', cy: '12', r, 'stroke-dasharray': dash }));
  const brand = el(
    'div',
    'console-brand',
    el('div', 'emblem', emblem),
    text('span', 'wordmark', 'OpenGranter'),
  );
  const shell = el(
    'div',
    'console-shell',
    el(
      'aside',
      'console-rail',
      brand,
      rail,
      text('p', 'console-rail-foot mono', 'BUILT-IN SESSION'),
    ),
    el(
      'div',
      'console-main',
      el(
        'header',
        'console-topbar',
        el(
          'div',
          'console-heading',
          el('div', 'console-title-row', titleNode, routeNode),
          subtitleNode,
        ),
        el('div', 'console-identity', principalNode, methodNode, signOutNode),
      ),
      content,
    ),
  );
  const navButtons = new Map<ViewId, DashboardNode>();
  for (const item of views) {
    const node = button(item.label, 'console-nav-btn', () => navigate(item.id));
    node.setAttribute('data-view', item.id);
    navButtons.set(item.id, node);
    rail.append(node);
  }

  function navigate(next: ViewId) {
    if (next !== view) {
      secretEpoch++;
      issuedSecret = undefined;
      pendingIssue = undefined;
      pendingRevoke = undefined;
      pendingPublish = undefined;
      // Keep a notice produced while away until the tokens view has shown it.
      if (view === 'tokens') tokenNotice = undefined;
      routingNotice = undefined;
    }
    view = next;
    if (next === 'models' && models.state === 'idle') void loadModels();
    if (next === 'routing' && revisions.state === 'idle') void loadRevisions();
    if (next === 'history' && historyPage.state === 'idle') void loadHistory();
    render();
    navButtons.get(next)?.focus();
  }

  // ---------- views ----------
  function providerBar(rows: readonly Json[]): DashboardNode {
    const fixed: Record<string, number> = { openai: 1, anthropic: 2, google: 3, openrouter: 4 };
    const buckets = new Map<string, { tokens: number; requests: number }>();
    let total = 0;
    let excluded = 0;
    for (const row of rows) {
      const usage = obj(row.usage);
      const tokens = num(usage?.totalTokens);
      const status = str(usage?.status);
      if (tokens === undefined || (status !== 'reported' && status !== 'partial')) {
        excluded++;
        continue;
      }
      const provider = str(row.actualInferenceProviderId) ?? 'unattributed';
      const bucket = buckets.get(provider) ?? { tokens: 0, requests: 0 };
      bucket.tokens += tokens;
      bucket.requests += 1;
      buckets.set(provider, bucket);
      total += tokens;
    }
    const used = new Set<number>();
    const slots = new Map<string, number>();
    for (const provider of [...buckets.keys()].sort()) {
      const known = fixed[provider];
      if (known !== undefined) {
        slots.set(provider, known);
        used.add(known);
      }
    }
    for (const provider of [...buckets.keys()].sort()) {
      if (slots.has(provider)) continue;
      let slot = 0;
      for (let candidate = 5; candidate <= 8; candidate++)
        if (!used.has(candidate)) {
          slot = candidate;
          break;
        }
      slots.set(provider, slot);
      if (slot) used.add(slot);
    }
    const segments = [...buckets.entries()]
      .map(([provider, bucket]) => ({ provider, ...bucket, slot: slots.get(provider) ?? 0 }))
      .sort((a, b) => b.tokens - a.tokens || (a.provider < b.provider ? -1 : 1));
    const figure = el('div', 'dash-bar-frame');
    const header = el(
      'div',
      'dash-bar-meta mono',
      text(
        'span',
        undefined,
        `${integer(total)} observed tokens · ${segments.length} providers · ${rows.length - excluded} reported records`,
      ),
      text('span', undefined, 'Total quota: not available'),
    );
    const chart = svg('svg', {
      viewBox: '0 0 1000 12',
      preserveAspectRatio: 'none',
      class: 'dash-bar',
      role: 'img',
      'aria-label': `Observed tokens by inference provider, ${integer(total)} total`,
    });
    if (total === 0) {
      chart.append(
        svg('rect', { x: '0', y: '0', width: '1000', height: '12', rx: '4', class: 'seg-empty' }),
      );
    } else {
      let x = 0;
      const gap = segments.length > 1 ? 2 : 0;
      const available = 1000 - gap * (segments.length - 1);
      segments.forEach((segment, index) => {
        const width =
          index === segments.length - 1
            ? 1000 - x
            : Math.max(1, Math.round((segment.tokens / total) * available));
        const rect = svg('rect', {
          x: String(x),
          y: '0',
          width: String(Math.max(0, width)),
          height: '12',
          rx: '2',
          class: segment.slot ? `seg seg-${segment.slot}` : 'seg seg-other',
        });
        const tip = svg('title', {});
        tip.textContent = `${segment.provider}: ${integer(segment.tokens)} tokens, ${segment.requests} requests`;
        rect.append(tip);
        chart.append(rect);
        x += width + gap;
      });
    }
    const legend = el('ul', 'dash-legend');
    for (const segment of segments) {
      legend.append(
        el(
          'li',
          'dash-legend-item',
          el('span', segment.slot ? `swatch swatch-${segment.slot}` : 'swatch swatch-other'),
          text('span', 'dash-legend-label', segment.provider),
          text(
            'span',
            'dash-legend-value mono',
            `${integer(segment.tokens)} tok · ${segment.requests} req · ${total ? ((segment.tokens / total) * 100).toFixed(1) : '0.0'}%`,
          ),
        ),
      );
    }
    figure.append(header, chart);
    if (total === 0)
      figure.append(text('p', 'dash-muted', 'No reported token usage on the current page yet.'));
    else figure.append(legend);
    if (excluded > 0)
      figure.append(
        text(
          'p',
          'dash-muted',
          `${excluded} records without reported usage are excluded; missing usage is never counted as zero.`,
        ),
      );
    return panel('dash-bar-panel', figure);
  }

  function renderOverview(): DashboardNode[] {
    const caps = session?.capabilities;
    const usageRows = overviewUsage.state === 'ready' ? overviewUsage.data : [];
    const tokens = usageRows.reduce((sum, row) => {
      const usage = obj(row.usage);
      const value = num(usage?.totalTokens);
      return value !== undefined && (usage?.status === 'reported' || usage?.status === 'partial')
        ? sum + value
        : sum;
    }, 0);
    const kpi = (label: string, tag: string, value: string, ...lines: Child[]) =>
      el(
        'article',
        'dash-kpi',
        el(
          'div',
          'dash-kpi-head',
          text('span', 'dash-kpi-label', label),
          text('span', 'dash-card-tag', tag),
        ),
        text('p', 'dash-kpi-value mono', value),
        ...lines,
      );
    const usageKpi =
      overviewUsage.state === 'ready'
        ? kpi(
            'Observed usage',
            'LIVE READ',
            `${integer(tokens)} tokens`,
            text('p', 'dash-kpi-line', `Est. ${moneyTotals(usageRows, 'estimatedCost')}`),
            text('p', 'dash-kpi-line', `Billed ${moneyTotals(usageRows, 'upstreamBilledCost')}`),
            text('p', 'dash-kpi-foot', 'Current page only — not an invoice or all-pages total'),
          )
        : kpi(
            'Observed usage',
            'LIVE READ',
            overviewUsage.state === 'error'
              ? statusMessage(overviewUsage.status, 'usage history').label
              : 'Loading',
            overviewUsage.state === 'error'
              ? text(
                  'p',
                  'dash-kpi-line',
                  statusMessage(overviewUsage.status, 'usage history').detail,
                )
              : null,
          );
    const quota = kpi(
      'Organization quota',
      'NOT AVAILABLE',
      'Not available',
      el('div', 'dash-track-empty'),
      text('p', 'dash-kpi-line', 'No quota, plan or spend-limit API exists. Remaining: unknown.'),
    );
    const modelCount =
      models.state === 'ready'
        ? kpi(
            'Authorized models',
            'LIVE READ',
            integer(models.data.length),
            text('p', 'dash-kpi-line', 'IAM-filtered for this principal.'),
          )
        : kpi(
            'Authorized models',
            'LIVE READ',
            models.state === 'error'
              ? statusMessage(models.status, 'the catalog').label
              : 'Loading',
          );
    const sessionKpi = kpi(
      'Signed-in session',
      'LIVE READ',
      session?.authMethod === 'sso' ? 'AUTH: SSO' : 'AUTH: STANDARD',
      text('p', 'dash-kpi-line mono', session?.principalId ?? ''),
      text(
        'p',
        'dash-kpi-line',
        session?.authMethod === 'sso'
          ? 'Fixed lifetime ≤ 300 s, no sliding refresh.'
          : '15 min idle · 8 h absolute.',
      ),
    );
    const barCard = card(
      'Observed tokens by inference provider',
      'LIVE READ',
      overviewUsage.state === 'ready'
        ? providerBar(usageRows)
        : overviewUsage.state === 'error'
          ? errorState(overviewUsage.status, 'usage history')
          : loadingState(),
      text(
        'p',
        'dash-kpi-foot',
        'Latest 100 records for this principal. Current page only — not an invoice or all-pages total.',
      ),
    );
    const recent =
      overviewUsage.state === 'ready'
        ? usageRows.length === 0
          ? emptyState('Empty', 'No usage records for this principal yet.')
          : table(
              ['Occurred (UTC)', 'Model / provider', 'Tokens', 'Est. / billed', 'Outcome'],
              usageRows.slice(0, 6).map((row) => {
                const usage = obj(row.usage);
                const tokenValue = num(usage?.totalTokens);
                return [
                  mono(utc(row.occurredAt).slice(5, 16)),
                  text(
                    'span',
                    undefined,
                    `${str(row.modelAlias) ?? '?'} / ${str(row.actualInferenceProviderId) ?? 'unattributed'}`,
                  ),
                  mono(
                    tokenValue === undefined
                      ? `${str(usage?.status) ?? 'missing'}`
                      : integer(tokenValue),
                  ),
                  mono(
                    `${moneyTotals([row], 'estimatedCost')} / ${moneyTotals([row], 'upstreamBilledCost')}`,
                  ),
                  badge(
                    str(row.outcome) ?? 'unknown',
                    row.outcome === 'succeeded'
                      ? 'pass'
                      : row.outcome === 'failed'
                        ? 'error'
                        : 'muted',
                  ),
                ];
              }),
            )
        : overviewUsage.state === 'error'
          ? errorState(overviewUsage.status, 'usage history')
          : loadingState();
    const routingStrip =
      publication.state === 'ready'
        ? (() => {
            const revision = num(publication.data.revision);
            const generation = num(publication.data.generation);
            return el(
              'div',
              'dash-strip',
              badge(
                revision === undefined ? 'Unpublished' : `Published rev ${revision}`,
                revision === undefined ? 'muted' : 'secure',
              ),
              badge(`Generation ${generation ?? '?'}`, 'secure'),
              badge('Runtime activation: not wired', 'dashed'),
            );
          })()
        : publication.state === 'error'
          ? errorState(publication.status, 'owned routing configuration')
          : loadingState();
    const modelPreview =
      models.state === 'ready'
        ? models.data.length === 0
          ? emptyState('Empty', 'No models are currently permitted for this principal.')
          : el(
              'ul',
              'dash-mini-list',
              ...models.data
                .slice(0, 5)
                .map((model) =>
                  el(
                    'li',
                    'dash-mini-row',
                    mono(str(model.id) ?? ''),
                    text(
                      'span',
                      'dash-muted',
                      `${num(model.context_length) ? `${integer(num(model.context_length) ?? 0)} ctx` : 'ctx not published'} · ${strings(obj(model.architecture)?.input_modalities).join('+') || 'modalities not published'}`,
                    ),
                  ),
                ),
            )
        : models.state === 'error'
          ? errorState(models.status, 'the catalog')
          : loadingState();
    const boundaries = el(
      'div',
      'dash-strip',
      ...[
        'Quota / plan API: not available',
        'Proxy-token inventory: not available',
        'Live provider health: unknown',
        'Owned routing activation: not wired',
        caps?.tokenWrites ? 'Token writes: enabled' : 'Token writes: not configured',
        caps?.routingWrites ? 'Routing writes: enabled' : 'Routing writes: not configured',
      ].map((label) => badge(label, label.endsWith('enabled') ? 'secure' : 'dashed')),
    );
    return [
      el(
        'div',
        'dash-badges',
        badge('Runtime readiness: unknown', 'muted'),
        badge('Publication ≠ activation', 'dashed'),
      ),
      el('div', 'dash-kpis', usageKpi, quota, modelCount, sessionKpi),
      barCard,
      el(
        'div',
        'dash-grid-2',
        card(
          'Recent usage',
          'LIVE READ',
          recent,
          el(
            'div',
            'dash-actions',
            button('Open Usage & Audit', 'inline-switch-btn', () => navigate('history')),
          ),
        ),
        card(
          'Models & routing snapshot',
          'LIVE READ',
          modelPreview,
          routingStrip,
          el(
            'div',
            'dash-actions',
            button('Models', 'inline-switch-btn', () => navigate('models')),
            button('Providers & Routing', 'inline-switch-btn', () => navigate('routing')),
            button('Proxy Tokens', 'inline-switch-btn', () => navigate('tokens')),
          ),
        ),
      ),
      card('Capability boundaries', 'HONEST BOUNDARY', boundaries),
    ];
  }

  function renderModelDetail(detail: { alias: string; load: Load<Json> }): DashboardNode[] {
    const back = button('Back to models', 'inline-switch-btn', () => {
      modelDetail = undefined;
      render();
    });
    if (detail.load.state !== 'ready')
      return [
        card(
          detail.alias,
          'DETAIL',
          back,
          detail.load.state === 'error'
            ? errorState(detail.load.status, 'this model')
            : loadingState(),
        ),
      ];
    const model = detail.load.data;
    const pricing = obj(model.pricing);
    const top = obj(model.top_provider);
    const architecture = obj(model.architecture);
    const value = (input: unknown, unit = '') =>
      input === undefined
        ? text('span', 'dash-muted', 'Not published')
        : input === null
          ? text('span', 'dash-muted', 'Unknown (null)')
          : mono(`${typeof input === 'number' ? integer(input) : String(input)}${unit}`);
    return [
      card(
        str(model.name) ?? detail.alias,
        'DETAIL',
        back,
        el(
          'div',
          'dash-notice is-info',
          badge('Published metadata', 'muted'),
          text(
            'span',
            'dash-state-text',
            'Administrator-published information only; not live capability, health or effective routing limits.',
          ),
        ),
        definitions([
          ['Alias', mono(str(model.id) ?? detail.alias)],
          ['Name', value(model.name)],
          [
            'Description',
            model.description === undefined
              ? text('span', 'dash-muted', 'Not published')
              : str(model.description) === ''
                ? text('span', 'dash-muted', 'Empty description')
                : text('span', 'dash-pre', str(model.description) ?? ''),
          ],
          [
            'Created',
            value(
              num(model.created) === undefined ? undefined : utc((num(model.created) ?? 0) * 1000),
            ),
          ],
          ['Context length', value(model.context_length, ' tokens')],
          [
            'Input modalities',
            value(
              architecture
                ? strings(architecture.input_modalities).join(', ') || 'none'
                : undefined,
            ),
          ],
          [
            'Output modalities',
            value(
              architecture
                ? strings(architecture.output_modalities).join(', ') || 'none'
                : undefined,
            ),
          ],
          [
            'Supported parameters',
            value(
              Array.isArray(model.supported_parameters)
                ? strings(model.supported_parameters).join(', ') || 'none'
                : undefined,
            ),
          ],
          ['Provider context bound', value(top ? top.context_length : undefined)],
          ['Provider max completion', value(top ? top.max_completion_tokens : undefined)],
          ['Base prompt price (USD/token)', value(pricing?.prompt)],
          ['Base completion price (USD/token)', value(pricing?.completion)],
          ['Live health', badge('Unknown — not monitored', 'dashed')],
        ]),
      ),
    ];
  }

  function renderModels(): DashboardNode[] {
    if (modelDetail) return renderModelDetail(modelDetail);
    if (models.state !== 'ready')
      return [
        card(
          'Authorized models',
          'LIVE READ',
          models.state === 'error' ? errorState(models.status, 'the catalog') : loadingState(),
        ),
      ];
    const all = models.data;
    const inputs = [
      ...new Set(all.flatMap((m) => strings(obj(m.architecture)?.input_modalities))),
    ].sort();
    const parameters = [...new Set(all.flatMap((m) => strings(m.supported_parameters)))].sort();
    const search = input(modelFilter.search, 'Search alias or name', 'search');
    search.addEventListener('input', () => {
      modelFilter = { ...modelFilter, search: search.value };
      renderModelRows();
    });
    const select = (current: string, options: readonly string[], all: string) => {
      const node = el('select', 'input');
      node.append(text('option', undefined, all));
      node.value = '';
      for (const option of options) {
        const item = text('option', undefined, option);
        item.setAttribute('value', option);
        node.append(item);
      }
      node.value = current;
      return node;
    };
    const inputSelect = select(modelFilter.input, inputs, 'Any input modality');
    inputSelect.addEventListener('change', () => {
      modelFilter = { ...modelFilter, input: inputSelect.value };
      renderModelRows();
    });
    const parameterSelect = select(modelFilter.parameter, parameters, 'Any supported parameter');
    parameterSelect.addEventListener('change', () => {
      modelFilter = { ...modelFilter, parameter: parameterSelect.value };
      renderModelRows();
    });
    const counter = text('span', 'dash-muted mono', '');
    const rowsHost = el('div', 'dash-model-rows');
    function renderModelRows() {
      const query = modelFilter.search.trim().toLowerCase();
      const filtered = all.filter(
        (model) =>
          (!query ||
            (str(model.id) ?? '').toLowerCase().includes(query) ||
            (str(model.name) ?? '').toLowerCase().includes(query)) &&
          (!modelFilter.input ||
            strings(obj(model.architecture)?.input_modalities).includes(modelFilter.input)) &&
          (!modelFilter.parameter ||
            strings(model.supported_parameters).includes(modelFilter.parameter)),
      );
      counter.textContent = `${filtered.length} of ${all.length} models`;
      rowsHost.replaceChildren(
        filtered.length === 0
          ? emptyState(
              'Empty',
              all.length === 0
                ? 'No models are currently permitted for this principal.'
                : 'No models match the filters.',
            )
          : table(
              ['Alias', 'Name', 'Context', 'Modalities', 'Base price in / out', 'Health'],
              filtered.map((model) => {
                const alias = str(model.id) ?? '';
                const pricing = obj(model.pricing);
                return [
                  button(alias, 'link-btn mono', () => void openModel(alias)),
                  text('span', undefined, str(model.name) ?? 'Not published'),
                  mono(
                    num(model.context_length) === undefined
                      ? '—'
                      : integer(num(model.context_length) ?? 0),
                  ),
                  text(
                    'span',
                    undefined,
                    obj(model.architecture)
                      ? `${strings(obj(model.architecture)?.input_modalities).join('+')} → ${strings(obj(model.architecture)?.output_modalities).join('+')}`
                      : 'Not published',
                  ),
                  mono(pricing ? `${str(pricing.prompt)} / ${str(pricing.completion)}` : '—'),
                  badge('Unknown', 'dashed'),
                ];
              }),
            ),
      );
    }
    renderModelRows();
    const filters = panel(
      'dash-filters',
      el(
        'div',
        'dash-filter-row',
        field('Search', search),
        field('Input modality', inputSelect),
        field('Supported parameter', parameterSelect),
      ),
      el(
        'div',
        'dash-actions',
        counter,
        button('Clear filters', 'inline-switch-btn', () => {
          modelFilter = { search: '', input: '', parameter: '' };
          render();
        }),
        button('Refresh models', 'inline-switch-btn', () => void loadModels()),
      ),
    );
    return [
      card(
        'Authorized models',
        'LIVE READ',
        filters,
        rowsHost,
        text(
          'p',
          'dash-kpi-foot',
          'Health is not monitored by any backend; prices are published base prices, not billed cost.',
        ),
      ),
    ];
  }

  function renderConfiguration(data: Json): DashboardNode[] {
    const configuration = obj(data.configuration);
    if (!configuration) return [emptyState('Empty', 'This revision has no configuration body.')];
    const providers = list(configuration.providers);
    const routes = list(configuration.routes);
    const providerGrid = el(
      'div',
      'dash-provider-grid',
      ...providers.map((provider) =>
        panel(
          'dash-provider',
          el(
            'div',
            'dash-provider-head',
            mono(str(provider.id) ?? '?'),
            badge(
              provider.kind === 'openrouter'
                ? 'OpenRouter'
                : `Direct · ${str(provider.kind) ?? '?'}`,
              'secure',
            ),
          ),
          text('p', 'dash-muted mono', str(provider.origin) ?? ''),
          text(
            'p',
            'dash-muted',
            'Credential reference withheld; secrets stay in the secret manager.',
          ),
        ),
      ),
    );
    const routeCards = routes.map((route) => {
      const research = obj(route.research);
      const candidates = list(route.candidates).sort(
        (a, b) =>
          (num(a.priority) ?? 0) - (num(b.priority) ?? 0) ||
          ((str(a.id) ?? '') < (str(b.id) ?? '') ? -1 : 1),
      );
      return panel(
        'dash-route',
        el(
          'div',
          'dash-provider-head',
          mono(str(route.alias) ?? '?'),
          badge(`Strategy: ${str(route.strategy) ?? '?'}`, 'secure'),
          badge(
            research?.sharePrompt === true ? 'Prompt sharing: enabled' : 'Prompt sharing: disabled',
            'muted',
          ),
        ),
        table(
          ['Priority', 'Candidate', 'Transport', 'Final provider', 'Upstream model'],
          candidates.map((candidate) => [
            mono(String(num(candidate.priority) ?? '?')),
            mono(str(candidate.id) ?? ''),
            mono(str(candidate.transportProviderId) ?? ''),
            mono(str(candidate.providerSlug) ?? str(candidate.providerId) ?? ''),
            mono(str(candidate.upstreamModelId) ?? ''),
          ]),
        ),
      );
    });
    return [
      text('h3', 'dash-subhead', 'Registered destinations'),
      providers.length ? providerGrid : emptyState('Empty', 'No providers in this revision.'),
      text('h3', 'dash-subhead', 'Ordered route candidates'),
      ...routeCards,
    ];
  }

  function renderRouting(): DashboardNode[] {
    const caps = session?.capabilities;
    if (!caps?.routingConfiguration)
      return [
        card(
          'Owned routing configuration',
          'NOT AVAILABLE',
          errorState(404, 'Owned routing configuration'),
        ),
      ];
    const pub = publication.state === 'ready' ? publication.data : undefined;
    const published = num(pub?.revision);
    const generation = num(pub?.generation);
    const banner = card(
      'Publication',
      'LIVE READ',
      publication.state === 'error'
        ? errorState(publication.status, 'owned routing configuration')
        : el(
            'div',
            'dash-strip',
            badge(
              published === undefined ? 'Unpublished' : `Published revision ${published}`,
              published === undefined ? 'muted' : 'pass',
            ),
            badge(`Generation ${generation ?? '?'}`, 'secure'),
            badge('Runtime readiness: unknown', 'dashed'),
          ),
      text(
        'p',
        'dash-muted',
        'Publishing records a revision pointer only. It does not activate owned routing in the inference gateway.',
      ),
    );
    const lookup = input('', 'Revision number', 'number');
    lookup.setAttribute('min', '1');
    const lookupForm = el(
      'form',
      'dash-inline-form',
      field('Saved revision lookup', lookup),
      text('button', 'inline-switch-btn', 'Inspect'),
    );
    lookupForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = Number(lookup.value);
      if (Number.isSafeInteger(value) && value >= 1) void inspect(value);
    });
    const history = card(
      'Revision history',
      'LIVE READ',
      revisions.state === 'ready'
        ? revisions.data.length === 0
          ? emptyState('Empty', 'No saved revisions yet.')
          : el(
              'div',
              'dash-strip',
              ...revisions.data.map((row) => {
                const revision = num(row.revision) ?? 0;
                return button(
                  `rev ${revision}${revision === published ? ' · published' : ''}`,
                  inspected?.revision === revision ? 'pill-btn is-active' : 'pill-btn',
                  () => void inspect(revision),
                );
              }),
            )
        : revisions.state === 'error'
          ? errorState(revisions.status, 'revision history')
          : loadingState(),
      lookupForm,
    );
    const inspection = inspected
      ? card(
          `Revision ${inspected.revision}`,
          'LIVE READ',
          ...(inspected.load.state === 'ready'
            ? renderConfiguration(inspected.load.data)
            : inspected.load.state === 'error'
              ? [errorState(inspected.load.status, `revision ${inspected.revision}`)]
              : [loadingState()]),
        )
      : card(
          'Inspect a revision',
          undefined,
          emptyState('Select', 'Choose a revision to view its destinations and candidates.'),
        );
    const jev = card(
      'Decision routing / Jev',
      'READ-ONLY SLOT',
      panel(
        'dash-slot',
        definitions([
          ['Strategy', mono('administrator-priority')],
          ['Jev decision routing', badge('Research-only · disabled', 'dashed')],
          [
            'Status DTO',
            text(
              'span',
              'dash-muted',
              'No read-only Jev status API is wired; values reflect route.strategy and route.research only.',
            ),
          ],
        ]),
      ),
    );
    const registryCard = caps.approvedRegistry
      ? card(
          'Approved registry',
          'LIVE READ',
          registry.state === 'ready'
            ? el(
                'div',
                undefined,
                definitions([
                  ['Version', mono(str(registry.data.version) ?? '?')],
                  ['Providers', mono(String(list(registry.data.providers).length))],
                  ['Verified mappings', mono(String(list(registry.data.mappings).length))],
                ]),
              )
            : registry.state === 'error'
              ? errorState(registry.status, 'the approved registry')
              : registry.state === 'loading'
                ? loadingState()
                : button('Load approved registry', 'inline-switch-btn', () => void loadRegistry()),
        )
      : card('Approved registry', 'NOT AVAILABLE', errorState(404, 'The approved registry'));
    const writes = caps.routingWrites
      ? renderRoutingWrites(published ?? null, generation ?? 0)
      : card(
          'Create & publish',
          'READ-ONLY RUNTIME',
          emptyState(
            'Not configured',
            'Routing writes need a separate writer role and a trusted registry loader. No write controls are shown.',
          ),
        );
    return [
      banner,
      el('div', 'dash-grid-2', history, jev),
      inspection,
      el('div', 'dash-grid-2', registryCard, writes),
    ];
  }

  function renderRoutingWrites(published: number | null, generation: number): DashboardNode {
    const area = el('textarea', 'input dash-textarea');
    area.value = createDraft;
    area.setAttribute('rows', '8');
    area.setAttribute('spellcheck', 'false');
    area.addEventListener('input', () => {
      createDraft = area.value;
    });
    const createForm = el(
      'form',
      'dash-form',
      field(
        'Configuration JSON (schemaVersion 1)',
        area,
        'Validated against the approved registry on the server. Cleared after a successful save.',
      ),
      text('button', 'btn-primary btn-compact', 'Save new revision'),
    );
    createForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      let configuration: unknown;
      try {
        configuration = JSON.parse(createDraft);
      } catch {
        routingNotice = { tone: 'error', text: 'Configuration is not valid JSON.' };
        render();
        return;
      }
      const result = await mutate('/management/v1/routing-configurations/create', {
        configuration,
      });
      if (result.state === 'idle') return;
      if (result.state === 'ready') {
        createDraft = '';
        routingNotice = {
          tone: 'pass',
          text: `Saved revision ${num(obj(result.data)?.revision) ?? '?'}. Not published.`,
        };
        void loadRevisions();
      } else
        routingNotice = {
          tone: 'error',
          text: statusMessage(result.status, 'routing writes').detail,
        };
      render();
    });
    const target = input('', 'Revision to publish', 'number');
    target.setAttribute('min', '1');
    const publishForm = el(
      'form',
      'dash-form',
      field(
        'Publish revision',
        target,
        `Current: ${published === null ? 'unpublished' : `rev ${published}`} · generation ${generation}`,
      ),
      text('button', 'inline-switch-btn', 'Review publication'),
    );
    publishForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const revision = Number(target.value);
      if (!Number.isSafeInteger(revision) || revision < 1) {
        routingNotice = { tone: 'error', text: 'Enter a positive revision number.' };
        render();
        return;
      }
      pendingPublish = { revision, expectedRevision: published, expectedGeneration: generation };
      render();
    });
    const confirm = pendingPublish
      ? panel(
          `dash-confirm${pendingPublish.expectedRevision !== null && pendingPublish.revision < pendingPublish.expectedRevision ? ' is-danger' : ''}`,
          text(
            'p',
            'dash-confirm-text',
            pendingPublish.expectedRevision !== null &&
              pendingPublish.revision < pendingPublish.expectedRevision
              ? `Rollback warning: publication moves from revision ${pendingPublish.expectedRevision} back to older revision ${pendingPublish.revision}.`
              : `Publish revision ${pendingPublish.revision} (expected current ${pendingPublish.expectedRevision ?? 'unpublished'}, generation ${pendingPublish.expectedGeneration}).`,
          ),
          el(
            'div',
            'dash-actions',
            button('Confirm publication', 'btn-primary btn-compact', async () => {
              const body = pendingPublish;
              if (!body || busy) return;
              const result = await mutate('/management/v1/routing-configurations/publish', body);
              pendingPublish = undefined;
              if (result.state === 'idle') return;
              routingNotice =
                result.state === 'ready'
                  ? {
                      tone: 'pass',
                      text: `Published revision ${num(obj(result.data)?.revision) ?? '?'} at generation ${num(obj(result.data)?.generation) ?? '?'}. Not activated.`,
                    }
                  : {
                      tone: 'error',
                      text: statusMessage(result.status, 'routing publication').detail,
                    };
              void loadPublication();
              render();
            }),
            button('Cancel', 'inline-switch-btn', () => {
              pendingPublish = undefined;
              render();
            }),
          ),
        )
      : null;
    return card(
      'Create & publish',
      'OPT-IN WRITE',
      notice(routingNotice),
      createForm,
      publishForm,
      confirm,
    );
  }

  function renderTokens(): DashboardNode[] {
    const caps = session?.capabilities;
    const policy = el(
      'div',
      'dash-notice is-info',
      badge('Policy', 'secure'),
      text(
        'span',
        'dash-state-text',
        'Server enforces iam:Manage on the target principal, mandatory decision audit, and lifetime caps of 30 days (human) or 90 days (service).',
      ),
    );
    const inventory = card(
      'Active token inventory',
      'NOT AVAILABLE',
      emptyState(
        'Not available',
        'No proxy-token listing API is wired. Track credential IDs at issuance; no rows are shown.',
      ),
    );
    if (!caps?.tokenWrites)
      return [
        card(
          'Proxy tokens',
          'READ-ONLY RUNTIME',
          policy,
          emptyState(
            'Not configured',
            'Token issue and revoke need OPENGRANTER_MANAGEMENT_TOKEN_WRITES=1 and a separate writer role. No write controls are shown.',
          ),
        ),
        inventory,
      ];
    const principal = input('', 'principal ID, e.g. service:ci');
    const days = input('7', 'days', 'number');
    days.setAttribute('min', '1');
    days.setAttribute('max', '90');
    const issueForm = el(
      'form',
      'dash-form',
      field('Target principal ID', principal),
      field(
        'Lifetime (days)',
        days,
        'Expiry is computed from now in UTC; the server rejects lifetimes above the cap.',
      ),
      text('button', 'inline-switch-btn', 'Review issuance'),
    );
    issueForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const count = Number(days.value);
      if (!principal.value.trim() || !Number.isInteger(count) || count < 1 || count > 90) {
        tokenNotice = {
          tone: 'error',
          text: 'Enter a principal ID and a lifetime of 1 to 90 days.',
        };
        render();
        return;
      }
      pendingIssue = {
        principalId: principal.value.trim(),
        expiresAt: env.now() + count * 86_400_000,
      };
      tokenNotice = undefined;
      render();
    });
    const issueConfirm = pendingIssue
      ? panel(
          'dash-confirm',
          text(
            'p',
            'dash-confirm-text',
            `Issue a proxy token for ${pendingIssue.principalId}, expiring ${utc(pendingIssue.expiresAt)}.`,
          ),
          el(
            'div',
            'dash-actions',
            button('Confirm issuance', 'btn-primary btn-compact', async () => {
              const body = pendingIssue;
              if (!body || busy) return;
              const started = secretEpoch;
              const result = await mutate('/management/v1/proxy-tokens', body);
              if (result.state === 'idle') return;
              if (pendingIssue === body) pendingIssue = undefined;
              if (result.state === 'ready') {
                const data = obj(result.data);
                const credentialId = str(data?.credentialId);
                const token = str(data?.token);
                if (credentialId && started !== secretEpoch) {
                  tokenNotice = {
                    tone: 'info',
                    text: `Credential ${credentialId} was issued after its one-time token was cleared, so the token was discarded. Revoke this credential and issue a new one.`,
                  };
                } else if (credentialId && token) {
                  issuedSecret = { credentialId, token };
                  tokenNotice = undefined;
                } else tokenNotice = { tone: 'error', text: 'Unexpected issuance response.' };
              } else
                tokenNotice = {
                  tone: 'error',
                  text: statusMessage(result.status, 'token issuance').detail,
                };
              render();
            }),
            button('Cancel', 'inline-switch-btn', () => {
              pendingIssue = undefined;
              render();
            }),
          ),
        )
      : null;
    const reveal = issuedSecret
      ? el(
          'div',
          'dash-secret',
          text(
            'p',
            'dash-secret-label',
            'One-time token — copy it now. It is held only in this page and cleared when you leave this view.',
          ),
          definitions([
            ['Credential ID', mono(issuedSecret.credentialId)],
            ['Token', text('code', 'dash-secret-value', issuedSecret.token)],
          ]),
          el(
            'div',
            'dash-actions',
            button('Copy token', 'inline-switch-btn', () => {
              const secret = issuedSecret;
              if (secret) void env.copy(secret.token).catch(() => {});
            }),
            button('Clear secret', 'inline-switch-btn', () => {
              issuedSecret = undefined;
              render();
            }),
          ),
        )
      : null;
    const credential = input('', 'credential ID');
    const revokeForm = el(
      'form',
      'dash-form',
      field('Credential ID', credential, 'Non-secret identifier returned at issuance.'),
      text('button', 'inline-switch-btn', 'Review revocation'),
    );
    revokeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!credential.value.trim()) {
        tokenNotice = { tone: 'error', text: 'Enter a credential ID.' };
        render();
        return;
      }
      pendingRevoke = credential.value.trim();
      render();
    });
    const revokeConfirm =
      pendingRevoke !== undefined
        ? panel(
            'dash-confirm is-danger',
            text(
              'p',
              'dash-confirm-text',
              `Revoke credential ${pendingRevoke}. Requests using it will be rejected.`,
            ),
            el(
              'div',
              'dash-actions',
              button('Confirm revocation', 'btn-primary btn-compact', async () => {
                const credentialId = pendingRevoke;
                if (credentialId === undefined || busy) return;
                const result = await mutate('/management/v1/proxy-tokens/revoke', { credentialId });
                pendingRevoke = undefined;
                if (result.state === 'idle') return;
                tokenNotice =
                  result.state === 'ready'
                    ? obj(result.data)?.revoked === true
                      ? { tone: 'pass', text: `Revoked ${credentialId}.` }
                      : {
                          tone: 'info',
                          text: `${credentialId} was already revoked or does not exist.`,
                        }
                    : {
                        tone: 'error',
                        text: statusMessage(result.status, 'token revocation').detail,
                      };
                render();
              }),
              button('Cancel', 'inline-switch-btn', () => {
                pendingRevoke = undefined;
                render();
              }),
            ),
          )
        : null;
    return [
      card('Proxy tokens', 'OPT-IN WRITE', policy, notice(tokenNotice)),
      el(
        'div',
        'dash-grid-2',
        card('Issue proxy token', 'CSRF · 2-STEP', issueForm, issueConfirm, reveal),
        card('Revoke proxy token', 'CSRF · 2-STEP', revokeForm, revokeConfirm),
      ),
      inventory,
    ];
  }

  function renderHistory(): DashboardNode[] {
    const tabs = el('div', 'tabs dash-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('data-active', historyMode === 'usage' ? 'standard' : 'sso');
    const indicator = el('div', 'tab-indicator');
    indicator.setAttribute('aria-hidden', 'true');
    tabs.append(indicator);
    for (const mode of ['usage', 'audit'] as const) {
      const tab = button(mode === 'usage' ? 'Usage' : 'Audit', 'tab-btn', () => {
        if (historyMode === mode) return;
        historyMode = mode;
        historyCursor = null;
        historyCursors = [];
        void loadHistory();
      });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(historyMode === mode));
      tabs.append(tab);
    }
    const principal = input(historyFilters.principal, 'empty = yourself');
    const model = input(historyFilters.model, 'model alias');
    const requestId = input(historyFilters.requestId, 'request ID');
    const from = input(historyFilters.from, 'UTC ms', 'number');
    const to = input(historyFilters.to, 'UTC ms', 'number');
    const form = el(
      'form',
      'dash-filters-form',
      el(
        'div',
        'dash-filter-row',
        field('Principal', principal),
        field('Model', model),
        field('Request ID', requestId),
        field('From (UTC ms)', from),
        field('To (UTC ms)', to),
      ),
      el(
        'div',
        'dash-actions',
        text('button', 'btn-primary btn-compact', 'Apply filters'),
        button('Clear', 'inline-switch-btn', () => {
          historyFilters = { principal: '', model: '', requestId: '', from: '', to: '' };
          historyCursor = null;
          historyCursors = [];
          void loadHistory();
        }),
        button('Refresh', 'inline-switch-btn', () => void loadHistory()),
        button('Export current page CSV', 'inline-switch-btn', () => void exportHistory()),
      ),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      historyFilters = {
        principal: principal.value,
        model: model.value,
        requestId: requestId.value,
        from: from.value,
        to: to.value,
      };
      historyCursor = null;
      historyCursors = [];
      void loadHistory();
    });
    const body: Child[] = [];
    if (historyPage.state === 'ready') {
      const rows = historyPage.data.data;
      if (historyMode === 'usage') {
        const tile = (label: string, ...lines: string[]) =>
          el(
            'article',
            'dash-kpi',
            text('span', 'dash-kpi-label', label),
            ...lines.map((line) => text('p', 'dash-kpi-line', line)),
          );
        body.push(
          text('p', 'dash-kpi-foot', 'Current page only — not an invoice or all-pages total'),
          el(
            'div',
            'dash-kpis',
            tile(
              'Estimated cost',
              moneyTotals(rows, 'estimatedCost'),
              `${rows.filter((r) => r.estimatedCost).length} of ${rows.length} records estimated`,
            ),
            tile(
              'Provider-billed cost',
              moneyTotals(rows, 'upstreamBilledCost'),
              `${rows.filter((r) => r.upstreamBilledCost).length} of ${rows.length} records reported`,
            ),
            tile(
              'Usage availability',
              ...(['reported', 'partial', 'missing', 'invalid'] as const).map(
                (state) => `${state}: ${rows.filter((r) => obj(r.usage)?.status === state).length}`,
              ),
            ),
            tile(
              'Accounting flags',
              `Possibly billed: ${rows.filter((r) => r.possiblyBilled === true).length}`,
              `Possible duplicates: ${rows.filter((r) => r.possibleDuplicate === true).length} (included, not deduplicated)`,
            ),
          ),
          rows.length === 0
            ? emptyState('Empty', 'No usage records match.')
            : table(
                [
                  'Occurred',
                  'Model',
                  'Provider',
                  'Tokens',
                  'Est. / billed',
                  'Outcome',
                  'Flags',
                  'Request',
                ],
                rows.map((row) => {
                  const usage = obj(row.usage);
                  const tokens = num(usage?.totalTokens);
                  return [
                    mono(utc(row.occurredAt)),
                    mono(str(row.modelAlias) ?? ''),
                    mono(str(row.actualInferenceProviderId) ?? 'unattributed'),
                    mono(
                      tokens === undefined
                        ? (str(usage?.status) ?? 'missing')
                        : `${integer(tokens)} (${str(usage?.status) ?? '?'})`,
                    ),
                    mono(
                      `${moneyTotals([row], 'estimatedCost')} / ${moneyTotals([row], 'upstreamBilledCost')}`,
                    ),
                    badge(
                      str(row.outcome) ?? 'unknown',
                      row.outcome === 'succeeded'
                        ? 'pass'
                        : row.outcome === 'failed'
                          ? 'error'
                          : 'muted',
                    ),
                    el(
                      'span',
                      'dash-flags',
                      row.possiblyBilled === true ? badge('Possibly billed', 'muted') : null,
                      row.possibleDuplicate === true ? badge('Possible duplicate', 'error') : null,
                    ),
                    mono(str(row.requestId) ?? ''),
                  ];
                }),
              ),
        );
      } else {
        body.push(
          rows.length === 0
            ? emptyState('Empty', 'No audit events match.')
            : table(
                ['Event', 'Occurred', 'Kind', 'Request', 'Principal', 'Details'],
                rows.map((row) => [
                  mono(String(row.eventId ?? '')),
                  mono(utc(row.occurredAt)),
                  badge(
                    str(row.kind) ?? '?',
                    String(row.kind ?? '').includes('denied') ? 'error' : 'secure',
                  ),
                  mono(str(row.requestId) ?? ''),
                  mono(str(row.principalId) ?? '—'),
                  text('code', 'dash-code', JSON.stringify(row.details ?? {}).slice(0, 240)),
                ]),
              ),
        );
      }
      const page = historyPage.data;
      body.push(
        el(
          'div',
          'dash-actions',
          historyCursors.length > 0
            ? button('Previous page', 'inline-switch-btn', () => {
                historyCursor = historyCursors.pop() ?? null;
                void loadHistory();
              })
            : null,
          page.nextCursor
            ? button('Next page', 'inline-switch-btn', () => {
                historyCursors.push(historyCursor);
                historyCursor = page.nextCursor;
                void loadHistory();
              })
            : text('span', 'dash-muted', 'End of results'),
        ),
      );
    } else if (historyPage.state === 'error') {
      body.push(
        errorState(historyPage.status, historyMode === 'usage' ? 'usage history' : 'audit history'),
      );
    } else body.push(loadingState());
    return [card('Usage & Audit', 'LIVE READ', tabs, panel('dash-filters', form), ...body)];
  }

  function renderAccount(): DashboardNode[] {
    return [
      el(
        'div',
        'dash-grid-2',
        card(
          'Authenticated principal',
          'LIVE READ',
          definitions([
            ['Principal ID', mono(session?.principalId ?? '')],
            ['Kind', mono('human')],
            [
              'Auth method',
              badge(session?.authMethod === 'sso' ? 'AUTH: SSO' : 'AUTH: STANDARD', 'secure'),
            ],
            [
              'Session policy',
              text(
                'span',
                undefined,
                session?.authMethod === 'sso'
                  ? 'Absolute lifetime ≤ 300 s from the identity token; no sliding refresh.'
                  : '15 minutes idle, 8 hours absolute; restart invalidates every session.',
              ),
            ],
            [
              'IAM scope',
              text(
                'span',
                undefined,
                'Signing in grants no rights. usage:ReadAll, audit:Read, routing:* and iam:Manage are evaluated per request.',
              ),
            ],
          ]),
          el(
            'div',
            'dash-actions',
            button('Sign out', 'btn-secondary btn-compact', () => env.signOut()),
          ),
        ),
        card(
          'Sessions',
          'NOT AVAILABLE',
          emptyState(
            'Not available',
            'No session inventory or remote sign-out API exists. Sessions are process-local and end on sign-out, expiry or restart.',
          ),
        ),
      ),
      card(
        'Offline provider account import (#1125)',
        'HONEST BOUNDARY',
        panel(
          'dash-slot',
          text(
            'p',
            'dash-muted',
            'Provider account import runs only through the offline operator CLI (npm run protected-import). It stages strictly inactive rows and never accepts secrets in the browser.',
          ),
          definitions([
            ['Snapshot status', badge('HTTP summary not wired', 'dashed')],
            ['Credential health', badge('Unknown', 'dashed')],
          ]),
        ),
      ),
      card(
        'Operator accounts & IAM policy',
        'NOT AVAILABLE',
        emptyState(
          'Not available',
          'Accounts are enrolled with the operator CLI; IAM policy editing has no management API.',
        ),
      ),
    ];
  }

  function render() {
    if (!session) return;
    const meta = views.find((item) => item.id === view) ?? views[0];
    if (!meta) return;
    titleNode.textContent = meta.label;
    routeNode.textContent = `/management${meta.route}`;
    subtitleNode.textContent = meta.subtitle;
    for (const [id, node] of navButtons) {
      if (id === view) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    }
    const nodes =
      view === 'overview'
        ? renderOverview()
        : view === 'models'
          ? renderModels()
          : view === 'routing'
            ? renderRouting()
            : view === 'tokens'
              ? renderTokens()
              : view === 'history'
                ? renderHistory()
                : renderAccount();
    content.replaceChildren(...nodes);
  }

  function reset() {
    epoch++;
    secretEpoch++;
    session = undefined;
    view = 'overview';
    models = { state: 'idle' };
    overviewUsage = { state: 'idle' };
    publication = { state: 'idle' };
    modelDetail = undefined;
    modelFilter = { search: '', input: '', parameter: '' };
    historyMode = 'usage';
    historyFilters = { principal: '', model: '', requestId: '', from: '', to: '' };
    historyCursor = null;
    historyCursors = [];
    historyPage = { state: 'idle' };
    revisions = { state: 'idle' };
    inspected = undefined;
    registry = { state: 'idle' };
    issuedSecret = undefined;
    tokenNotice = undefined;
    routingNotice = undefined;
    pendingIssue = undefined;
    pendingRevoke = undefined;
    pendingPublish = undefined;
    createDraft = '';
    busy = false;
    principalNode.textContent = '';
    content.replaceChildren();
  }

  return {
    open(next: DashboardSession) {
      reset();
      session = next;
      principalNode.textContent = next.principalId;
      methodNode.textContent = next.authMethod === 'sso' ? 'AUTH: SSO' : 'AUTH: STANDARD';
      env.root.replaceChildren(shell);
      render();
      void loadModels();
      void loadOverviewUsage();
      void loadPublication();
    },
    close() {
      reset();
      env.root.replaceChildren();
    },
    clearSecrets() {
      secretEpoch++;
      issuedSecret = undefined;
      pendingIssue = undefined;
      createDraft = '';
      render();
    },
  };
}
