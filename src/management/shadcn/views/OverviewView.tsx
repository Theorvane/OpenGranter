import {
  Activity,
  ArrowRight,
  Cpu,
  CreditCard,
  Gauge,
  History,
  KeyRound,
  Route,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UsageRecord } from '../../../usage/record-usage.ts';
import {
  type CatalogModel,
  type CatalogRequest,
  createSsoManagementCatalogClient,
} from '../../catalog-client.ts';
import {
  type CurrentPrincipal,
  createCurrentPrincipalClient,
} from '../../current-principal-client.ts';
import {
  type ConfigurationRead,
  readOwnedConfiguration,
} from '../../owned-configuration-client.ts';
import { createSsoUsageClient } from '../../usage-client.ts';
import { ProviderUsageBarCard } from '../components/ProviderUsageBarCard.tsx';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/alert.tsx';
import { Badge } from '../components/ui/badge.tsx';
import { Button } from '../components/ui/button.tsx';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';
import { Separator } from '../components/ui/separator.tsx';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table.tsx';
import { resolveProviderVisual } from '../lib/provider-usage.ts';

export type ShadcnNavView = 'overview' | 'models' | 'history' | 'tokens' | 'account' | 'routing';

type SectionResult<T> =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly data: T }
  | { readonly state: 'denied' | 'unavailable' };

export interface OverviewViewProps {
  readonly request: CatalogRequest;
  readonly onNavigate: (view: ShadcnNavView) => void;
  readonly onUnauthenticated: () => void;
}

function sumDecimalCost(
  records: readonly UsageRecord[],
  key: 'estimatedCost' | 'upstreamBilledCost',
): string {
  const map = new Map<string, { units: bigint; scale: number }>();
  for (const row of records) {
    const cost = row[key];
    if (!cost) continue;
    const [whole = '0', fraction = ''] = cost.amountDecimal.split('.');
    const units = BigInt(`${whole}${fraction}`);
    const prev = map.get(cost.currency) ?? { units: 0n, scale: 0 };
    const scale = Math.max(prev.scale, fraction.length);
    map.set(cost.currency, {
      units:
        prev.units * 10n ** BigInt(scale - prev.scale) +
        units * 10n ** BigInt(scale - fraction.length),
      scale,
    });
  }
  return (
    [...map.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([currency, { units, scale }]) => {
        const digits = units.toString().padStart(scale + 1, '0');
        const decimal =
          scale === 0
            ? digits
            : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
                .replace(/0+$/u, '')
                .replace(/\.$/u, '');
        return `${decimal} ${currency}`;
      })
      .join('; ') || 'Unknown'
  );
}

function summarizeTokens(records: readonly UsageRecord[]) {
  let total = 0;
  let prompt = 0;
  let completion = 0;
  let reportedCount = 0;
  let missingCount = 0;
  for (const row of records) {
    if (row.usage.status === 'reported' || row.usage.status === 'partial') {
      reportedCount += 1;
      total += row.usage.totalTokens ?? 0;
      prompt += row.usage.promptTokens ?? 0;
      completion += row.usage.completionTokens ?? 0;
    } else {
      missingCount += 1;
    }
  }
  return { total, prompt, completion, reportedCount, missingCount };
}

