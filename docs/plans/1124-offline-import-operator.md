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

## Publication recommendation and limits

Recommend independent exact-candidate review after PM releases publication, then a draft
PR linked to this plan, full CI and required approval before merge. No release is inferred
from synthetic success. A deployment-approved operator module, real issuer/JWKS/identity
and reference verification remain explicitly unsupplied; the executable has no permissive
fallback. Adapter code is trusted local executable code and cannot be sandboxed by this
wrapper. Cancellation requires cooperative adapters. Backup/restore is a documented
maintenance procedure, not an executed recovery claim. No real source artifact, account,
provider, staging deployment, production change or held-author recovery was used.
