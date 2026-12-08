# Configuration revision navigation

## Issue and problem

- Issue: #641; parented implementation follow-up THE-48 under THE-38 / THE-21.
- Current main c7b1ea8c supports immutable revision reads but requires knowing a revision number.
- Shared worktree Git rejects dubious ownership; implementation uses a standalone private clone without shared metadata changes.

## Scope and expected behavior

- Add a bounded metadata view to the existing authenticated read operation and explicit UI list/selection controls.
- Return only numeric revision and creation time, descending by revision. No configuration, credentials, references, principal, model content or arbitrary persisted strings enter list responses.
- Preserve active-human SSO, current routing:ReadConfiguration, mandatory read audit and sanitized failures. Every continuation is independently authorized.
- No write/provisioning authority, runtime activation, deployment, provider calls or Jev transmission. Publication still requires explicit confirmation, fresh read metadata, CAS and current registry validation.

## Design

- POST read accepts strict `{view:'revisions',limit:1..50,cursor:null|string}`. UI requests 20 rows. Cursor `v1:<limit>:<last revision>` is a bounded keyset position, not a capability or snapshot token. Reject malformed, mismatched-size, nonexistent-anchor and unsafe-number cursors. Only the server's returned continuation should be used.
- Query only revision_id/created_at_ms, descending primary-key order, LIMIT limit+1. New higher revisions appear on refresh, not subsequent pages. Concurrent commits do not yield a transactional multi-page snapshot; no total count or complete-history guarantee is made. Gaps are legal; no offset scan or configuration JSON read is needed.
- Explicit Load/Refresh saved revisions and Older revisions controls replace guessed-number-only navigation while retaining known-number lookup. Selecting a listed revision uses the existing exact read API, never list metadata as publication authority.
- Use the panel's existing single pending controller, epoch, denial lock and disposal rules. Clear list data on errors/identity loss and discard the list before registration and reload it after saves. Native buttons and focused status/alerts provide keyboard behavior.
- Alternatives: a new list operation/action or signed session cursor would expand authority/infrastructure without a need; reuse the existing read boundary instead. Registry provisioning, exact historical snapshots and runtime readiness remain separate decisions.
- Contracts: owned-route-configuration.md and owned-configuration-viewer.md; PRD, architecture and acceptance are updated with this slice.

## TDD plan

- First add public HTTP/embedded SQL pagination and UI list-selection tests; record expected failures before implementation.
- Cover empty/ordered pages, gaps/new revisions, all page bounds and cursor misuse, default/explicit denial and revoked identity, required audit/SQL failure, privacy, detached controls and stale/disposed completions, keyboard and CAS preservation.
- Implement the smallest read-view/query/client/panel change; run focused tests then Node22 npm run check and installed SQL checks where available.

## Delivery

- Plan/contracts precede tests and production code; reuse #641 on a new issue-numbered branch.
- Include RED/GREEN logs, full checks and inspected real 360/390/1280/1440 browser captures. Request coordinator frozen-head sjungwon03-ai review and address findings; no merge authorized.
- Rollback disables list controls/view without changing stored revisions or publication. Partial/uncertain mutations retain existing refresh-before-retry guidance.

## Verification

- RED: initial public HTTP/PGlite empty list returned 400 instead of 200; panel selection/disposal tests failed for missing Load saved revisions. Focused stale-page recovery and readable UTC creation-time assertions also failed before their fixes.
- GREEN: 89 focused configuration HTTP/PGlite/UI and installed PostgreSQL/driver cases pass with no skips or failures. The HTTP-backed panel now loads metadata and selects an exact revision before the existing revoked-publication denial; its focused regression passes separately after that test expansion. Concurrency includes simultaneous installed-SQL append/continuation, sequence gaps, disabled competing controls and suppression of detached/late completions.
- Node v22.23.2 final `PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp OPENGRANTER_TEST_DATABASE_URL=<disposable-local-cluster> npm run check` passed: 11,021 tests, 11,018 passes, three existing conditional skips, zero failures/cancellations (285.1 seconds). Typecheck, full lint, planning/link/fixture-secret checker and six pinned compatibility schemas passed. Installed PostgreSQL 17 uses a new private cluster and random schemas, never a production database.
- Initial aggregate without canonical TMPDIR reproduced five existing Codex-auth fixture failures plus an empty-list fixture expecting the wrong Load/Refresh label; the assertion was corrected and no authentication implementation changed. A subsequent obsolete aggregate was stopped when finalizing UTC display; only the final complete result above is claimed.
- The explicit reviewed browser build passed with `npm run management:build -- src/management/owned-configuration-panel.ts --output <private-temporary-output>`. Invoking that CLI without its required entry rejects as designed.
- [Nine inspected actual Orca captures and native keyboard evidence](../verification/641-configuration-revision-navigation/README.md) cover 360/390/1280/1440 and populated/empty/loading/denied/stale/unavailable states. Fixture evidence establishes neither deployed SSO/runtime acceptance nor assistive-technology certification.
- Current main remained c7b1ea8c at the last pre-PR read. The standalone clone has no alternates/hardlinks to shared Git metadata. Hosted exact-head CI and independent sjungwon03-ai review remain PR gates; no merge/deployment is authorized.
