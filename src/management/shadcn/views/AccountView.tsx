import { History, KeyRound, RefreshCw, ShieldCheck, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { CatalogRequest } from '../../catalog-client.ts';
import {
  type CurrentPrincipal,
  createCurrentPrincipalClient,
} from '../../current-principal-client.ts';
import { Alert, AlertDescription } from '../components/ui/alert.tsx';
import { Badge } from '../components/ui/badge.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Separator } from '../components/ui/separator.tsx';
import { BoundaryCard } from './BoundaryCard.tsx';

export interface AccountViewProps {
  readonly request: CatalogRequest;
  readonly onOpenHistory: (principalId: string) => void;
  readonly onOpenTokens: (principalId: string) => void;
  readonly onUnauthenticated: () => void;
}

export function AccountView({
  request,
  onOpenHistory,
  onOpenTokens,
  onUnauthenticated,
}: AccountViewProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'unavailable'>('loading');
  const [principal, setPrincipal] = useState<CurrentPrincipal | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (tick < 0) return;
    let active = true;
    const client = createCurrentPrincipalClient(request);
    setStatus('loading');
    void client.read().then((res) => {
      if (!active) return;
      if (res.state === 'unauthenticated') {
        active = false;
        onUnauthenticated();
        return;
      }
      if (res.state === 'ready') {
        setPrincipal(res.data);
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
  }, [request, tick, onUnauthenticated]);

  if (status === 'denied') return <BoundaryCard kind="denied" />;
  if (status === 'unavailable') return <BoundaryCard kind="unavailable" onRetry={refresh} />;

  return (
    <section aria-label="Account" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Account</h1>
          <p className="text-sm text-muted-foreground">
            Current authenticated principal from GET /management/v1/principal. Not a login API or
            permission grant.
          </p>
        </div>
        <Button className="min-h-11 md:min-h-9" onClick={refresh}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Refresh account
        </Button>
      </div>

      <Separator />

      <Card>
        <CardHeader className="border-b">
          <CardTitle className="flex items-center gap-2">
            <User className="size-4 text-muted-foreground" aria-hidden="true" />
            Authenticated principal
          </CardTitle>
          {principal ? (
            <CardAction>
              <Badge variant="secondary">{principal.kind}</Badge>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {status === 'loading' || !principal ? (
            <p className="text-sm text-muted-foreground">Loading account identity…</p>
          ) : (
            <>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Principal ID</dt>
                  <dd className="m-0 mt-1">
                    <code className="rounded bg-muted px-2 py-1 font-mono text-xs font-semibold text-foreground border border-border">
                      {principal.id}
                    </code>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Principal kind</dt>
                  <dd className="m-0 mt-1 font-medium text-foreground">{principal.kind}</dd>
                </div>
              </dl>

              <Alert className="border-blue-200 bg-blue-50 text-blue-950">
                <ShieldCheck className="size-4" aria-hidden="true" />
                <AlertDescription className="text-blue-950">
                  History uses explicit principal filters. Usage requires usage:ReadAll and audit
                  requires audit:Read; Account identity does not grant either permission.
                </AlertDescription>
              </Alert>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  className="min-h-11 md:min-h-9"
                  onClick={() => onOpenHistory(principal.id)}
                >
                  <History className="size-4" aria-hidden="true" />
                  View history for this account
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11 md:min-h-9"
                  onClick={() => onOpenTokens(principal.id)}
                >
                  <KeyRound className="size-4" aria-hidden="true" />
                  Prepare token for this account
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
