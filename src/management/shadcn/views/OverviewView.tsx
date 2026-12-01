import {
  Activity,
  ArrowRight,
  Cpu,
  History,
  KeyRound,
  Route,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { type CatalogRequest, createSsoManagementCatalogClient } from '../../catalog-client.ts';
import { createCurrentPrincipalClient } from '../../current-principal-client.ts';
import { readOwnedConfiguration } from '../../owned-configuration-client.ts';
import { createSsoUsageClient } from '../../usage-client.ts';
import { Separator } from '../components/ui/alert.tsx';
import { Badge } from '../components/ui/badge.tsx';
import { Button } from '../components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';

export type ShadcnNavView = 'overview' | 'models' | 'history' | 'tokens' | 'account' | 'routing';

type SummaryCard = { readonly value: string; readonly detail: string };

export interface OverviewViewProps {
  readonly request: CatalogRequest;
  readonly onNavigate: (view: ShadcnNavView) => void;
  readonly onUnauthenticated: () => void;
}

export function OverviewView({ request, onNavigate, onUnauthenticated }: OverviewViewProps) {
  const [principal, setPrincipal] = useState<SummaryCard>({
    value: 'Loading…',
    detail: 'GET /management/v1/principal',
  });
  const [models, setModels] = useState<SummaryCard>({
    value: 'Loading…',
    detail: 'GET /management/v1/models · metadata only',
  });
  const [routing, setRouting] = useState<SummaryCard>({
    value: 'Loading…',
    detail: 'POST /management/v1/routing-configurations/read',
  });
  const [usage, setUsage] = useState<SummaryCard>({
    value: 'Loading…',
    detail: 'GET /management/v1/usage?limit=5 · current page only',
  });

  useEffect(() => {
    let active = true;
    const principalClient = createCurrentPrincipalClient(request);
    const catalogClient = createSsoManagementCatalogClient(request);
    const usageClient = createSsoUsageClient(request);
    const routingAbort = new AbortController();

    void principalClient.read().then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      setPrincipal(
        res.state === 'ready'
          ? { value: res.data.id, detail: `GET /management/v1/principal · kind: ${res.data.kind}` }
          : res.state === 'denied'
            ? { value: 'Access denied (HTTP 403)', detail: 'Principal read requires permission' }
            : { value: 'Unavailable', detail: 'GET /management/v1/principal unavailable' },
      );
    });

    void catalogClient.list().then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      setModels(
        res.state === 'ready'
          ? {
              value: `${res.data.length} published ${res.data.length === 1 ? 'alias' : 'aliases'}`,
              detail: 'GET /management/v1/models · metadata only',
            }
          : res.state === 'denied'
            ? { value: 'Access denied (HTTP 403)', detail: 'Model catalog read denied' }
            : { value: 'Unavailable', detail: 'GET /management/v1/models unavailable' },
      );
    });

    void readOwnedConfiguration(request, null, routingAbort.signal).then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      setRouting(
        res.state === 'ready'
          ? {
              value:
                res.data.publication.revision === null
                  ? `Unpublished · Gen ${res.data.publication.generation}`
                  : `Rev ${res.data.publication.revision} · Gen ${res.data.publication.generation}`,
              detail: 'POST /management/v1/routing-configurations/read',
            }
          : res.state === 'denied'
            ? { value: 'Access denied (HTTP 403)', detail: 'Routing configuration read denied' }
            : { value: 'Unavailable', detail: 'Separate configuration API mount required' },
      );
    });

    void usageClient.read({ limit: 5 }).then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      setUsage(
        res.state === 'ready'
          ? {
              value: `${res.data.length} ${res.data.length === 1 ? 'record' : 'records'}`,
              detail: 'Current page sample only — not an all-pages total',
            }
          : res.state === 'denied'
            ? { value: 'Access denied (HTTP 403)', detail: 'Usage history requires usage:Read*' }
            : { value: 'Unavailable', detail: 'GET /management/v1/usage unavailable' },
      );
    });

    return () => {
      active = false;
      principalClient.invalidate();
      catalogClient.invalidate();
      usageClient.invalidate();
      routingAbort.abort();
    };
  }, [request, onUnauthenticated]);

  const kpis = [
    { label: 'Current principal', icon: User, ...principal },
    { label: 'Published model aliases', icon: Cpu, ...models },
    { label: 'Routing publication', icon: Route, ...routing },
    { label: 'Recent usage page sample', icon: Activity, ...usage },
  ] as const;

  const surfaces: readonly {
    readonly title: string;
    readonly desc: string;
    readonly cta: string;
    readonly target: ShadcnNavView;
    readonly icon: typeof Cpu;
  }[] = [
    {
      title: 'Models',
      desc: 'Filter authorized model publications and inspect context, modalities, and base prices.',
      cta: 'Open models',
      target: 'models',
      icon: Cpu,
    },
    {
      title: 'Routing configuration',
      desc: 'Inspect saved immutable revisions, registered transport providers, and publication state.',
      cta: 'Open routing',
      target: 'routing',
      icon: Route,
    },
    {
      title: 'Proxy tokens',
      desc: 'Issue ephemeral bearer tokens (30d human / 90d service cap) or revoke by credential ID.',
      cta: 'Manage tokens',
      target: 'tokens',
      icon: KeyRound,
    },
    {
      title: 'Usage and audit history',
      desc: 'Filter paginated records, compare estimated vs. reported cost, and inspect audit trails.',
      cta: 'Open history',
      target: 'history',
      icon: History,
    },
  ];

  const boundaries = [
    {
      title: 'Gateway activation and live health',
      badge: 'Runtime readiness: unknown',
      variant: 'warning' as const,
      detail: 'Publication does not activate routing or verify upstream provider health.',
    },
    {
      title: 'Active proxy token inventory',
      badge: 'Pending API',
      variant: 'secondary' as const,
      detail: 'Only POST issue and POST revoke by credential ID exist; no GET token-list endpoint.',
    },
    {
      title: 'Budgets and reservation limits',
      badge: 'Pending API',
      variant: 'secondary' as const,
      detail: 'Aggregated spend rollups and budget controls require separate backend contracts.',
    },
    {
      title: 'Browser SSO login and cookie BFF',
      badge: 'Unimplemented',
      variant: 'secondary' as const,
      detail: 'No /auth/* endpoints exist; the trusted host supplies an authorized request port.',
    },
  ] as const;

  return (
    <section aria-label="Overview" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Overview</h1>
          <p className="text-sm text-muted-foreground">
            Honest summary of implemented management APIs. Source support is distinct from deployed
            activation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">Runtime readiness: unknown</Badge>
          <Badge variant="warning">Not activated</Badge>
        </div>
      </div>

      <Separator />

      <section
        aria-label="Implemented API summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <span className="text-xs font-medium text-muted-foreground">{kpi.label}</span>
                <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              </CardHeader>
              <CardContent className="px-4 space-y-1">
                <p className="text-lg font-semibold tracking-tight tabular-nums break-words">
                  {kpi.value}
                </p>
                <p className="text-xs text-muted-foreground break-words">{kpi.detail}</p>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="space-y-1">
              <CardTitle>Management surfaces</CardTitle>
              <CardDescription>
                Jump directly into implemented administration views.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {surfaces.map((surface) => {
              const Icon = surface.icon;
              return (
                <div
                  key={surface.title}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                      <span className="font-semibold text-sm text-foreground">{surface.title}</span>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => onNavigate(surface.target)}>
                      {surface.cta}
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{surface.desc}</p>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="space-y-1">
              <CardTitle>Distinct states and unimplemented APIs</CardTitle>
              <CardDescription>
                Explicit product boundaries without fabricated metrics.
              </CardDescription>
            </div>
            <Badge variant="secondary">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Zero fake metrics
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {boundaries.map((item) => (
              <div
                key={item.title}
                className="flex flex-col gap-1.5 rounded-lg border border-border bg-background p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-foreground">{item.title}</span>
                  <Badge variant={item.variant}>{item.badge}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{item.detail}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
