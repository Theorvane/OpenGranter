import { createHash } from 'node:crypto';
import { canonical } from '../../src/gateway/owned-runtime-approval.ts';

export const byteDigest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const settingKey = 'settings-' + byteDigest(Buffer.from('synthetic-setting')).slice(0, 20);
function syntheticValues(): Record<string, object> {
  return {
    'credential-1': { id: 1, configuration: 'synthetic-only' },
    [settingKey]: { value: null, empty: '' },
  };
}
export function syntheticHandoff() {
  const sourceRuntimeRevision = 'a'.repeat(40);
  const rows = [
    {
      disposition: 'quarantined',
      effectiveEnabled: false,
      metadata: {
        customIdentity: 'synthetic-custom-1',
        historicalStatus: 'unknown',
        id: 1,
        liveValidity: 'unknown',
        platform: 'synthetic-platform',
        routeReady: false,
        sourceDisabledPreserved: true,
      },
      reason: 'not-authorized',
      sourceEnabled: false,
      sourceId: '1',
      sourceKind: 'api_keys',
      sourceRevision: sourceRuntimeRevision,
      sourceValueHash: '1'.repeat(64),
      sourceValueRef: 'protected:api-key-1',
      credentialRef: 'secret:synthetic-1',
    },
    {
      disposition: 'quarantined',
      effectiveEnabled: false,
      metadata: {
        context_window: null,
        display_name: 'Synthetic',
        enabled: 1,
        endpoint_scope: '',
        id: 1,
        intelligence_rank: 0,
        key_id: 1,
        model_id: 'synthetic-model',
        monthly_token_budget: '',
        paid_input_per_m: null,
        paid_output_per_m: null,
        platform: 'synthetic-platform',
        rpd_limit: null,
        rpm_limit: null,
        size_label: '',
        source: 'synthetic',
        speed_rank: 0,
        supports_tools: 0,
        supports_vision: 0,
        tpd_limit: null,
        tpm_limit: null,
      },
      reason: 'not-authorized',
      sourceEnabled: true,
      sourceId: '1',
      sourceKind: 'models',
      sourceRevision: sourceRuntimeRevision,
      sourceValueHash: null,
      sourceValueRef: null,
      credentialRef: null,
    },
    {
      disposition: 'quarantined',
      effectiveEnabled: false,
      metadata: { key: 'synthetic-setting' },
      reason: 'not-authorized',
      sourceEnabled: null,
      sourceId: 'synthetic-setting',
      sourceKind: 'settings',
      sourceRevision: sourceRuntimeRevision,
      sourceValueHash: '2'.repeat(64),
      sourceValueRef: 'protected:setting-1',
      credentialRef: null,
    },
  ].map(({ credentialRef, ...source }) => {
    const key =
      source.sourceKind === 'api_keys'
        ? 'credential-1'
        : source.sourceKind === 'settings'
          ? settingKey
          : undefined;
    const original = {
      ...source,
      sourceValueRef: key ? 'source-value:' + key : null,
      sourceValueHash: key ? byteDigest(Buffer.from(canonical(syntheticValues()[key]))) : null,
    };
    return {
      ...original,
      credentialRef,
      sourceRowDigest: byteDigest(
        Buffer.from(canonical({ ...original, secretRef: credentialRef })),
      ),
    };
  });
  const rowsEnvelope = {
    formatVersion: 1,
    snapshotId: 'synthetic-snapshot',
    exportGeneration: 1,
    rows,
  };
  return encodeHandoff(rowsEnvelope);
}

