# Canonicalize the Codex fixture temporary base

## Issue and problem

- Issue: `#1102` (tracked in Linear as `THE-58`)
- Problem and affected users: On macOS, the synthetic Codex authentication fixture can create its temporary root through the logical `/var` path. The intentional production check rejects a credential home whose parent resolves through a symlink to `/private/var`, so local fixture cases fail before their synthetic child process runs.
- Current behavior and evidence: Before this change, the focused offline suite is expected to report five failures on macOS while the fixture root comes from `tmpdir()` without canonicalization. The explicit symlink credential-home rejection remains a separate required case.

## Scope and expected behavior

- In scope: Canonicalize only the synthetic fixture temporary base with `realpath(tmpdir())` before `mkdtemp` in `test/codex-auth.test.ts`.
- Out of scope: Production authentication behavior, credential handling, provider calls, real login, and changes to the explicit symlink-rejection case.
- User-visible behavior and API or data contract: None; this changes only local synthetic test setup.
- Permission, secret, usage, and audit effects: None. Fixture secrets remain synthetic and no credentials or live services are used.

## Design

- Proposed flow and affected components: Resolve the OS temporary directory's physical path, then create the fixture root beneath it. Fixture cleanup and all existing test cases remain unchanged.
- Alternatives considered and reason for the choice: Weakening the production symlink-parent check would change security behavior and is rejected. Canonicalizing the fixture is the smallest macOS-specific setup correction.
- Open decisions and dependencies: None. This replacement candidate supersedes PR `#1051` and remains independent of other pull requests.
- Links to updated PRD, architecture, acceptance scenarios, contract cases, and ADRs where relevant: No product behavior changes, so no PRD, architecture, acceptance, contract, or ADR update is needed.

## TDD plan

- First behavior-focused test or contract case and expected red result: Run `node --experimental-strip-types --test test/codex-auth.test.ts` before the fixture change on macOS; fixture cases should fail because the production parent-path check detects the logical `/var` parent.
- Additional success, denial, failure, and edge cases: Run the same focused suite on supported Node 22 and Node 26 where available. Retain the existing explicit symlink credential-home rejection case unchanged.
- Smallest implementation expected to make the tests pass: Use `await realpath(tmpdir())` as the `mkdtemp` base in the fixture.
- Refactoring and full-check commands: Run the focused suite on Node 22 and Node 26, `npx biome check test/codex-auth.test.ts`, `npm run typecheck`, `python3 scripts/check.py`, and `npm run check` when applicable.

## Delivery

- Implementation steps: Add this plan, capture macOS red evidence, make the one-line fixture-base correction plus its import, capture green evidence, and open a replacement PR that closes `#1102` and references `THE-58` and `#1051`.
- Risks and rollback or recovery: The change is test-only and can be reverted by removing the canonicalization; the production rejection path is deliberately untouched.
- Verification evidence to include in the pull request: Exact base and head revisions, Node 22/26 focused red and green counts, applicable-check results, and any full-check limitation unrelated to this patch.
