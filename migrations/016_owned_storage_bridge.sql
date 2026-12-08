-- Preserve both published015 histories; never update their rows or SQL bytes.
DO $bridge$
DECLARE lineage text;
BEGIN
  SELECT checksum INTO STRICT lineage FROM schema_migrations WHERE version = '015';
  IF lineage = '0fc59dcc29ef42edfdb8965931c881084f32e4ac26a703d8545015d84c1eabed' THEN
    IF EXISTS (SELECT 1 FROM (VALUES ('owned_configuration_revisions'),('owned_configuration_publication'),('owned_configuration_audit')) AS required(name) LEFT JOIN pg_class c ON c.oid=to_regclass(required.name) WHERE c.relkind IS DISTINCT FROM 'r') OR to_regclass('reservation_principals') IS NOT NULL OR to_regclass('routing_reservations') IS NOT NULL OR to_regclass('routing_reservation_attempts') IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid owned storage bridge state';
    END IF;
    EXECUTE $missing$
-- No default policy or production limits are provisioned by this migration.
CREATE TABLE reservation_principals (
  principal_id text PRIMARY KEY,
  version text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  window_ms bigint NOT NULL CHECK (window_ms > 0),
  request_limit bigint NOT NULL CHECK (request_limit >= 0),
  budget numeric NOT NULL CHECK (budget >= 0),
  valid_until_ms bigint NOT NULL CHECK (valid_until_ms >= 0),
  blocked boolean NOT NULL DEFAULT false
);
CREATE TABLE routing_reservations (
  request_id text PRIMARY KEY,
  principal_id text NOT NULL REFERENCES reservation_principals,
  window_start_ms bigint NOT NULL,
  currency text NOT NULL,
  window_ms bigint NOT NULL,
  expires_at_ms bigint NOT NULL,
  owner_token text,
  binding jsonb NOT NULL,
  policy_version text NOT NULL,
  policy_snapshot jsonb NOT NULL
);
CREATE INDEX routing_reservations_principal_idx ON routing_reservations(principal_id, window_start_ms);
CREATE TABLE routing_reservation_attempts (
  request_id text NOT NULL REFERENCES routing_reservations,
  candidate_id text NOT NULL,
  liability numeric NOT NULL CHECK (liability >= 0),
  attempt_id text UNIQUE,
  started_at_ms bigint CHECK (started_at_ms >= 0),
  handed_off boolean NOT NULL DEFAULT false,
  allow_fallback boolean NOT NULL DEFAULT false,
  debit numeric CHECK (debit >= 0),
  evidence jsonb,
  PRIMARY KEY(request_id, candidate_id),
  CHECK (NOT handed_off OR attempt_id IS NOT NULL),
  CHECK ((attempt_id IS NULL) = (started_at_ms IS NULL))
);
$missing$;
  ELSIF lineage = '7426bc4403dde6b164e0adde7611ac1982b05aac509e07d2c431e9d59670531c' THEN
    IF EXISTS (SELECT 1 FROM (VALUES ('reservation_principals'),('routing_reservations'),('routing_reservation_attempts')) AS required(name) LEFT JOIN pg_class c ON c.oid=to_regclass(required.name) WHERE c.relkind IS DISTINCT FROM 'r') OR to_regclass('owned_configuration_revisions') IS NOT NULL OR to_regclass('owned_configuration_publication') IS NOT NULL OR to_regclass('owned_configuration_audit') IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid owned storage bridge state';
    END IF;
    EXECUTE $missing$
-- Additive opt-in storage. No legacy catalog/IAM/discovery pointer is changed.
CREATE TABLE owned_configuration_revisions (
  revision_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (revision_id BETWEEN 1 AND 9007199254740991),
  schema_version integer NOT NULL CHECK (schema_version = 1),
  configuration jsonb NOT NULL CHECK (jsonb_typeof(configuration) = 'object'),
  provenance jsonb CHECK (jsonb_typeof(provenance) = 'object'),
  registry_version text NOT NULL,
  created_at_ms bigint NOT NULL CHECK (created_at_ms BETWEEN 0 AND 9007199254740991),
  principal_id text NOT NULL,
  policy_versions jsonb NOT NULL CHECK (jsonb_typeof(policy_versions) = 'array')
);
CREATE TABLE owned_configuration_publication (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision_id bigint REFERENCES owned_configuration_revisions(revision_id),
  generation bigint NOT NULL CHECK (generation BETWEEN 0 AND 9007199254740990)
);
INSERT INTO owned_configuration_publication VALUES (true, NULL, 0);
CREATE TABLE owned_configuration_audit (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at_ms bigint NOT NULL CHECK (occurred_at_ms BETWEEN 0 AND 9007199254740991),
  request_id text NOT NULL CHECK (length(request_id) BETWEEN 1 AND 256),
  operation text NOT NULL CHECK (operation IN ('create', 'read', 'publish', 'import')),
  outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied', 'unauthenticated', 'unavailable', 'invalid', 'conflict', 'missing')),
  principal_id text,
  policy_versions jsonb NOT NULL CHECK (jsonb_typeof(policy_versions) = 'array'),
  revision_id bigint,
  generation bigint,
  registry_version text,
  CHECK (principal_id IS NOT NULL OR outcome IN ('unauthenticated', 'unavailable'))
);
CREATE INDEX owned_configuration_audit_request ON owned_configuration_audit(request_id, event_id);
$missing$;
  ELSE
    RAISE EXCEPTION 'Invalid owned storage bridge history';
  END IF;
END
$bridge$;
