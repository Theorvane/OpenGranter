import { Cpu, History, KeyRound, LayoutDashboard, Route, User } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { CatalogRequest } from '../catalog-client.ts';
import { Badge } from './components/ui/badge.tsx';
import { cn } from './lib/utils.ts';
import { AccountView } from './views/AccountView.tsx';
import { BoundaryCard } from './views/BoundaryCard.tsx';
import { HistoryView } from './views/HistoryView.tsx';
import { ModelsView } from './views/ModelsView.tsx';
import { OverviewView, type ShadcnNavView } from './views/OverviewView.tsx';
import { RoutingView } from './views/RoutingView.tsx';
import { TokensView } from './views/TokensView.tsx';

export interface ShadcnPreviewBanner {
  readonly title: string;
  readonly description: string;
  readonly principalLabel?: string;
}

export interface ManagementShadcnAppProps {
  readonly request: CatalogRequest;
  readonly initialView?: ShadcnNavView;
  readonly preview?: ShadcnPreviewBanner;
}

const NAV_ITEMS: readonly {
  readonly id: ShadcnNavView;
  readonly label: string;
  readonly icon: typeof LayoutDashboard;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'history', label: 'History', icon: History },
  { id: 'tokens', label: 'Proxy tokens', icon: KeyRound },
  { id: 'account', label: 'Account', icon: User },
  { id: 'routing', label: 'Routing configuration', icon: Route },
];

export function ManagementShadcnApp({
  request,
  initialView = 'overview',
  preview,
}: ManagementShadcnAppProps) {
  const [view, setView] = useState<ShadcnNavView>(initialView);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [scopedPrincipal, setScopedPrincipal] = useState('');

  const handleUnauthenticated = useCallback(() => {
    setUnauthenticated(true);
  }, []);

  if (unauthenticated) {
    return <BoundaryCard kind="unauthenticated" />;
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-background text-foreground">
      {preview ? (
        <section
          aria-label="Preview environment notice"
          className="w-full border-b border-amber-300 bg-amber-50 text-amber-950"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
            <p className="m-0">
              <strong className="mr-2 font-bold tracking-wide">{preview.title}</strong>
              <span>{preview.description}</span>
            </p>
          </div>
        </section>
      ) : null}

      <header className="sticky top-0 z-30 w-full border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 md:min-h-14 md:flex-row md:items-center md:justify-between md:px-6 md:py-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-full bg-foreground shrink-0"
              />
              <div className="leading-tight">
                <p className="m-0 text-sm font-bold tracking-tight text-foreground">OpenGranter</p>
                <p className="m-0 text-xs text-muted-foreground">Management console · shadcn/ui</p>
              </div>
            </div>
            {preview?.principalLabel ? (
              <Badge variant="secondary" className="font-mono text-xs">
                {preview.principalLabel}
              </Badge>
            ) : null}
          </div>

          <nav
            aria-label="Management operations"
            className="flex flex-wrap items-stretch gap-2 md:flex-nowrap md:gap-1"
          >
            {NAV_ITEMS.map((item) => {
              const active = view === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setView(item.id)}
                  className={cn(
                    'inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors min-h-11 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:flex-none md:min-h-9 md:rounded-none md:border-x-0 md:border-t-0 md:border-b-2 md:px-2.5 md:py-3.5',
                    active
                      ? 'border border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground focus-visible:bg-primary/90 focus-visible:text-primary-foreground md:border-b-foreground md:bg-transparent md:text-foreground md:hover:bg-transparent md:hover:text-foreground md:focus-visible:bg-transparent md:focus-visible:text-foreground font-semibold'
                      : 'border border-border bg-muted text-foreground/80 hover:bg-accent hover:text-accent-foreground md:border-b-transparent md:bg-transparent md:text-muted-foreground md:hover:bg-transparent md:hover:text-foreground',
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:py-7">
        {view === 'overview' ? (
          <OverviewView
            request={request}
            onNavigate={setView}
            onUnauthenticated={handleUnauthenticated}
          />
        ) : view === 'models' ? (
          <ModelsView request={request} onUnauthenticated={handleUnauthenticated} />
        ) : view === 'routing' ? (
          <RoutingView request={request} onUnauthenticated={handleUnauthenticated} />
        ) : view === 'tokens' ? (
          <TokensView
            request={request}
            initialPrincipalId={scopedPrincipal}
            onUnauthenticated={handleUnauthenticated}
          />
        ) : view === 'history' ? (
          <HistoryView
            request={request}
            initialPrincipalId={scopedPrincipal}
            onUnauthenticated={handleUnauthenticated}
          />
        ) : (
          <AccountView
            request={request}
            onOpenHistory={(id) => {
              setScopedPrincipal(id);
              setView('history');
            }}
            onOpenTokens={(id) => {
              setScopedPrincipal(id);
              setView('tokens');
            }}
            onUnauthenticated={handleUnauthenticated}
          />
        )}

        <footer className="mt-auto rounded-lg border border-border bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
          Switching screens clears displayed tokens and cancels local requests. A pending mutation
          may still complete; verify its outcome before resubmitting. Clearing does not revoke
          tokens.
        </footer>
      </div>
    </div>
  );
}
