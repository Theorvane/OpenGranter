import { mountManagementBoundaryView } from './boundary-view.ts';
import type { CatalogRequest } from './catalog-client.ts';
import type { CatalogElement } from './catalog-view.ts';
import { mountTokenIssuancePanel } from './token-issue-panel.ts';
import { mountTokenRevocationPanel } from './token-revoke-panel.ts';

/** Caller owns approved authority and MUST dispose on logout, expiry or identity change.
 * Cleanup/abort is not revocation and does not establish a mutation's outcome.
 */
export function mountTokenManagementPanel(
  root: CatalogElement,
  request: CatalogRequest,
  initialPrincipalId?: string,
) {
  let stopped = false;
  const children: { dispose(): void }[] = [];
  const clear = () => {
    for (const child of children) child.dispose();
    children.length = 0;
    root.replaceChildren();
  };
  const guardedRequest: CatalogRequest = async (path, init) => {
    if (stopped || init.signal?.aborted) throw new Error('Token management stopped');
    const response = await request(path, init);
    if (!stopped && !init.signal?.aborted && (response.status === 401 || response.status === 403)) {
      stopped = true;
      clear();
      mountManagementBoundaryView(root, response.status === 401 ? 'unauthenticated' : 'denied');
    }
    return response;
  };
  const el = (tag: string, text?: string, className?: string) => {
    const node = root.ownerDocument.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className !== undefined) node.setAttribute('class', className);
    return node;
  };
  const section = el('section', undefined, 'og-page-section');
  section.setAttribute('aria-label', 'Proxy-token management');
  const header = el('div', undefined, 'og-page-header');
  const copy = el('div', undefined, 'og-page-header-copy');
  copy.append(
    el('h1', 'Proxy tokens', 'og-page-title'),
    el(
      'p',
      'Issue ephemeral proxy tokens (shown once) or revoke by non-secret credential ID. Active token inventory listing is pending backend API support.',
      'og-page-desc',
    ),
  );
  header.append(copy);
  const banner = el(
    'p',
    'Server enforces IAM permission, mandatory audit, and maximum lifetime caps (30 days human / 90 days service). Clearing displayed secrets does not revoke tokens.',
    'og-banner og-banner-info',
  );
  const grid = el('div', undefined, 'og-two-col');
  const issuanceRoot = el('div');
  const revocationRoot = el('div');
  grid.append(issuanceRoot, revocationRoot);
  section.append(header, banner, grid);
  root.replaceChildren(section);
  const revocation = mountTokenRevocationPanel(revocationRoot, guardedRequest);
  children.push(revocation);
  children.push(
    mountTokenIssuancePanel(
      issuanceRoot,
      guardedRequest,
      (credentialId) => !stopped && revocation.review(credentialId),
      initialPrincipalId,
    ),
  );
  return {
    dispose() {
      stopped = true;
      clear();
    },
  };
}
