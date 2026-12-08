import { projectGatewayAuditEvent } from '../shared/audit/event-projection.ts';
import type { AuditHistoryEvent } from '../shared/audit/history-types.ts';
import type { CatalogElement } from './catalog-view.ts';
import { formatHistoryTimestamp } from './history-timestamp.ts';

const auditDetailFields = [
  ['Model', 'modelAlias'],
  ['Route version', 'routeVersion'],
  ['Selected candidate', 'candidateId'],
  ['Attempt ID', 'attemptId'],
  ['Recorded upstream target', 'upstreamModelId'],
  ['Outcome', 'outcome'],
  ['Failure category', 'failureCategory'],
  ['Denial reason', 'reason'],
  ['Possibly billed', 'possiblyBilled'],
  ['Upstream completed', 'upstreamCompleted'],
  ['Count', 'count'],
  ['Target principal', 'targetPrincipalId'],
  ['Read mode', 'mode'],
] as const;

/** One already-authorized page row. No fetch, cache, content retention or authority. */
export function renderAuditRecord(root: CatalogElement, row: AuditHistoryEvent): CatalogElement {
  const element = (tag: string, text?: string, className?: string) => {
    const node = root.ownerDocument.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className !== undefined) node.setAttribute('class', className);
    return node;
  };
  const item = element('li', undefined, 'og-record-item');
  const detail = element('details', undefined, 'og-details');
  // Never serialize the supplied object: reuse the shared metadata allowlist.
  try {
    if (!/^[1-9][0-9]{0,18}$/u.test(row.eventId) || BigInt(row.eventId) > 9223372036854775807n)
      throw new Error();
    const safe = projectGatewayAuditEvent(
      {
        ...row.details,
        kind: row.kind,
        requestId: row.requestId,
        principalId: row.principalId,
        credentialId: row.credentialId,
        policyVersions: row.policyVersions,
      },
      row.occurredAt,
    );
    detail.append(
      element(
        'summary',
        `${formatHistoryTimestamp(safe.occurredAt)} · ${safe.kind} · ${safe.principalId ?? 'Unknown'} · ${safe.requestId}`,
      ),
    );
    const fields = element('dl', undefined, 'og-meta-grid');
    for (const [label, value] of [
      ['Event ID', row.eventId],
      ['Occurred at (UTC)', formatHistoryTimestamp(safe.occurredAt)],
      ['Occurred at (Unix ms)', String(safe.occurredAt)],
      ['Event kind', safe.kind],
      ['Request ID', safe.requestId],
      ['Principal ID', safe.principalId ?? 'Unknown'],
      ...auditDetailFields.map(([label, key]) => {
        const value = safe.details[key];
        const isScalar =
          typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
        return [label, isScalar ? String(value) : 'Unknown'];
      }),
    ]) {
      const pair = element('div', undefined, 'og-meta-pair');
      pair.append(element('dt', label, 'og-meta-term'), element('dd', value, 'og-meta-value'));
      fields.append(pair);
    }
    detail.append(fields);
    if (typeof safe.details.upstreamModelId === 'string') {
      detail.append(
        element(
          'p',
          'The recorded upstream target does not confirm which model served the request.',
          'og-muted',
        ),
      );
    }
    if (safe.details.possiblyBilled === true) {
      detail.append(
        element('p', 'A possibly billed attempt does not confirm a charge.', 'og-muted'),
      );
    }
  } catch {
    detail.replaceChildren(element('summary', 'Audit record unavailable.'));
  }
  item.append(detail);
  return item;
}
