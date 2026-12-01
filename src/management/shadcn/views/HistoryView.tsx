import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AuditHistoryEvent } from '../../../shared/audit/history-types.ts';
import type { UsageRecord } from '../../../usage/record-usage.ts';
import { createSsoAuditClient } from '../../audit-client.ts';
import type { CatalogRequest } from '../../catalog-client.ts';
import { createSsoUsageClient } from '../../usage-client.ts';
import { Alert, AlertDescription, Label, Separator } from '../components/ui/alert.tsx';
import { Badge } from '../components/ui/badge.tsx';
import { Button } from '../components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';
import { Input } from '../components/ui/input.tsx';
import { TabsList, TabsTrigger } from '../components/ui/tabs.tsx';
import { BoundaryCard } from './BoundaryCard.tsx';

export interface HistoryViewProps {
  readonly request: CatalogRequest;
  readonly initialPrincipalId?: string;
  readonly onUnauthenticated: () => void;
}

function sumCosts(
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

export function HistoryView({
  request,
  initialPrincipalId = '',
  onUnauthenticated,
}: HistoryViewProps) {
  const [tab, setTab] = useState<'usage' | 'audit'>('usage');
  const [principalInput, setPrincipalInput] = useState(initialPrincipalId);
  const [modelInput, setModelInput] = useState('');
  const [requestIdInput, setRequestIdInput] = useState('');
  const [applied, setApplied] = useState({
    principalId: initialPrincipalId,
    model: '',
    requestId: '',
  });
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'unavailable'>('loading');
  const [usageRows, setUsageRows] = useState<readonly UsageRecord[]>([]);
  const [auditRows, setAuditRows] = useState<readonly AuditHistoryEvent[]>([]);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    if (reloadTick < 0) return;
    let active = true;
    setStatus('loading');
    const filters = {
      ...(applied.principalId ? { principalId: applied.principalId } : {}),
      ...(applied.model ? { model: applied.model } : {}),
      ...(applied.requestId ? { requestId: applied.requestId } : {}),
    };
    if (tab === 'usage') {
      const client = createSsoUsageClient(request);
      void client.read(filters).then((res) => {
        if (!active) return;
        if (res.state === 'unauthenticated') {
          active = false;
          onUnauthenticated();
          return;
        }
        if (res.state === 'ready') {
          setUsageRows(res.data);
          setStatus('ready');
        } else if (res.state === 'denied') {
          setStatus('denied');
        } else if (res.state !== 'cancelled') {
          setStatus('unavailable');
        }
      });
      return () => {
        active = false;
        client.invalidate();
      };
    }
    const client = createSsoAuditClient(request);
    void client.read(filters).then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      if (res.state === 'ready') {
        setAuditRows(res.data);
        setStatus('ready');
      } else if (res.state === 'denied') {
        setStatus('denied');
      } else if (res.state !== 'cancelled') {
        setStatus('unavailable');
      }
    });
    return () => {
      active = false;
      client.invalidate();
    };
  }, [request, tab, applied, reloadTick, onUnauthenticated]);

  if (status === 'denied') return <BoundaryCard kind="denied" />;

  const estimatedCoverage = usageRows.filter((r) => r.estimatedCost !== null).length;
  const reportedCoverage = usageRows.filter((r) => r.upstreamBilledCost !== null).length;

  return (
    <section aria-label="Usage and audit history" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Usage and audit history
          </h1>
          <p className="text-sm text-muted-foreground">
            Paginated authorized records from GET /management/v1/usage and /management/v1/audit with
            explicit applied-scope filters.
          </p>
        </div>
        <TabsList aria-label="History mode">
          <TabsTrigger active={tab === 'usage'} onClick={() => setTab('usage')}>
            Usage
          </TabsTrigger>
          <TabsTrigger active={tab === 'audit'} onClick={() => setTab('audit')}>
            Audit
          </TabsTrigger>
        </TabsList>
      </div>

      <Separator />

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>{tab === 'usage' ? 'Usage filters' : 'Audit filters'}</CardTitle>
          <Button variant="outline" size="sm" onClick={reload}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh current page
          </Button>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied({
                principalId: principalInput.trim(),
                model: modelInput.trim(),
                requestId: requestIdInput.trim(),
              });
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label>
                Principal
                <Input
                  value={principalInput}
                  onChange={(e) => setPrincipalInput(e.target.value)}
                  placeholder="Signed-in principal (self)"
                />
              </Label>
              <Label>
                Model
                <Input
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder="e.g. chat/primary"
                />
              </Label>
              <Label>
                Request ID
                <Input
                  value={requestIdInput}
                  onChange={(e) => setRequestIdInput(e.target.value)}
                  placeholder="req-sample-0001"
                />
              </Label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit">Apply filters</Button>
              <Button
                variant="outline"
                onClick={() => {
                  setPrincipalInput('');
                  setModelInput('');
                  setRequestIdInput('');
                  setApplied({ principalId: '', model: '', requestId: '' });
                }}
              >
                Clear filters
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {status === 'unavailable' ? (
        <Alert variant="destructive">
          <AlertDescription>History unavailable. Try again.</AlertDescription>
        </Alert>
      ) : status === 'loading' ? (
        <Alert>
          <AlertDescription>Loading {tab} history…</AlertDescription>
        </Alert>
      ) : tab === 'usage' ? (
        <>
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="space-y-1">
                <CardTitle>Current page only — not an invoice or all-pages total</CardTitle>
                <CardDescription>
                  Estimated cost is distinct from provider-billed cost. Possible duplicates remain
                  included and are not deduplicated.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-background p-4 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Estimated cost</p>
                <p className="text-base font-semibold tabular-nums">
                  {sumCosts(usageRows, 'estimatedCost')}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Coverage: {estimatedCoverage} of {usageRows.length} records
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Reported cost</p>
                <p className="text-base font-semibold tabular-nums">
                  {sumCosts(usageRows, 'upstreamBilledCost')}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Coverage: {reportedCoverage} of {usageRows.length} records
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Usage availability</p>
                <p className="text-xs text-foreground tabular-nums">
                  Reported: {usageRows.filter((r) => r.usage.status === 'reported').length} ·
                  Partial: {usageRows.filter((r) => r.usage.status === 'partial').length}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Missing: {usageRows.filter((r) => r.usage.status === 'missing').length} · Invalid:{' '}
                  {usageRows.filter((r) => r.usage.status === 'invalid').length}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-4 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Accounting flags</p>
                <p className="text-xs text-foreground tabular-nums">
                  Possibly billed: {usageRows.filter((r) => r.possiblyBilled).length}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Possible duplicates: {usageRows.filter((r) => r.possibleDuplicate).length}
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-3">
            {usageRows.length === 0 ? (
              <Alert>
                <AlertDescription>No history matches these filters.</AlertDescription>
              </Alert>
            ) : (
              usageRows.map((row) => (
                <Card key={`${row.requestId}-${row.attemptId}`} className="gap-3 py-4">
                  <CardHeader className="px-5 pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
                        {row.modelAlias}
                      </code>
                      <Badge variant={row.outcome === 'succeeded' ? 'success' : 'warning'}>
                        {row.outcome}
                      </Badge>
                      {row.possiblyBilled ? <Badge variant="warning">Possibly billed</Badge> : null}
                      {row.possibleDuplicate ? (
                        <Badge variant="destructive">Possible duplicate</Badge>
                      ) : null}
                    </div>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {new Date(row.occurredAt).toISOString()}
                    </span>
                  </CardHeader>
                  <CardContent className="px-5 grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
                    <div>
                      <span className="text-muted-foreground block">Request ID</span>
                      <span className="font-mono font-medium">{row.requestId}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Principal</span>
                      <span className="font-mono font-medium">{row.principalId}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Usage status</span>
                      <span className="font-medium tabular-nums">
                        {row.usage.status}
                        {row.usage.totalTokens !== null ? ` (${row.usage.totalTokens} tok)` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Estimated / Reported</span>
                      <span className="font-medium tabular-nums">
                        {row.estimatedCost
                          ? `${row.estimatedCost.amountDecimal} ${row.estimatedCost.currency}`
                          : 'Unknown'}{' '}
                        /{' '}
                        {row.upstreamBilledCost
                          ? `${row.upstreamBilledCost.amountDecimal} ${row.upstreamBilledCost.currency}`
                          : 'Unknown'}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {auditRows.length === 0 ? (
            <Alert>
              <AlertDescription>No audit records match these filters.</AlertDescription>
            </Alert>
          ) : (
            auditRows.map((ev) => (
              <Card key={ev.eventId} className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{ev.kind}</Badge>
                    <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs">
                      {ev.requestId ?? 'no-request-id'}
                    </code>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {new Date(ev.occurredAt).toISOString()}
                  </span>
                </CardHeader>
                <CardContent className="px-5 text-xs text-muted-foreground">
                  Principal:{' '}
                  <span className="font-mono font-medium text-foreground">
                    {ev.principalId ?? 'none'}
                  </span>{' '}
                  · Event ID: <span className="font-mono">{ev.eventId}</span>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </section>
  );
}