export function encodeHandoff(
  envelope: ReturnType<typeof JSON.parse>,
  values: Record<string, object> = syntheticValues(),
) {
  const rowsBytes = Buffer.from(JSON.stringify(envelope));
  const valuesBytes = Buffer.from(canonical(values));
  const perKindCounts: Record<string, number> = {
    api_keys: 0,
    models: 0,
    embedding_models: 0,
    media_models: 0,
    fallback_config: 0,
    profiles: 0,
    profile_models: 0,
    settings: 0,
    quirks: 0,
    quirk_targets: 0,
    model_overrides: 0,
    catalog_model_tombstones: 0,
    custom_model_tombstones: 0,
    key_monthly_usage: 0,
  };
  for (const row of envelope.rows)
    perKindCounts[row.sourceKind] = (perKindCounts[row.sourceKind] ?? 0) + 1;
  const manifest = {
    formatVersion: 1,
    snapshotId: envelope.snapshotId,
    sourceRuntimeRevision: 'a'.repeat(40),
    sourceSnapshotDigest: 'b'.repeat(64),
    digestAlgorithm: 'sha256',
    exportGeneration: envelope.exportGeneration,
    perKindCounts,
    rowCount: envelope.rows.length,
    sourceValuesDigest: byteDigest(valuesBytes),
    rowsFileDigest: byteDigest(rowsBytes),
    sourceManifestFileDigest: 'd'.repeat(64),
    effectiveEnabled: false,
    consumerContract: 'HANDOFFv1 evidence only; Backend runtime consumer pending',
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  return {
    manifestBytes,
    rowsBytes,
    valuesBytes,
    expectedManifestDigest: byteDigest(manifestBytes),
    expectedSnapshotId: envelope.snapshotId as string,
    expectedGeneration: envelope.exportGeneration as number,
  };
}

/** All invented values; matches source cardinalities without copying protected records. */
export function completeSyntheticHandoff() {
  const template = JSON.parse(syntheticHandoff().rowsBytes.toString('utf8')).rows;
  const values: Record<string, object> = {};
  const rows: Record<string, unknown>[] = [];
  function row(
    sourceKind: string,
    sourceId: string,
    metadata: Record<string, unknown>,
    sourceEnabled: boolean | null,
  ) {
    let key: string | undefined;
    if (sourceKind === 'api_keys') key = `credential-${sourceId}`;
    else if (['settings', 'profiles', 'quirks'].includes(sourceKind))
      key = `${sourceKind}-${byteDigest(Buffer.from(sourceId)).slice(0, 20)}`;
    if (key) values[key] = { synthetic: true, id: sourceId, nested: { absent: null, empty: '' } };
    const original = {
      sourceKind,
      sourceId,
      sourceRevision: 'a'.repeat(40),
      sourceEnabled,
      effectiveEnabled: false,
      disposition: 'quarantined',
      reason: 'not-authorized',
      metadata,
      sourceValueRef: key ? `source-value:${key}` : null,
      sourceValueHash: key ? byteDigest(Buffer.from(canonical(values[key]))) : null,
      secretRef: sourceKind === 'api_keys' ? `secret:synthetic-${sourceId}` : null,
    };
    const { secretRef, ...rest } = original;
    rows.push({
      ...rest,
      credentialRef: secretRef,
      sourceRowDigest: byteDigest(Buffer.from(canonical(original))),
    });
  }
  for (let id = 1; id <= 68; id++)
    row(
      'api_keys',
      String(id),
      {
        ...template[0].metadata,
        id,
        platform: `synthetic-platform-${id <= 63 ? id : 1}`,
        customIdentity: id >= 63 ? `synthetic-custom-${id}` : null,
      },
      id !== 68,
    );
  for (let id = 1; id <= 691; id++)
    row(
      'models',
      String(id),
      {
        ...template[1].metadata,
        id,
        model_id: `synthetic-model-${id}`,
        key_id: id <= 129 ? null : 1,
      },
      true,
    );
  for (let id = 1; id <= 37; id++)
    row(
      'embedding_models',
      String(id),
      {
        dimensions: 1,
        display_name: 'Synthetic embedding',
        enabled: 1,
        family: 'synthetic',
        id,
        key_id: null,
        max_input_tokens: 1,
        model_id: `synthetic-embedding-${id}`,
        platform: 'synthetic-platform-1',
        priority: 0,
        quota_label: '',
      },
      true,
    );
  for (let id = 1; id <= 57; id++)
    row(
      'media_models',
      String(id),
      {
        display_name: 'Synthetic media',
        enabled: 1,
        endpoint_scope: id === 1 ? null : '',
        id,
        key_id: null,
        meta_json: null,
        modality: 'synthetic-media',
        model_id: `synthetic-media-${id}`,
        platform: 'synthetic-platform-1',
        priority: 0,
        quota_label: '',
      },
      true,
    );
  row('profiles', '1', { auto_sort: null, id: 1, routing_strategy: null, sort_order: 0 }, null);
  for (let id = 1; id <= 691; id++) {
    row('fallback_config', String(id), { enabled: 1, id, model_db_id: id, priority: id }, true);
    row(
      'profile_models',
      String(id),
      { enabled: 1, id, model_db_id: id, priority: id, profile_id: 1 },
      true,
    );
  }
  for (let id = 1; id <= 19; id++) {
    row('settings', `synthetic-setting-${id}`, { key: `synthetic-setting-${id}` }, null);
    row(
      'key_monthly_usage',
      `synthetic-month-${id}`,
      { key_id: id, month: '2099-01', requests: 0, tokens: 0 },
      null,
    );
  }
  for (let id = 1; id <= 226; id++)
    row('quirks', String(id), { id, severity: 'synthetic', slug: `synthetic-quirk-${id}` }, null);
  for (let id = 1; id <= 301; id++)
    row(
      'quirk_targets',
      String(id),
      { id, model_glob: null, platform: 'synthetic-platform-1', quirk_id: ((id - 1) % 226) + 1 },
      null,
    );
  return encodeHandoff(
    { formatVersion: 1, snapshotId: 'synthetic-complete-snapshot', exportGeneration: 1, rows },
    values,
  );
}
