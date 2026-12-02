import type { CatalogRequest } from './catalog-client.ts';
import type { CatalogElement } from './catalog-view.ts';
import { createCurrentPrincipalClient } from './current-principal-client.ts';

/** Display only. Trusted caller must dispose on logout, expiry or identity change.
 * Does not create a session, obtain credentials, infer permissions or activate UI.
 */
export function mountCurrentPrincipalPanel(
  root: CatalogElement,
  request: CatalogRequest,
  prepareToken?: (principalId: string) => void,
  viewHistory?: (principalId: string) => void,
) {
  const client = createCurrentPrincipalClient(request);
  let epoch = 0;
  let stopped = false;
  function element(tag: string, label?: string, className?: string) {
    const node = root.ownerDocument.createElement(tag);
    if (label !== undefined) node.textContent = label;
    if (className !== undefined) node.setAttribute('class', className);
    return node;
  }
  async function read() {
    if (stopped) return;
    const current = ++epoch;
    client.invalidate();
    const section = element('section', undefined, 'og-page-section');
    section.setAttribute('aria-label', 'Account');
    section.setAttribute('aria-busy', 'true');
    const header = element('div', undefined, 'og-page-header');
    const copy = element('div', undefined, 'og-page-header-copy');
    const heading = element('h1', 'Account', 'og-page-title');
    copy.append(
      heading,
      element(
        'p',
        'Current authenticated principal from GET /management/v1/principal. Not a login API or permission grant.',
        'og-page-desc',
      ),
    );
    header.append(copy);
    const status = element('p', 'Loading account…', 'og-banner og-banner-info');
    status.setAttribute('role', 'status');
    section.append(header, status);
    root.replaceChildren(section);
    const result = await client.read();
    if (stopped || current !== epoch) return;
    section.setAttribute('aria-busy', 'false');
    function action(label: string, className?: string) {
      const button = element('button', label, className);
      button.setAttribute('type', 'button');
      button.addEventListener('click', () => {
        if (!stopped && current === epoch) void read();
      });
      return button;
    }
    if (result.state === 'ready') {
      const headerActions = element('div', undefined, 'og-page-actions');
      headerActions.append(action('Refresh account', 'og-btn-primary'));
      header.append(headerActions);

      const card = element('div', undefined, 'og-card');
      const identity = element('dl', undefined, 'og-meta-grid');
      const idPair = element('div', undefined, 'og-meta-pair');
      idPair.append(
        element('dt', 'Principal ID', 'og-meta-term'),
        element('dd', result.data.id, 'og-meta-value og-code'),
      );
      const kindPair = element('div', undefined, 'og-meta-pair');
      kindPair.append(
        element('dt', 'Principal kind', 'og-meta-term'),
        element('dd', result.data.kind, 'og-meta-value'),
      );
      identity.append(idPair, kindPair);
      card.append(identity);

      const actionsRow = element('div', undefined, 'og-action-row');
      if (viewHistory) {
        const history = element('button', 'View history for this account');
        history.setAttribute('type', 'button');
        history.addEventListener('click', () => {
          if (!stopped && current === epoch) viewHistory(result.data.id);
        });
        actionsRow.append(history);
      }
      if (prepareToken) {
        const prepare = element('button', 'Prepare token for this account');
        prepare.setAttribute('type', 'button');
        prepare.addEventListener('click', () => {
          if (!stopped && current === epoch) prepareToken(result.data.id);
        });
        actionsRow.append(prepare);
      }
      if (viewHistory) {
        card.append(
          element(
            'p',
            'History uses explicit principal filters. Usage requires usage:ReadAll and audit requires audit:Read; Account identity does not grant either permission.',
            'og-banner og-banner-info',
          ),
        );
      }
      if (viewHistory || prepareToken) card.append(actionsRow);
      section.replaceChildren(header, card);
    } else if (result.state === 'unauthenticated' || result.state === 'denied') {
      stopped = true;
      client.invalidate();
      const message = element(
        'p',
        result.state === 'unauthenticated' ? 'Sign in required.' : 'Access denied.',
        'og-banner og-banner-danger',
      );
      message.setAttribute('role', 'alert');
      section.replaceChildren(header, message);
    } else {
      const message = element('p', 'Account unavailable. Try again.', 'og-banner og-banner-danger');
      message.setAttribute('role', 'alert');
      const retryRow = element('div', undefined, 'og-action-row');
      retryRow.append(action('Retry account', 'og-btn-primary'));
      section.replaceChildren(header, message, retryRow);
    }
  }
  void read();
  return Object.freeze({
    dispose() {
      stopped = true;
      ++epoch;
      client.invalidate();
      root.replaceChildren();
    },
  });
}
