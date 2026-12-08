import { type AuditExportResult, createSsoAuditExportClient } from './audit-client.ts';
import type { CatalogRequest } from './catalog-client.ts';
import {
  createSsoUsageExportClient,
  type UsageExportFilters,
  type UsageExportResult,
} from './usage-export-client.ts';

const MAX_BYTES = 8 * 1024 * 1024;

export interface FilteredHistoryExportOptions {
  /** The caller aborts on departure, expiry, logout or identity change. */
  readonly signal: AbortSignal;
  readonly maxPages?: number;
  readonly maxBytes?: number;
  readonly maxDurationMs?: number;
}

export type FilteredHistoryExportResult =
  | {
      readonly state: 'ready';
      readonly csv: string;
      readonly pages: number;
      readonly bytes: number;
    }
  | Exclude<AuditExportResult | UsageExportResult, { readonly state: 'ready' }>
  | { readonly state: 'limit_exceeded' };

function boundedInteger(value: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= max;
}

/** Collects authorized server CSV in one bounded action. No partial output is returned. */
export async function exportFilteredHistoryCsv(
  kind: 'usage' | 'audit',
  request: CatalogRequest,
  filters: UsageExportFilters,
  options: FilteredHistoryExportOptions,
): Promise<FilteredHistoryExportResult> {
  const { signal, maxPages = 50, maxBytes = MAX_BYTES, maxDurationMs = 60_000 } = options;
  if (
    (kind !== 'usage' && kind !== 'audit') ||
    !boundedInteger(maxPages, 100) ||
    !boundedInteger(maxBytes, MAX_BYTES) ||
    !boundedInteger(maxDurationMs, 120_000)
  )
    return { state: 'invalid_query' };
  if (signal.aborted) return { state: 'cancelled' };

  const deadline = performance.now() + maxDurationMs;
  let captured: UsageExportFilters;
  try {
    const { principalId, model, requestId, fromMs, toMs, limit } = filters;
    // Whole export starts from page one; displayed-page cursors are not copied.
    captured = {
      ...(principalId === undefined ? {} : { principalId }),
      ...(model === undefined ? {} : { model }),
      ...(requestId === undefined ? {} : { requestId }),
      ...(fromMs === undefined ? {} : { fromMs }),
      ...(toMs === undefined ? {} : { toMs }),
      ...(limit === undefined ? {} : { limit }),
    };
  } catch {
    return { state: signal.aborted ? 'cancelled' : 'invalid_query' };
  }
  if (signal.aborted) return { state: 'cancelled' };

  const client =
    kind === 'usage' ? createSsoUsageExportClient(request) : createSsoAuditExportClient(request);
  const abort = () => client.invalidate();
  signal.addEventListener('abort', abort, { once: true });

  let expired = false;
  const timer = setTimeout(
    () => {
      expired = true;
      abort();
    },
    Math.max(0, deadline - performance.now()),
  );
  const stopped = () => expired || performance.now() >= deadline;
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let header: string | undefined;
  let cursor: string | undefined;
  let bytes = 0;
  try {
    for (let pages = 1; pages <= maxPages; pages++) {
      if (signal.aborted) return { state: 'cancelled' };
      if (stopped()) return { state: 'unavailable' };
      const result = await client.read({
        ...captured,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (signal.aborted) return { state: 'cancelled' };
      if (stopped()) return { state: 'unavailable' };
      if (result.state !== 'ready') return result;

      const csv = result.csv.replace(/^\ufeff/u, '');
      const end = csv.indexOf('\r\n');
      if (end < 0 || !csv.endsWith('\r\n')) return { state: 'unavailable' };
      const pageHeader = csv.slice(0, end + 2);
      if (
        !/^"[^"\r\n]+"(?:,"[^"\r\n]+")*\r\n$/u.test(pageHeader) ||
        (header !== undefined && header !== pageHeader)
      )
        return { state: 'unavailable' };
      header = pageHeader;
      // Skip only the repeated header; quoted fields can contain embedded CRLF.
      const rows = csv.slice(end + 2);
      if (result.hasMore && !rows) return { state: 'unavailable' };
      const part = pages === 1 ? csv : rows;
      bytes += encoder.encode(part).byteLength;
      if (bytes > maxBytes) return { state: 'limit_exceeded' };
      parts.push(part);
      if (!result.hasMore) {
        const complete = parts.join('');
        if (signal.aborted) return { state: 'cancelled' };
        return stopped()
          ? { state: 'unavailable' }
          : { state: 'ready', csv: complete, pages, bytes };
      }
      if (result.nextCursor === null) return { state: 'unavailable' };
      // The canonical clients already reject nonprogressing continuation keys.
      cursor = result.nextCursor;
    }
    return { state: 'limit_exceeded' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    client.invalidate();
  }
}
