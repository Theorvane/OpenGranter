# Offline protected inactive import operator

## Issue and problem

- Issue: #1124; authorized operator scope item 928, following merged #1058.
- The inactive import bootstrap has no narrow offline executable.

## Scope and expected behavior

- One bounded JSON request on stdin; one safe JSON result and a nonzero failure exit.
- Explicit locally reviewed operator module supplies the existing PostgreSQL connection,
  namespace, immutable handoff pins, approved token verifier and reference-only boolean verifier.
- Existing exact human binding and both configuration permissions remain mandatory.
- No defaults, migration execution, issuer/role/grant creation, raw credential access,
  listener, provider call, deployment or publication. Synthetic fixtures only.

## Design

- Wrap createPostgresProtectedImportBootstrap; validate complete existing migration history
  against current sources before execution without applying DDL. Keep the existing 017
  schema gate. A reference verifier must return literal true.
- The module is trusted operator code, never selected from the request. No bundled trust
  adapter is approved by this change; deployment-specific approval remains a dependency.
- Contracts: [operator](../../contracts/protected-import-operator.md), existing
  [plan](1052-protected-inactive-import.md). No new domain terms or irreversible decisions.

## TDD plan

- First test imports the absent operator and fails; then cover dry-run, exact apply,
  replay, rollback, failed authorization, malformed/nonboolean reference verification,
  history mismatch, and private error output through its public boundary.
- Use newly migrated disposable synthetic PostgreSQL, with embedded PostgreSQL fallback.
- Run targeted tests, npm run check, and record exact limitations.

## Delivery

- Branch feat/1124-offline-import-operator; local candidate only until PM release.
- Document minimal inputs, local packaging and isolated 017 backup/migration/rollback.
- Rollback changes only inactive metadata state and retains evidence; restoring a database
  backup is a separate isolated operator action. No shared or actual databases are used.

## Local candidate evidence (2026-12-08)

- Base: merged #1058 main `a569c1a8afc2a9fbd6f1a3897c2506e83bede6d0`.
  Actor verified with command-scoped `GH_TOKEN` from `gh auth token --user sjungwon03`
  and `gh api user`; issue #1124 created under that identity. No push or PR.
- RED: `node --experimental-strip-types --test test/protected-import-operator.test.ts`
  failed with the expected missing operator module before implementation. Local evidence:
  `/tmp/og1124-red.log`.
- Native PostgreSQL 17.12: new `/tmp/og1124-pg.1L90ff` cluster, private Unix socket,
  TCP disabled, fresh random per-test schemas; no pre-existing database was contacted.
  `OPENGRANTER_MIGRATION_TEST_SOCKET=/tmp/og1124-pg.1L90ff node
  --experimental-strip-types --test --test-concurrency=1
  test/protected-import-operator.test.ts test/protected-import-bootstrap.test.ts`:
  4 passed, 0 failed, 0 skipped. The lifecycle uses the actual packaged child process
  with a synthetic exact-reference/token adapter, existing synthetic human binding and
  dual permissions; dry-run, changed-pin conflict, apply, exact replay, missing permission
  denial, rollback/replay, reapply conflict and altered history all pass. Cluster stopped.
  Local evidence: `/tmp/og1124-pg-cli-green.log`.
- Additional final embedded operator tests: 2 passed, 0 failed, 0 skipped
  (`/tmp/og1124-embedded-green.log`). Cover missing verifiers, thrown verifier failures,
  nonboolean/false references, private setup/parser/size failures and cleanup.
- `npm run check`: exit 0, 11,662 passed, 0 failed, 33 skipped out of 11,695 tests;
  type/lint/planning/fixture-secret and six pinned compatibility schema checks passed
  (`/tmp/og1124-check.log`). Repository lint retains existing warnings/information;
  changed-file Biome is clean. Final test/type-only refinements were rechecked with
  focused tests and full typecheck; final documentation and diff checks also pass.
- One initial native child fixture checked `credential-1` instead of the fixture's actual
  `secret:synthetic-1`; the correctly fail-closed unavailable result exposed that test
  setup error. Corrected the synthetic verifier, then reran to the green evidence above.

## Review #6296323953 fixes (2026-12-11)

- Base: merged `origin/main` `3462da7d5568dd85bd6f44caf999f9d99945ae26` without
  rewriting `807c62d`; the architecture conflict keeps both the built-in management and
  this operator section. The trusted bundle is now the complete `001..018` set, including
  `018_builtin_management.sql`; the 017 reopen gate stays explicit.
- Signals: SIGINT/SIGTERM handlers stay attached until cleanup finishes, the first signal
  destroys a blocked stdin read, and cancellation is checked before `openOperator()` and
  before parsing. Original stdin chunks and the joined buffer are cleared before `close()`.
  Stdin decoding is fatal UTF-8.
- Operator: ports, including a configuration-identifier namespace, are validated and
  captured before any await or database access; the connection keeps its receiver.
  History is checked in a `SET TRANSACTION READ ONLY` preflight and re-verified inside every
  bootstrap transaction, including the serialized mutating store transaction, closing the
  preflight-to-commit gap. The re-check takes no history row locks; migrations must not run
  concurrently with operator use.
- RED against `807c62d` code (`/tmp/pr1125-red.log`): 6 of 9 tests failed for the expected
  reasons: lossy UTF-8 reached `JSON.parse`, the original stdin chunk was retained, both
  signal tests hung before cleanup, the post-preflight history change still applied, and
  an invalid namespace reached the database. Missing/extra `001..018` history, historical
  015 checksums and cleanup failure after a committed apply were new coverage that passed.
- GREEN: embedded focused operator and protected import tests 40 passed, 0 failed; a new
  disposable native PostgreSQL 17 cluster (private socket, TCP disabled) ran the operator,
  bootstrap and protected import tests: 42 passed, 0 failed, 0 skipped
  (`/tmp/pr1125-pg-green.log`). `npm run check` after the merge: exit 0; 11,756 tests,
  11,723 passed, 0 failed, 33 skipped; type, lint (existing warnings only), planning and
  six pinned compatibility schema checks passed (`/tmp/pr1125-check.log`).

## Re-review #6298316748 fix (2026-12-11)

- Low regression: a non-Buffer `Uint8Array` stdin chunk was retained twice (original and
  copy), doubling the joined request so parsing failed closed. Each chunk is now retained
  exactly once; a `Uint8Array` is wrapped as a `Buffer` view over the same memory, so
  clearing it still clears the original chunk.
- RED (`/tmp/pr1125-fix2-red.log`): the stdin clearing test now requires the exact request
  digest to parse successfully; it failed with `missing (uint8array)` while the Buffer mode
  passed. GREEN: embedded focused operator and protected import tests 40 passed, 0 failed.

## Publication recommendation and limits

Recommend independent exact-candidate review after PM releases publication, then a draft
PR linked to this plan, full CI and required approval before merge. No release is inferred
from synthetic success. A deployment-approved operator module, real issuer/JWKS/identity
and reference verification remain explicitly unsupplied; the executable has no permissive
fallback. Adapter code is trusted local executable code and cannot be sandboxed by this
wrapper. Cancellation requires cooperative adapters. Backup/restore is a documented
maintenance procedure, not an executed recovery claim. No real source artifact, account,
provider, staging deployment, production change or held-author recovery was used.
