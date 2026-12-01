import { CheckCircle2, Info, RefreshCw, Route } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { CatalogRequest } from '../../catalog-client.ts';
import {
  type ConfigurationRead,
  listOwnedConfigurationRevisions,
  readOwnedConfiguration,
} from '../../owned-configuration-client.ts';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table.tsx';
import { BoundaryCard } from './BoundaryCard.tsx';

export interface RoutingViewProps {
  readonly request: CatalogRequest;
  readonly onUnauthenticated: () => void;
}

export function RoutingView({ request, onUnauthenticated }: RoutingViewProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'unavailable'>('loading');
  const [data, setData] = useState<ConfigurationRead | null>(null);
  const [revisions, setRevisions] = useState<
    readonly { readonly revision: number; readonly createdAtMs: number }[]
  >([]);
  const [selectedRevision, setSelectedRevision] = useState<number | null>(null);
  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const refresh = useCallback(() => {
    setLookupError(null);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (reloadTick < 0) return;
    let active = true;
    const abort = new AbortController();
    setStatus('loading');

    void (async () => {
      const pubRes = await readOwnedConfiguration(request, null, abort.signal);
      if (!active) return;
      if (pubRes.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      if (pubRes.state === 'denied') {
        setStatus('denied');
        return;
      }
      if (pubRes.state !== 'ready') {
        setStatus('unavailable');
        return;
      }
      const targetRev = selectedRevision ?? pubRes.data.publication.revision;
      if (targetRev !== null) {
        const revRes = await readOwnedConfiguration(request, targetRev, abort.signal);
        if (!active) return;
        if (revRes.state === 'ready') {
          setData(revRes.data);
        } else {
          setData(pubRes.data);
        }
      } else {
        setData(pubRes.data);
      }

      const listRes = await listOwnedConfigurationRevisions(request, null, abort.signal);
      if (!active) return;
      if (listRes.state === 'ready') {
        setRevisions(listRes.data.revisions);
      }
      setStatus('ready');
    })();

    return () => {
      active = false;
      abort.abort();
    };
  }, [request, onUnauthenticated, selectedRevision, reloadTick]);

  if (status === 'denied') return <BoundaryCard kind="denied" />;
  if (status === 'unavailable') return <BoundaryCard kind="unavailable" onRetry={refresh} />;

  const activeRevision = selectedRevision ?? data?.publication.revision ?? null;

  return (
    <section aria-label="Routing configuration" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Routing configuration
          </h1>
          <p className="text-sm text-muted-foreground">
            Inspect saved immutable revisions, registered destinations, and publication state.
          </p>
        </div>
        <Button variant="outline" onClick={refresh}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Refresh publication
        </Button>
      </div>

      <Separator />

      <Alert>
        <Info className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <AlertDescription>
          <strong>Runtime readiness: unknown.</strong> Publication does not activate routing. No
          health or budget guarantee is provided.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="space-y-1">
            <CardTitle className="tabular-nums">
              {data
                ? `Published revision: ${data.publication.revision ?? 'None'} · Generation ${data.publication.generation}`
                : 'Loading publication…'}
            </CardTitle>
            <CardDescription>
              Saved immutable revisions from POST /management/v1/routing-configurations/read.
            </CardDescription>
          </div>
          {data?.publication.revision !== null && data?.publication.revision !== undefined ? (
            <Badge variant="success">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Revision {data.publication.revision} published
            </Badge>
          ) : (
            <Badge variant="warning">Unpublished</Badge>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {revisions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {revisions.map((rev) => (
                <Button
                  key={rev.revision}
                  variant={activeRevision === rev.revision ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setSelectedRevision(rev.revision)}
                >
                  Revision {rev.revision}
                  {data?.publication.revision === rev.revision ? ' (published)' : ''}
                </Button>
              ))}
            </div>
          ) : null}

          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = lookupInput.trim();
              if (!/^[1-9]\d*$/u.test(trimmed)) {
                setLookupError('Enter a positive integer revision number.');
                return;
              }
              setLookupError(null);
              setSelectedRevision(Number(trimmed));
            }}
          >
            <Label className="flex-1 min-w-48">
              Saved revision number
              <Input
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="e.g. 2"
                aria-invalid={lookupError ? 'true' : undefined}
              />
            </Label>
            <Button type="submit" variant="outline">
              Read saved revision
            </Button>
          </form>
          {lookupError ? (
            <p role="alert" className="text-xs font-semibold text-destructive">
              {lookupError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {data?.configuration ? (
        <>
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="space-y-1">
                <CardTitle>Registered destinations</CardTitle>
                <CardDescription>
                  Allowed upstream origins registered in revision {activeRevision ?? 'current'}.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.configuration.providers.map((provider) => (
                <div
                  key={provider.id}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                      {provider.id}
                    </code>
                    <Badge variant={provider.kind === 'openrouter' ? 'router' : 'direct'}>
                      {provider.kind === 'openrouter' ? 'OpenRouter' : `Direct (${provider.kind})`}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground break-all">{provider.origin}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="space-y-1">
                <CardTitle>Ordered route candidates</CardTitle>
                <CardDescription>
                  Administrator-priority routing table with transport and final inference providers.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {data.configuration.routes.map((route) => (
                <div key={route.id} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Route className="size-4 text-muted-foreground" aria-hidden="true" />
                    <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                      {route.alias}
                    </code>
                    <Badge variant="secondary">{route.strategy}</Badge>
                    <Badge variant="outline">
                      Prompt sharing: {route.sharePrompt ? 'enabled' : 'disabled'}
                    </Badge>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Priority</TableHead>
                        <TableHead>Candidate ID</TableHead>
                        <TableHead>Transport</TableHead>
                        <TableHead>Final provider</TableHead>
                        <TableHead>Upstream model</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {route.candidates.map((cand) => (
                        <TableRow key={cand.id}>
                          <TableCell className="font-mono font-semibold">{cand.priority}</TableCell>
                          <TableCell className="font-mono text-xs">{cand.id}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {cand.transportProviderId}
                          </TableCell>
                          <TableCell>
                            <Badge variant={cand.providerSlug ? 'router' : 'direct'}>
                              {cand.providerId}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {cand.upstreamModelId}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ) : null}
    </section>
  );
}
