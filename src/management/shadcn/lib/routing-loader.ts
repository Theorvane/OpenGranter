import type { CatalogRequest } from '../../catalog-client.ts';
import {
  type ConfigurationRead,
  listOwnedConfigurationRevisions,
  readOwnedConfiguration,
} from '../../owned-configuration-client.ts';

export interface RoutingRevisionSummary {
  readonly revision: number;
  readonly createdAtMs: number;
}

export type RoutingViewLoadResult =
  | {
      readonly status: 'ready';
      readonly data: ConfigurationRead;
      readonly revisions: readonly RoutingRevisionSummary[];
    }
  | {
      readonly status: 'unauthenticated' | 'denied' | 'unavailable' | 'cancelled';
      readonly data: null;
      readonly revisions: readonly [];
    };

/**
 * Loads publication status, optional revision detail, and revision history.
 * Fails closed on HTTP 401 (`unauthenticated`) at every step, stopping further
 * requests and returning empty data so stale private routing details are never retained.
 */
export async function loadRoutingViewState(
  request: CatalogRequest,
  selectedRevision: number | null,
  signal: AbortSignal = new AbortController().signal,
): Promise<RoutingViewLoadResult> {
  const pubRes = await readOwnedConfiguration(request, null, signal);
  if (signal.aborted) return { status: 'cancelled', data: null, revisions: [] };
  if (pubRes.state === 'unauthenticated') {
    return { status: 'unauthenticated', data: null, revisions: [] };
  }
  if (pubRes.state === 'denied') {
    return { status: 'denied', data: null, revisions: [] };
  }
  if (pubRes.state !== 'ready') {
    return { status: 'unavailable', data: null, revisions: [] };
  }

  let nextData: ConfigurationRead = pubRes.data;
  const targetRev = selectedRevision ?? pubRes.data.publication.revision;
  if (targetRev !== null) {
    const revRes = await readOwnedConfiguration(request, targetRev, signal);
    if (signal.aborted) return { status: 'cancelled', data: null, revisions: [] };
    if (revRes.state === 'unauthenticated') {
      return { status: 'unauthenticated', data: null, revisions: [] };
    }
    if (revRes.state === 'denied') {
      return { status: 'denied', data: null, revisions: [] };
    }
    if (revRes.state === 'ready') {
      nextData = revRes.data;
    }
  }

  const listRes = await listOwnedConfigurationRevisions(request, null, signal);
  if (signal.aborted) return { status: 'cancelled', data: null, revisions: [] };
  if (listRes.state === 'unauthenticated') {
    return { status: 'unauthenticated', data: null, revisions: [] };
  }

  return {
    status: 'ready',
    data: nextData,
    revisions: listRes.state === 'ready' ? listRes.data.revisions : [],
  };
}
