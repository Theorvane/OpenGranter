import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ManagementShadcnApp, type ManagementShadcnAppProps } from './App.tsx';

export function mountManagementShadcnApp(container: HTMLElement, props: ManagementShadcnAppProps) {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <ManagementShadcnApp {...props} />
    </StrictMode>,
  );
  return Object.freeze({
    dispose() {
      root.unmount();
    },
  });
}
