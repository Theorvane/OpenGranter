CREATE TABLE management_credentials (
  account_name text PRIMARY KEY CHECK (account_name ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  principal_id text NOT NULL REFERENCES iam_principals(principal_id),
  password_record text NOT NULL CHECK (password_record ~ '^scrypt-v1\$32768\$8\$3\$[0-9a-f]{64}\$[0-9a-f]{128}$'),
  revision text NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE management_auth_audit (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id text NOT NULL CHECK (length(request_id) BETWEEN 1 AND 256),
  operation text NOT NULL CHECK (operation IN ('enroll','login','logout','session','principal','models')),
  outcome text NOT NULL CHECK (outcome IN ('allowed','denied','throttled','unavailable')),
  principal_id text,
  policy_versions jsonb CHECK (policy_versions IS NULL OR jsonb_typeof(policy_versions) = 'array'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE management_credentials, management_auth_audit FROM PUBLIC;
REVOKE ALL ON SEQUENCE management_auth_audit_event_id_seq FROM PUBLIC;
