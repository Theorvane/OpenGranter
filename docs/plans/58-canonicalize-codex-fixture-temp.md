# THE-58: Canonicalize the Codex fixture temporary base

## Issue and problem

- Issue: [THE-58](https://linear.app/theorvane/issue/THE-58/test-investigate-local-codex-auth-fixture-baseline-failures)
- Problem and affected users: The local synthetic Codex OAuth fixture suite fails on macOS before its synthetic CLI starts. This blocks maintainers from validating the existing operator-wrapper behavior.
- Current behavior and evidence: `tmpdir()` returns a logical `/var/...` path on macOS, while `prepareHome` deliberately rejects a parent whose `realpath` differs. Every fixture home is created under that logical base, producing five prerequisite failures on Node 22.23.2 and 26.8.2.

## Scope and expected behavior

- In scope: Canonicalize only the fixture's temporary base with `realpath(tmpdir())` before `mkdtemp` in `test/codex-auth.test.ts`.
- Out of scope: Production authentication/path validation, credentials, login, provider calls, #1018's descendant-readiness hunk, deployment, and API behavior.
- User-visible behavior and API or data contract: No public behavior or contract changes. The synthetic fixture continues to create a private test home below a physical temporary parent and continues to test that a symlink home is rejected.
- Permission, secret, usage, and audit effects: None. Fixtures contain no real credentials and make no network calls.

## Design

- Proposed flow and affected components: Resolve the system temporary directory once for each fixture, then create the fixture root under that physical directory. Keep the existing synthetic binary, environment scrubbing assertions, and explicit symlink rejection case unchanged.
- Alternatives considered and reason for the choice: Changing production validation would broaden the security-sensitive operator policy and is excluded. Setting `TMPDIR` externally is not reproducible in ordinary local/CI test runs. Canonicalizing only the fixture base preserves the tested policy.
- Open decisions and dependencies: None for this test-only patch. #1018 changes the separate Linux descendant-readiness block and remains untouched.
- Links to updated PRD, architecture, acceptance scenarios, contract cases, and ADRs where relevant: Existing behavior remains covered by [Codex OAuth contract](../../contracts/codex-oauth.md) and [acceptance section](../acceptance.md#codex-operator-oauth-first-slice); no updates are required because product behavior is unchanged.

## TDD plan

- First behavior-focused test or contract case and expected red result: Run the unchanged Codex fixture test with the default macOS logical temporary directory; expect 8 pass, 5 fail, and 2 Linux skips because the fixture cannot start its synthetic child.
- Additional success, denial, failure, and edge cases: Verify Node 22 and Node 26 offline runs pass with 13 pass and 2 Linux skips; retain the explicit symlink-home rejection assertion.
- Smallest implementation expected to make the tests pass: Import `realpath` in the test and call `mkdtemp(join(await realpath(tmpdir()), 'og-codex-auth-'))`.
- Refactoring and full-check commands: `npm ci --ignore-scripts --offline`; `node --experimental-strip-types --test test/codex-auth.test.ts`; `/opt/homebrew/opt/node@22/bin/node --experimental-strip-types --test test/codex-auth.test.ts`; `npm run check` under the supported Node 22 runtime.

## Delivery

- Implementation steps: Record the plan, preserve red evidence, apply the one-line fixture-base change, collect green evidence, commit on the issue branch, open a linked PR, and monitor required checks/review.
- Risks and rollback or recovery: The test must not accidentally stop checking symlink rejection. Revert the single test and plan commit if the physical temporary directory is unavailable.
- Verification evidence to include in the pull request: Exact baseline revision, Node 22/26 commands and pass/fail/skip counts, `npm run check` output, no overlap with #1018, and confirmation that no real authentication or provider operation ran.
