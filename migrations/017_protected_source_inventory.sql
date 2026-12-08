-- Inactive evidence only. No IAM, approved registry, secret or runtime pointer changes.
CREATE TABLE protected_import_namespaces (
  namespace text PRIMARY KEY
);
CREATE TABLE protected_import_snapshots (
  import_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  namespace text NOT NULL REFERENCES protected_import_namespaces,
  snapshot_id text NOT NULL,
  generation bigint NOT NULL CHECK (generation > 0 AND generation <= 9007199254740991),
  manifest_digest text NOT NULL CHECK (manifest_digest ~ '^[a-f0-9]{64}$'),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object' AND manifest @> '{"effectiveEnabled":false}'::jsonb AND manifest ?& ARRAY['snapshotId','exportGeneration'] AND manifest->>'snapshotId' = snapshot_id AND manifest->>'exportGeneration' = generation::text),
  state text NOT NULL CHECK (state IN ('applied', 'rolled-back')),
  UNIQUE(namespace, snapshot_id, generation)
);
CREATE TABLE protected_import_rows (
  import_id bigint NOT NULL REFERENCES protected_import_snapshots,
  source_kind text NOT NULL,
  source_id text NOT NULL,
  source_row_digest text NOT NULL CHECK (source_row_digest ~ '^[a-f0-9]{64}$'),
  effective_enabled boolean NOT NULL CHECK (NOT effective_enabled),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload) = 'object' AND payload @> '{"effectiveEnabled":false}'::jsonb AND payload ?& ARRAY['sourceKind','sourceId','sourceRowDigest']
    AND payload->>'sourceKind' = source_kind AND payload->>'sourceId' = source_id
    AND payload->>'sourceRowDigest' = source_row_digest
  ),
  PRIMARY KEY(import_id, source_kind, source_id)
);
CREATE TABLE protected_import_audit (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  namespace text NOT NULL REFERENCES protected_import_namespaces,
  request_id text NOT NULL,
  principal_id text,
  policy_versions jsonb NOT NULL CHECK (jsonb_typeof(policy_versions) = 'array'),
  operation text NOT NULL CHECK (operation IN ('dry-run', 'apply', 'rollback')),
  outcome text NOT NULL CHECK (outcome IN ('denied', 'planned', 'applied', 'existing', 'rolled-back', 'conflict')),
  manifest_digest text CHECK (manifest_digest ~ '^[a-f0-9]{64}$'),
  row_count bigint CHECK (row_count >= 0 AND row_count <= 65536),
  at_ms bigint NOT NULL CHECK (at_ms >= 0 AND at_ms <= 9007199254740991)
);
REVOKE ALL ON protected_import_namespaces, protected_import_snapshots,
  protected_import_rows, protected_import_audit FROM PUBLIC;
REVOKE ALL ON SEQUENCE protected_import_snapshots_import_id_seq,
  protected_import_audit_audit_id_seq FROM PUBLIC;
