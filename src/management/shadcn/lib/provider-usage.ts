import type { UsageRecord } from '../../../usage/record-usage.ts';

export const STACKED_BAR_VIEWBOX_WIDTH = 1000;

export interface ProviderPaletteEntry {
  readonly label: string;
  readonly fillClass: string;
  readonly swatchClass: string;
}

const KNOWN_PROVIDER_PALETTE: Readonly<Record<string, ProviderPaletteEntry>> = {
  openai: {
    label: 'OpenAI',
    fillClass: 'fill-emerald-600',
    swatchClass: 'bg-emerald-600',
  },
  anthropic: {
    label: 'Anthropic',
    fillClass: 'fill-amber-500',
    swatchClass: 'bg-amber-500',
  },
  google: {
    label: 'Google',
    fillClass: 'fill-blue-500',
    swatchClass: 'bg-blue-500',
  },
  openrouter: {
    label: 'OpenRouter',
    fillClass: 'fill-pink-500',
    swatchClass: 'bg-pink-500',
  },
  groq: {
    label: 'Groq',
    fillClass: 'fill-orange-500',
    swatchClass: 'bg-orange-500',
  },
  cerebras: {
    label: 'Cerebras',
    fillClass: 'fill-violet-500',
    swatchClass: 'bg-violet-500',
  },
  mistral: {
    label: 'Mistral',
    fillClass: 'fill-yellow-500',
    swatchClass: 'bg-yellow-500',
  },
  unattributed: {
    label: 'Unattributed',
    fillClass: 'fill-slate-400',
    swatchClass: 'bg-slate-400',
  },
};

const FALLBACK_PALETTE: readonly Omit<ProviderPaletteEntry, 'label'>[] = [
  { fillClass: 'fill-cyan-500', swatchClass: 'bg-cyan-500' },
  { fillClass: 'fill-indigo-500', swatchClass: 'bg-indigo-500' },
  { fillClass: 'fill-teal-500', swatchClass: 'bg-teal-500' },
  { fillClass: 'fill-rose-500', swatchClass: 'bg-rose-500' },
  { fillClass: 'fill-sky-500', swatchClass: 'bg-sky-500' },
];

export function resolveProviderVisual(providerId: string | null): ProviderPaletteEntry {
  if (!providerId || providerId.trim().length === 0) {
    return KNOWN_PROVIDER_PALETTE.unattributed as ProviderPaletteEntry;
  }
  const normalized = providerId.trim().toLowerCase();
  const known = KNOWN_PROVIDER_PALETTE[normalized];
  if (known) return known;

  for (const [key, entry] of Object.entries(KNOWN_PROVIDER_PALETTE)) {
    if (key !== 'unattributed' && normalized.startsWith(`${key}-`)) {
      return { ...entry, label: providerId.trim() };
    }
  }

  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  const fallback = FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length] ?? {
    fillClass: 'fill-slate-500',
    swatchClass: 'bg-slate-500',
  };
  return {
    label: providerId.trim(),
    ...fallback,
  };
}

export interface ProviderUsageSegment {
  readonly providerId: string;
  readonly label: string;
  readonly totalTokens: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly requestCount: number;
  readonly sharePct: number;
  readonly x: number;
  readonly width: number;
  readonly fillClass: string;
  readonly swatchClass: string;
}

export interface ProviderUsageSummary {
  readonly totalTokens: number;
  readonly reportedRecords: number;
  readonly excludedMissingRecords: number;
  readonly segments: readonly ProviderUsageSegment[];
}

export function buildProviderUsageSummary(records: readonly UsageRecord[]): ProviderUsageSummary {
  const buckets = new Map<
    string,
    {
      providerId: string;
      totalTokens: number;
      promptTokens: number;
      completionTokens: number;
      requestCount: number;
    }
  >();

  let totalTokens = 0;
  let reportedRecords = 0;
  let excludedMissingRecords = 0;

  for (const row of records) {
    const isReported = row.usage.status === 'reported' || row.usage.status === 'partial';
    const rowTokens = row.usage.totalTokens;
    if (!isReported || rowTokens === null || rowTokens <= 0) {
      excludedMissingRecords += 1;
      continue;
    }
    reportedRecords += 1;
    totalTokens += rowTokens;

    const rawProvider =
      row.actualInferenceProviderId && row.actualInferenceProviderId.trim().length > 0
        ? row.actualInferenceProviderId.trim()
        : 'unattributed';
    const key = rawProvider.toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.totalTokens += rowTokens;
      existing.promptTokens += row.usage.promptTokens ?? 0;
      existing.completionTokens += row.usage.completionTokens ?? 0;
      existing.requestCount += 1;
    } else {
      buckets.set(key, {
        providerId: rawProvider,
        totalTokens: rowTokens,
        promptTokens: row.usage.promptTokens ?? 0,
        completionTokens: row.usage.completionTokens ?? 0,
        requestCount: 1,
      });
    }
  }

  if (totalTokens <= 0 || buckets.size === 0) {
    return {
      totalTokens: 0,
      reportedRecords,
      excludedMissingRecords,
      segments: [],
    };
  }

  const sorted = [...buckets.values()].sort((a, b) => {
    if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
    return a.providerId < b.providerId ? -1 : a.providerId > b.providerId ? 1 : 0;
  });

  const segments: ProviderUsageSegment[] = [];
  let cursor = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (!item) continue;
    const isLast = i === sorted.length - 1;
    const rawWidth = Math.round((item.totalTokens / totalTokens) * STACKED_BAR_VIEWBOX_WIDTH);
    const width = isLast
      ? Math.max(0, STACKED_BAR_VIEWBOX_WIDTH - cursor)
      : Math.max(1, Math.min(rawWidth, STACKED_BAR_VIEWBOX_WIDTH - cursor));
    const sharePct = Math.round((item.totalTokens / totalTokens) * 1000) / 10;
    const visual = resolveProviderVisual(
      item.providerId === 'unattributed' ? null : item.providerId,
    );

    segments.push({
      providerId: item.providerId,
      label: visual.label,
      totalTokens: item.totalTokens,
      promptTokens: item.promptTokens,
      completionTokens: item.completionTokens,
      requestCount: item.requestCount,
      sharePct,
      x: cursor,
      width,
      fillClass: visual.fillClass,
      swatchClass: visual.swatchClass,
    });
    cursor += width;
  }

  return {
    totalTokens,
    reportedRecords,
    excludedMissingRecords,
    segments,
  };
}

export function formatCompactTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 10_000) return `${(count / 1_000).toFixed(1)}K`;
  return count.toLocaleString('en-US');
}