export function OverviewView({ request, onNavigate, onUnauthenticated }: OverviewViewProps) {
  const [principal, setPrincipal] = useState<SectionResult<CurrentPrincipal>>({ state: 'loading' });
  const [models, setModels] = useState<SectionResult<readonly CatalogModel[]>>({
    state: 'loading',
  });
  const [routing, setRouting] = useState<SectionResult<ConfigurationRead>>({ state: 'loading' });
  const [usage, setUsage] = useState<SectionResult<readonly UsageRecord[]>>({ state: 'loading' });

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
          ? { state: 'ready', data: res.data }
          : res.state === 'denied'
            ? { state: 'denied' }
            : { state: 'unavailable' },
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
          ? { state: 'ready', data: res.data }
          : res.state === 'denied'
            ? { state: 'denied' }
            : { state: 'unavailable' },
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
          ? { state: 'ready', data: res.data }
          : res.state === 'denied'
            ? { state: 'denied' }
            : { state: 'unavailable' },
      );
    });

    void usageClient.read({ limit: 20 }).then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      setUsage(
        res.state === 'ready'
          ? { state: 'ready', data: res.data }
          : res.state === 'denied'
            ? { state: 'denied' }
            : { state: 'unavailable' },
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

  const usageRows = usage.state === 'ready' ? usage.data : [];
  const tokenSummary = summarizeTokens(usageRows);
  const estimatedTotal = sumDecimalCost(usageRows, 'estimatedCost');
  const reportedTotal = sumDecimalCost(usageRows, 'upstreamBilledCost');
  const modelList = models.state === 'ready' ? models.data : [];

  return (
    <section aria-label="Overview" className="flex flex-col gap-4 sm:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Overview
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Dashboard summary of observed usage, quota/subscription status, authorized models, and
            routing publication.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Badge variant="secondary">Runtime readiness: unknown</Badge>
          <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-950">
            Not activated
          </Badge>
        </div>
      </div>

      <Separator />

      {/* Top 4 Dashboard KPI Cards (2x2 compact grid on mobile so stacked bar fits above fold) */}
      <section
        aria-label="Dashboard summary metrics"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4"
      >
        <Card className="gap-1.5 py-3 sm:gap-2 sm:py-4">
          <CardHeader className="px-3 sm:px-4">
            <CardDescription className="text-[11px] font-medium leading-tight sm:text-xs">
              Observed usage
            </CardDescription>
            <CardAction>
              <Activity className="size-3.5 text-muted-foreground sm:size-4" aria-hidden="true" />
            </CardAction>
          </CardHeader>
          <CardContent className="px-3 sm:px-4 space-y-0.5 sm:space-y-1">
            <p className="text-base font-semibold tracking-tight tabular-nums sm:text-lg">
              {usage.state === 'loading'
                ? 'Loading…'
                : usage.state === 'denied'
                  ? 'Access denied'
                  : usage.state === 'unavailable'
                    ? 'Unavailable'
                    : `${tokenSummary.total.toLocaleString('en-US')} tokens`}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums leading-snug sm:text-xs">
              {usage.state === 'ready'
                ? `Est. ${estimatedTotal} · Billed ${reportedTotal}`
                : 'Current page only'}
            </p>
          </CardContent>
        </Card>

        <Card className="gap-1.5 py-3 sm:gap-2 sm:py-4">
          <CardHeader className="px-3 sm:px-4">
            <CardDescription className="text-[11px] font-medium leading-tight sm:text-xs">
              Total quota
            </CardDescription>
            <CardAction>
              <Gauge className="size-3.5 text-muted-foreground sm:size-4" aria-hidden="true" />
            </CardAction>
          </CardHeader>
          <CardContent className="px-3 sm:px-4 space-y-0.5 sm:space-y-1">
            <p className="text-base font-semibold tracking-tight sm:text-lg">Quota API pending</p>
            <p className="text-[11px] text-muted-foreground leading-snug sm:text-xs">
              Remaining: Unknown (no limits API)
            </p>
          </CardContent>
        </Card>

        <Card className="gap-1.5 py-3 sm:gap-2 sm:py-4">
          <CardHeader className="px-3 sm:px-4">
            <CardDescription className="text-[11px] font-medium leading-tight sm:text-xs">
              Available models
            </CardDescription>
            <CardAction>
              <Cpu className="size-3.5 text-muted-foreground sm:size-4" aria-hidden="true" />
            </CardAction>
          </CardHeader>
          <CardContent className="px-3 sm:px-4 space-y-0.5 sm:space-y-1">
            <p className="text-base font-semibold tracking-tight tabular-nums sm:text-lg">
              {models.state === 'loading'
                ? 'Loading…'
                : models.state === 'denied'
                  ? 'Access denied'
                  : models.state === 'unavailable'
                    ? 'Unavailable'
                    : `${modelList.length} ${modelList.length === 1 ? 'model' : 'models'}`}
            </p>
            <p className="text-[11px] text-muted-foreground leading-snug sm:text-xs">
              Authorized aliases
            </p>
          </CardContent>
        </Card>

        <Card className="gap-1.5 py-3 sm:gap-2 sm:py-4">
          <CardHeader className="px-3 sm:px-4">
            <CardDescription className="text-[11px] font-medium leading-tight sm:text-xs">
              Subscription
            </CardDescription>
            <CardAction>
              <CreditCard className="size-3.5 text-muted-foreground sm:size-4" aria-hidden="true" />
            </CardAction>
          </CardHeader>
          <CardContent className="px-3 sm:px-4 space-y-0.5 sm:space-y-1">
            <p className="text-base font-semibold tracking-tight truncate sm:text-lg">
              {principal.state === 'ready'
                ? principal.data.id
                : principal.state === 'loading'
                  ? 'Loading…'
                  : principal.state === 'denied'
                    ? 'Access denied'
                    : 'Unavailable'}
            </p>
            <p className="text-[11px] text-muted-foreground leading-snug sm:text-xs">
              {principal.state === 'ready'
                ? `${principal.data.kind} · Plan API pending`
                : 'Plan endpoint pending'}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* FreeLLMAPI-style Full-Width Stacked Provider Token Bar */}
      <ProviderUsageBarCard usage={usage} onOpenHistory={() => onNavigate('history')} />

      {/* Main Dashboard Grid: Usage/Quota/Subscription + Available Models */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* Usage, Total Quota & Subscription Card */}
        <Card className="gap-4 py-4 sm:gap-6 sm:py-6">
          <CardHeader className="flex flex-col gap-3 border-b px-4 pb-4 sm:grid sm:px-6 sm:pb-6">
            <CardTitle>Usage, quota &amp; subscription</CardTitle>
            <CardDescription>
              Current-page usage from GET /management/v1/usage alongside total available capacity
              and subscription plan status.
            </CardDescription>
            <CardAction className="w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-center min-h-11 sm:w-auto md:min-h-9"
                onClick={() => onNavigate('history')}
              >
                Open history
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 px-4 sm:px-6">
            {/* Subscription & Quota Allocation Box */}
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    Subscription plan &amp; organization quota
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Principal:{' '}
                    <span className="font-mono font-medium text-foreground">
                      {principal.state === 'ready' ? principal.data.id : 'Checking…'}
                    </span>
                  </p>
                </div>
                <Badge variant="secondary">Plan / Quota API pending</Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md border border-border bg-card p-2 sm:p-2.5">
                  <span className="text-[11px] text-muted-foreground block sm:text-xs">
                    Used (page)
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {usage.state === 'ready'
                      ? `${tokenSummary.total.toLocaleString('en-US')} tok`
                      : '—'}
                  </span>
                </div>
                <div className="rounded-md border border-border bg-card p-2 sm:p-2.5">
                  <span className="text-[11px] text-muted-foreground block sm:text-xs">
                    Total cap
                  </span>
                  <span className="font-semibold text-foreground">Pending</span>
                </div>
                <div className="rounded-md border border-border bg-card p-2 sm:p-2.5">
                  <span className="text-[11px] text-muted-foreground block sm:text-xs">
                    Remaining
                  </span>
                  <span className="font-semibold text-foreground">Unknown</span>
                </div>
              </div>

              {/* Honest dashed quota bar (zero fabricated percentage, zero inline style) */}
              <div className="space-y-1">
                <div
                  aria-hidden="true"
                  className="h-2 w-full rounded-full border border-dashed border-input bg-background"
                />
                <p className="text-xs text-muted-foreground">
                  {usage.state === 'ready'
                    ? `Current page sample: ${tokenSummary.prompt.toLocaleString('en-US')} prompt + ${tokenSummary.completion.toLocaleString('en-US')} completion tokens (${tokenSummary.reportedCount} reported, ${tokenSummary.missingCount} missing). Cumulative org cap requires a separate quota/limits API.`
                    : 'Cumulative org quota bar will populate once a backend limits/budget read API is implemented.'}
                </p>
              </div>
            </div>

            {usage.state === 'denied' ? (
              <Alert variant="destructive">
                <AlertTitle>Usage access denied (HTTP 403)</AlertTitle>
                <AlertDescription>
                  Reading usage history requires usage:Read* permission. Other dashboard sections
                  remain accessible.
                </AlertDescription>
              </Alert>
            ) : usage.state === 'unavailable' ? (
              <Alert variant="destructive">
                <AlertTitle>Usage unavailable</AlertTitle>
                <AlertDescription>GET /management/v1/usage could not be reached.</AlertDescription>
              </Alert>
            ) : usage.state === 'ready' && usageRows.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model / Provider</TableHead>
                    <TableHead>Tokens</TableHead>
                    <TableHead>Est. / Billed</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usageRows.map((row) => {
                    const providerVisual = resolveProviderVisual(row.actualInferenceProviderId);
                    return (
                      <TableRow key={`${row.requestId}-${row.attemptId}`}>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono text-xs font-medium">{row.modelAlias}</span>
                            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span
                                className={`size-2 rounded-xs shrink-0 ${providerVisual.swatchClass}`}
                                aria-hidden="true"
                              />
                              <span>{providerVisual.label}</span>
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {row.usage.totalTokens !== null
                            ? row.usage.totalTokens.toLocaleString('en-US')
                            : row.usage.status}
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {row.estimatedCost ? row.estimatedCost.amountDecimal : '—'} /{' '}
                          {row.upstreamBilledCost ? row.upstreamBilledCost.amountDecimal : '—'}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={row.outcome === 'succeeded' ? 'secondary' : 'outline'}
                            className={
                              row.outcome === 'succeeded'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                : 'border-amber-300 bg-amber-50 text-amber-950'
                            }
                          >
                            {row.outcome}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ) : usage.state === 'ready' ? (
              <p className="text-xs text-muted-foreground">No usage records on the current page.</p>
            ) : (
              <p className="text-xs text-muted-foreground">Loading usage records…</p>
            )}
          </CardContent>
        </Card>

        {/* Available Models Dashboard Card */}
        <Card className="gap-4 py-4 sm:gap-6 sm:py-6">
          <CardHeader className="flex flex-col gap-3 border-b px-4 pb-4 sm:grid sm:px-6 sm:pb-6">
            <CardTitle>Available models</CardTitle>
            <CardDescription>
              Authorized model aliases published to your identity (metadata only; not live health).
            </CardDescription>
            <CardAction className="w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-center min-h-11 sm:w-auto md:min-h-9"
                onClick={() => onNavigate('models')}
              >
                Open models
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 px-4 sm:px-6">
            {models.state === 'denied' ? (
              <Alert variant="destructive">
                <AlertTitle>Model catalog denied (HTTP 403)</AlertTitle>
                <AlertDescription>You do not have permission to list models.</AlertDescription>
              </Alert>
            ) : models.state === 'unavailable' ? (
              <Alert variant="destructive">
                <AlertTitle>Model catalog unavailable</AlertTitle>
                <AlertDescription>GET /management/v1/models could not be reached.</AlertDescription>
              </Alert>
            ) : models.state === 'loading' ? (
              <p className="text-xs text-muted-foreground">Loading available models…</p>
            ) : modelList.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No models are published to this identity.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model alias</TableHead>
                    <TableHead>Context</TableHead>
                    <TableHead>Modalities</TableHead>
                    <TableHead>Base price</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modelList.map((model) => (
                    <TableRow key={model.id}>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <code className="font-mono text-xs font-semibold text-foreground">
                            {model.id}
                          </code>
                          {model.name ? (
                            <span className="text-xs text-muted-foreground">{model.name}</span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums text-xs">
                        {model.context_length === undefined
                          ? 'Unpublished'
                          : model.context_length === null
                            ? 'Unknown'
                            : model.context_length.toLocaleString('en-US')}
                      </TableCell>
                      <TableCell className="text-xs">
                        {model.architecture
                          ? `${model.architecture.input_modalities.join(', ') || 'None'} → ${model.architecture.output_modalities.join(', ') || 'None'}`
                          : 'Unpublished'}
                      </TableCell>
                      <TableCell className="tabular-nums text-xs text-muted-foreground">
                        {model.pricing?.prompt ? (
                          <div className="flex flex-col">
                            <span>In: {model.pricing.prompt}</span>
                            <span>Out: {model.pricing.completion ?? '—'}</span>
                          </div>
                        ) : (
                          'Unpublished'
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Routing Status + Quick Access / API Boundaries */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <Card className="gap-4 py-4 sm:gap-6 sm:py-6">
          <CardHeader className="flex flex-col gap-3 border-b px-4 pb-4 sm:grid sm:px-6 sm:pb-6">
            <CardTitle>Routing &amp; quick administration</CardTitle>
            <CardDescription>
              Published routing revision and direct links to operational tools.
            </CardDescription>
            <CardAction className="w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-center min-h-11 sm:w-auto md:min-h-9"
                onClick={() => onNavigate('routing')}
              >
                Open routing
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 px-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2">
                <Route className="size-4 text-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    {routing.state === 'ready'
                      ? routing.data.publication.revision === null
                        ? `Unpublished · Gen ${routing.data.publication.generation}`
                        : `Published Rev ${routing.data.publication.revision} · Gen ${routing.data.publication.generation}`
                      : routing.state === 'denied'
                        ? 'Access denied (HTTP 403)'
                        : routing.state === 'unavailable'
                          ? 'Not mounted / unavailable'
                          : 'Loading…'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    POST /management/v1/routing-configurations/read
                  </p>
                </div>
              </div>
              <Badge variant="secondary">Runtime readiness: unknown</Badge>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                className="justify-between min-h-11 md:min-h-9"
                onClick={() => onNavigate('tokens')}
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="size-4" aria-hidden="true" />
                  Manage proxy tokens
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                className="justify-between min-h-11 md:min-h-9"
                onClick={() => onNavigate('history')}
              >
                <span className="inline-flex items-center gap-2">
                  <History className="size-4" aria-hidden="true" />
                  Usage &amp; audit logs
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="gap-4 py-4 sm:gap-6 sm:py-6">
          <CardHeader className="flex flex-col gap-2 border-b px-4 pb-4 sm:grid sm:px-6 sm:pb-6">
            <CardTitle>Distinct states &amp; pending backend APIs</CardTitle>
            <CardDescription>
              Explicit boundaries — zero fabricated quotas, plans, or health metrics.
            </CardDescription>
            <CardAction className="self-start sm:self-auto">
              <Badge variant="secondary">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Zero fake metrics
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 px-4 text-xs sm:px-6">
            {(
              [
                [
                  'Subscription tier & org quotas',
                  'Pending API',
                  'Requires backend plan, spend-cap, and token-quota read endpoints.',
                ],
                [
                  'Active proxy token inventory',
                  'Pending API',
                  'Only POST issue and POST revoke by credential ID exist.',
                ],
                [
                  'Gateway activation & live health',
                  'Runtime readiness: unknown',
                  'Publication does not activate owned routing or probe upstreams.',
                ],
                [
                  'Browser SSO login & cookie BFF',
                  'Unimplemented',
                  'No /auth/* routes exist; host supplies the authorized request port.',
                ],
              ] as const
            ).map(([title, badge, desc]) => (
              <div
                key={title}
                className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{title}</span>
                  <Badge variant="secondary">{badge}</Badge>
                </div>
                <p className="text-muted-foreground">{desc}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
