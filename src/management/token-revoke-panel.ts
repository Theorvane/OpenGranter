import type { CatalogRequest } from './catalog-client.ts';
import type { CatalogElement } from './catalog-view.ts';
import { revokeManagementToken, validCredentialId } from './token-revoke-client.ts';

/** Explicit confirmation only; caller MUST dispose on any identity change. */
export function mountTokenRevocationPanel(root: CatalogElement, request: CatalogRequest) {
  let generation = 0;
  let stopped = false;
  let locked = false;
  let pending: AbortController | undefined;
  let clearInput = () => {};
  const element = (tag: string, text?: string, className?: string) => {
    const node = root.ownerDocument.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className !== undefined) node.setAttribute('class', className);
    return node;
  };
  function render(
    message = 'Revoke a proxy token using its credential ID, not its bearer secret.',
  ) {
    if (stopped) return;
    const turn = ++generation;
    const current = () => !stopped && !locked && !pending && generation === turn;
    const section = element('section', undefined, 'og-card');
    section.setAttribute('aria-label', 'Proxy-token revocation');
    const cardHead = element('div', undefined, 'og-card-header');
    cardHead.append(
      element('h2', 'Revoke proxy token', 'og-card-title'),
      element('span', 'POST /management/v1/proxy-tokens/revoke', 'og-badge og-badge-danger'),
    );
    const status = element('p', message, locked ? 'og-banner og-banner-danger' : 'og-muted');
    status.setAttribute('role', locked ? 'alert' : 'status');
    section.append(cardHead, status);
    if (!locked) {
      const label = element('label', 'Credential ID', 'og-field');
      const input = element('input');
      input.setAttribute('type', 'text');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('maxlength', '256');
      label.append(input);
      clearInput = () => {
        input.value = '';
      };
      const review = element('button', 'Review revocation', 'og-btn-danger');
      review.setAttribute('type', 'button');
      review.addEventListener('click', () => {
        if (!current()) return;
        const id = input.value ?? '';
        if (!validCredentialId(id)) {
          render('Enter a valid credential ID.');
          return;
        }
        input.value = '';
        reviewCredential(id);
      });
      const actions = element('div', undefined, 'og-action-row');
      actions.append(review);
      section.append(label, actions);
    }
    root.replaceChildren(section);
  }
  function reviewCredential(id: string): boolean {
    if (stopped || locked || pending || !validCredentialId(id)) return false;
    clearInput();
    const confirmTurn = ++generation;
    const active = () => !stopped && !locked && !pending && generation === confirmTurn;
    const warning = element(
      'p',
      `Confirm revocation for credential ID: ${id}`,
      'og-banner og-banner-danger',
    );
    warning.setAttribute('role', 'alert');
    const confirm = element('button', 'Confirm revocation', 'og-btn-danger');
    confirm.setAttribute('type', 'button');
    const cancel = element('button', 'Cancel');
    cancel.setAttribute('type', 'button');
    cancel.addEventListener('click', () => {
      if (active()) render();
    });
    confirm.addEventListener('click', () => {
      if (!active()) return;
      const controller = new AbortController();
      pending = controller;
      ++generation;
      const waitCard = element('section', undefined, 'og-card');
      const waiting = element('p', 'Revocation in progress.', 'og-banner og-banner-info');
      waiting.setAttribute('role', 'status');
      waitCard.append(waiting);
      root.replaceChildren(waitCard);
      void revokeManagementToken(request, id, controller.signal).then((result) => {
        if (stopped || pending !== controller) return;
        pending = undefined;
        if (result.state === 'unauthenticated' || result.state === 'denied') {
          locked = true;
          render(
            result.state === 'unauthenticated'
              ? 'Sign in again before managing tokens.'
              : 'Token management access denied.',
          );
        } else if (result.state === 'ready') {
          render(result.revoked ? 'Token revocation confirmed.' : 'No token revocation reported.');
        } else {
          render(
            'Revocation outcome is unknown. It may have completed. Verify before submitting another request.',
          );
        }
      });
    });
    const reviewCard = element('section', undefined, 'og-card');
    const confirmRow = element('div', undefined, 'og-action-row');
    confirmRow.append(cancel, confirm);
    reviewCard.append(warning, confirmRow);
    root.replaceChildren(reviewCard);
    confirm.focus();
    return true;
  }
  render();
  return {
    review: reviewCredential,
    dispose() {
      stopped = true;
      clearInput();
      ++generation;
      pending?.abort();
      pending = undefined;
      root.replaceChildren();
    },
  };
}
