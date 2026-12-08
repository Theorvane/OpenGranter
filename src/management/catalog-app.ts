import {
  type CatalogAuthorityGrant,
  createManagementCatalogAuthority,
  createSsoManagementCatalogAuthority,
} from './catalog-authority.ts';
import { type CatalogElement, renderCatalogView } from './catalog-view.ts';

/** DOM coordinator only. The trusted caller owns grants and session teardown. */
export function mountManagementCatalog(root: CatalogElement) {
  return mountCatalog(root, createManagementCatalogAuthority);
}

/** Explicit SSO DOM adapter. Does not authenticate, supply grants or activate the public entry. */
export function mountSsoManagementCatalog(root: CatalogElement) {
  return mountCatalog(root, createSsoManagementCatalogAuthority);
}

function mountCatalog(
  root: CatalogElement,
  createAuthority: typeof createManagementCatalogAuthority,
) {
  let navigate = false;
  let selectedAlias: string | undefined;
  let disposed = false;
  // BFCache restoration is not a fresh grant. Mirror the Operations adapter
  // lifecycle without supplying authentication or activating a public entry.
  const page = (
    root.ownerDocument as typeof root.ownerDocument & {
      readonly defaultView?: {
        addEventListener(type: string, listener: () => void): void;
        removeEventListener(type: string, listener: () => void): void;
      } | null;
    }
  ).defaultView;
  const authority = createAuthority({
    onChange(snapshot) {
      renderCatalogView(root, snapshot, actions, navigate);
      if (snapshot.state !== 'loading' && snapshot.state !== 'idle') navigate = false;
    },
  });
  const actions = {
    list() {
      selectedAlias = undefined;
      navigate = true;
      void authority.list();
    },
    detail(id: string) {
      selectedAlias = id;
      navigate = true;
      void authority.detail(id);
    },
    retry() {
      if (selectedAlias === undefined) actions.list();
      else actions.detail(selectedAlias);
    },
  };
  function dispose() {
    if (disposed) return;
    disposed = true;
    page?.removeEventListener('pagehide', dispose);
    authority.dispose();
  }
  renderCatalogView(root, authority.snapshot(), actions);
  page?.addEventListener('pagehide', dispose);
  return {
    /** No UI input may be promoted to a grant. */
    async authorize(grant: CatalogAuthorityGrant) {
      selectedAlias = undefined;
      authority.authorize(grant);
      await authority.list();
    },
    clear: authority.clear,
    dispose,
  };
}
