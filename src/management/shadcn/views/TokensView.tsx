import { KeyRound, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CatalogRequest } from '../../catalog-client.ts';
import { issueManagementToken } from '../../token-issue-client.ts';
import { revokeManagementToken } from '../../token-revoke-client.ts';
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

export interface TokensViewProps {
  readonly request: CatalogRequest;
  readonly initialPrincipalId?: string;
  readonly onUnauthenticated: () => void;
}

export function TokensView({
  request,
  initialPrincipalId = '',
  onUnauthenticated,
}: TokensViewProps) {
  const [principalId, setPrincipalId] = useState(initialPrincipalId);
  const [expiresAt, setExpiresAt] = useState('');
  const [reviewIssue, setReviewIssue] = useState(false);
  const [issueStatus, setIssueStatus] = useState<string | null>(null);
  const [issuedSecret, setIssuedSecret] = useState<{
    readonly credentialId: string;
    readonly token: string;
    readonly expiresAt: number;
  } | null>(null);

  const [credentialId, setCredentialId] = useState('');
  const [reviewRevoke, setReviewRevoke] = useState(false);
  const [revokeStatus, setRevokeStatus] = useState<string | null>(null);

  useEffect(() => {
    setPrincipalId(initialPrincipalId);
  }, [initialPrincipalId]);

  // Clear one-time revealed bearer tokens on unmount / view switch.
  useEffect(() => {
    return () => {
      setIssuedSecret(null);
    };
  }, []);

  async function confirmIssue() {
    setIssueStatus('Issuing proxy token…');
    setIssuedSecret(null);
    const parsedExpiry = Number(expiresAt.trim());
    const result = await issueManagementToken(request, principalId.trim(), parsedExpiry);
    setReviewIssue(false);
    if (result.state === 'unauthenticated') {
      onUnauthenticated();
      return;
    }
    if (result.state === 'ready') {
      setIssuedSecret({
        credentialId: result.credentialId,
        token: result.token,
        expiresAt: parsedExpiry,
      });
      setIssueStatus('Proxy token issued. Copy it now — it will not be shown again.');
    } else if (result.state === 'denied') {
      setIssueStatus('Access denied (HTTP 403): insufficient permission to issue token.');
    } else if (result.state === 'invalid_input') {
      setIssueStatus('Invalid input: check principal ID and expiry (Unix milliseconds).');
    } else {
      setIssueStatus('Token issuance unavailable (HTTP 405 in read-only preview or server error).');
    }
  }

  async function confirmRevoke() {
    setRevokeStatus('Revoking proxy token…');
    const result = await revokeManagementToken(request, credentialId.trim());
    setReviewRevoke(false);
    if (result.state === 'unauthenticated') {
      onUnauthenticated();
      return;
    }
    if (result.state === 'ready') {
      setRevokeStatus(
        result.revoked
          ? `Revoked credential ${credentialId.trim()}.`
          : `Credential ${credentialId.trim()} was already inactive or unknown.`,
      );
      setCredentialId('');
    } else if (result.state === 'denied') {
      setRevokeStatus('Access denied (HTTP 403): insufficient permission to revoke token.');
    } else if (result.state === 'invalid_input') {
      setRevokeStatus('Invalid credential ID.');
    } else {
      setRevokeStatus(
        'Token revocation unavailable (HTTP 405 in read-only preview or server error).',
      );
    }
  }

  return (
    <section aria-label="Proxy tokens" className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Proxy tokens</h1>
        <p className="text-sm text-muted-foreground">
          Issue ephemeral proxy tokens (shown once) or revoke by non-secret credential ID. Active
          token inventory listing is pending backend API support.
        </p>
      </div>

      <Separator />

      <Alert variant="info">
        <ShieldAlert className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <AlertDescription>
          Server enforces IAM permission, mandatory audit, and maximum lifetime caps (30 days human
          / 90 days service). Clearing displayed secrets does not revoke tokens.
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
              <CardTitle>Issue proxy token</CardTitle>
            </div>
            <Badge variant="secondary" className="font-mono text-xs">
              POST /management/v1/proxy-tokens
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <CardDescription>
              Issue a proxy token. The server enforces permission and lifetime.
            </CardDescription>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Label>
                Principal ID
                <Input
                  value={principalId}
                  onChange={(e) => setPrincipalId(e.target.value)}
                  placeholder="human-admin-01"
                />
              </Label>
              <Label>
                Expiry (Unix milliseconds, integer)
                <Input
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  placeholder="1798761600000"
                />
              </Label>
            </div>
            {!reviewIssue ? (
              <div>
                <Button
                  onClick={() => {
                    if (!principalId.trim() || !/^[1-9]\d*$/u.test(expiresAt.trim())) {
                      setIssueStatus(
                        'Enter a principal ID and positive integer Unix millisecond expiry.',
                      );
                      return;
                    }
                    setIssueStatus(null);
                    setReviewIssue(true);
                  }}
                >
                  Review issuance
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-semibold">
                  Confirm issuance for <code className="font-mono">{principalId.trim()}</code>{' '}
                  (expiry {expiresAt.trim()})?
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button variant="outline" size="sm" onClick={() => setReviewIssue(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => void confirmIssue()}>
                    Confirm issuance
                  </Button>
                </div>
              </div>
            )}
            {issueStatus ? (
              <p role="status" className="text-xs text-muted-foreground">
                {issueStatus}
              </p>
            ) : null}
            {issuedSecret ? (
              <div className="flex flex-col gap-2 rounded-lg bg-zinc-900 p-3 text-zinc-50 font-mono text-xs break-all">
                <div className="flex items-center justify-between gap-2">
                  <span>Credential ID: {issuedSecret.credentialId}</span>
                  <Button variant="secondary" size="sm" onClick={() => setIssuedSecret(null)}>
                    Clear secret
                  </Button>
                </div>
                <code>{issuedSecret.token}</code>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center gap-2">
              <Trash2 className="size-4 text-destructive" aria-hidden="true" />
              <CardTitle>Revoke proxy token</CardTitle>
            </div>
            <Badge variant="destructive" className="font-mono text-xs">
              POST /management/v1/proxy-tokens/revoke
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <CardDescription>
              Revoke a proxy token using its credential ID, not its bearer secret.
            </CardDescription>
            <Label>
              Credential ID
              <Input
                value={credentialId}
                onChange={(e) => setCredentialId(e.target.value)}
                placeholder="cred-sample-001"
              />
            </Label>
            {!reviewRevoke ? (
              <div>
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (!credentialId.trim()) {
                      setRevokeStatus('Enter a credential ID to revoke.');
                      return;
                    }
                    setRevokeStatus(null);
                    setReviewRevoke(true);
                  }}
                >
                  Review revocation
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-950">
                <p className="font-semibold">
                  Confirm revocation for credential{' '}
                  <code className="font-mono">{credentialId.trim()}</code>?
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button variant="outline" size="sm" onClick={() => setReviewRevoke(false)}>
                    Cancel
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => void confirmRevoke()}>
                    Confirm revocation
                  </Button>
                </div>
              </div>
            )}
            {revokeStatus ? (
              <p role="status" className="text-xs text-muted-foreground">
                {revokeStatus}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
