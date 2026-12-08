# Protected inactive source import

## Issue and problem

- Issue: #1052; parent THE-56, follow-up THE-66.
- Source credentials, models and settings are quarantined in Infra staging. Existing configuration import migrates one catalog route and treats registry mappings as approved; it cannot preserve all source inventory without conflating source observations and destination authority.

## Scope and expected behavior

- Protected versioned handoff v1 consumer, complete inactive source rows and provenance, dry-run and explicit apply, immutable snapshot/generation/digest/count/reference checks, idempotency and duplicate/collision denial, mandatory metadata audit, isolated rollback.
- Preserve all source IDs, null versus empty values, source disabled flags, all model families, six distinct custom rows and sensitive-setting references. Credential values flow only private file to secret store.
- Import creates no approved endpoint, principal, IAM grant, health, approval, active route or invocation. Production, deployment, identity trust and adapter endpoint dispatch are separate.

## Design

- New dedicated configuration modules: protected-import-manifest.ts (strict captured interchange), protected-import-service.ts (authorized audited dry-run/apply/rollback), protected-import-file.ts (bounded protected file/secret handling). Dedicated persistence/bootstrap modules follow verified Infra handoff/schema and coordinated ownership.
- Reuse existing policy evaluator, administrator approval/reservation/health gates. Never feed inventory observations into ApprovedConfigurationRegistry verified mappings or runtime approval.
- No edits to shared startup, gateway-service, provider adapters or current active configuration schema before coordination. LLM owns administrator endpoint binding/adapters; importer must not construct trusted admission handles.
- Infra owns isolated staging SQL and secret files; consumer aligns with sanitized schema when supplied. No invented deployment SQL or runtime publication API. Same source key/hash is idempotent; changed hash requires explicit new generation/reconciliation, never silent overwrite.
- Contracts: protected handoff v1, existing configuration/approval contracts. Source ownership/actual private artifact schema and integration remain explicit dependencies.

## TDD plan

- First tests reject invalid digest/count/reference/enabled rows and prove dry-run causes no store/secret writes; expected RED before implementation.
- Cover complete synthetic68 credential/63 platform/six custom/all-family inventory, duplicate/collision, null/empty, failure/audit rollback, explicit apply/replay/rollback, secret redaction and permissions, stale runtime authority denial.
- Public module boundaries with fake ports for routine cases; real local offline Postgres/HTTP where concrete verified adapter permits. No provider egress.
- Run targeted tests, type/lint/docs and npm run check. Record RED/GREEN and limitations in PR; do not claim full readiness from fixtures.

## Delivery

- Issue-numbered branch feat/1052-protected-inactive-import and separate PR; preserve parser PR1043 and private THE60 artifacts.
- Raw secrets never enter Git, logs, error causes, audit or Linear. Failures are fixed safe messages; sensitive settings stay references.
- Rollback changes only this isolated inactive metadata, not secrets/IAM/source runtime. Preserve FreeLLMAPI and fail closed on missing approval/health/settlement authority.

## Coordination and current evidence

- Fresh scoped sjungwon03 source read pinned canonical main at bfe14a84991b1abf4b66b0549c6d3550eb7523a6. Coordinator exclusively reserved additive017_protected_source_inventory.sql for1052/THE66 after checking main, all39 open PR paths and canonical applied history001..016; the reservation includes only the017 source allowlist/checksum and two017-specific migration-runner hooks. Preserve both015 histories,016 bridge and all published checksums; deployment347_import is separate evidence, never application migration history.
- The actual HANDOFFv1 adapter preserves exact exportGeneration/perKindCounts/full row metadata and original sourceRowDigest representation; manifest/rows/value file integrity remain distinct. Its pure planner compares captured rows with retained current references and emits only added, unchanged and exact previous-digest reconciliation requirements. All2801 original row hashes were privately verified without exposing records. Protected values remain unread; repository tests use synthetic source-values only.
- The dedicated017 reopen gate validates its exact checksum plus owned tables, constraints, keys, foreign keys, supported PostgreSQL catalog forms and applicable PUBLIC schema/table/column/sequence access before application use. It is deliberately conservative and does not claim universal SQL equivalence or an owner-privilege trust boundary.
- No approval, admission handle, IAM identity, health, budget or route publication is emitted.

## THE-66 PostgreSQL 17 compatibility follow-up

- Problem: the `017` reopen gate compares complete `pg_get_constraintdef` strings. PostgreSQL
  catalog deparser representation can differ between supported PostgreSQL 17 and the embedded
  PostgreSQL 18 test engine even when the protected schema semantics are unchanged; the
  fail-closed migration wrapper reports that as `MigrationUnavailable` and the gateway therefore
  never starts listening.
- Scope: retain the exact `017` checksum, table/column/identity/foreign-key/public-grant and
  sequence checks, but compare the supported check-constraint representation structurally after
  narrowly normalizing only documented deparser presentation differences. Unsupported shapes
  remain unavailable. This does not add a runtime/importer integration or change any activation,
  authority, or inactive-only behavior.
- TDD: first add an offline synthetic descriptor regression that differs only in the PostgreSQL
  17 constraint presentation and verify that the current exact comparator rejects it; then make
  the smallest structural comparator change and retain denial cases for changed predicates.
- Validation: run the focused protected-import migration tests and type/lint checks. A real
  PostgreSQL 17 container is intentionally not pulled or contacted in this offline follow-up.

## THE-66 database-collation ordering follow-up

- Problem: the descriptor query orders `pg_get_constraintdef` strings with the database
  collation. The CI `postgres:17` image uses glibc `en_US.utf8`, which ignores punctuation while
  sorting and places the audit `row_count` CHECK after `outcome`; C-collation clusters and the
  embedded engine do not. The ordered-list comparison then failed the `audit` check and every
  real-PostgreSQL migration path reported `MigrationUnavailable`.
- Scope: compare the exact canonical constraint definitions as a code-unit-sorted multiset.
  Definitions, counts, duplicates and every other descriptor field remain exact; order carries no
  authority. No checksum, DDL, activation, authority or inactive-only behavior changes.
- TDD: an offline regression returns verified descriptors in reversed order and failed for the
  expected reason before the change; a duplicated-constraint case remains denied. Local
  disposable PostgreSQL 17.12 clusters with C and ICU `en-US-u-ka-shifted` collations reproduced
  the failure and pass after the change.
