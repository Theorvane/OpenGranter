import { mountManagementBoundaryView } from './boundary-view.ts';
import type { CatalogElement } from './catalog-view.ts';

export { createCsvDownload } from './csv-download.ts';
export { mountSessionManagementOperations } from './operations-session.ts';

// The public loader renders the signed-out boundary. A trusted host must
// explicitly mount and authorize its own Operations session.
declare const document: { getElementById(id: string): CatalogElement | null };

const root = typeof document === 'undefined' ? null : document.getElementById('app');
if (root) mountManagementBoundaryView(root, 'unauthenticated');
