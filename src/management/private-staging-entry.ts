import type { CatalogElement } from './catalog-view.ts';
import { mountPrivateStagingBrowser } from './private-staging-browser.ts';

declare const document: { getElementById(id: string): CatalogElement | null };
declare const window: { addEventListener(type: string, listener: () => void): void };
const root = document.getElementById('app');
if (root) {
  let app = mountPrivateStagingBrowser(root, { request: (path, init) => fetch(path, init) });
  void app.refresh();
  window.addEventListener('pagehide', () => app.dispose());
  window.addEventListener('pageshow', () => {
    app.dispose();
    app = mountPrivateStagingBrowser(root, { request: (path, init) => fetch(path, init) });
    void app.refresh();
  });
}
