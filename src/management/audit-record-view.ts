import { projectGatewayAuditEvent } from '../shared/audit/event-projection.ts';
import type { AuditHistoryEvent } from '../shared/audit/history-types.ts';
import type { CatalogElement } from './catalog-view.ts';
import { formatHistoryTimestamp } from './history-timestamp.ts';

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
      ['Credential ID', safe.credentialId ?? 'Unknown'],
    ]) {
      const pair = element('div', undefined, 'og-meta-pair');
      pair.append(element('dt', label, 'og-meta-term'), element('dd', value, 'og-meta-value'));
      fields.append(pair);
    }
    detail.append(fields, element('h3', 'Policy versions', 'og-meta-term'));
    if (!safe.policyVersions?.length)
      detail.append(element('p', 'No policy versions recorded.', 'og-muted'));
    else {
      const policies = element('ul', undefined, 'og-record-list');
      for (const policy of safe.policyVersions)
        policies.append(element('li', `${policy.id} · ${policy.version}`, 'og-code'));
      detail.append(policies);
    }
    detail.append(
      element('h3', 'Redacted metadata', 'og-meta-term'),
      element('pre', JSON.stringify(safe.details, null, 2), 'og-pre'),
    );
  } catch {
    detail.replaceChildren(element('summary', 'Audit record unavailable.'));
  }
  item.append(detail);
  return item;
}
