# Offline owned OpenCode baseline

## Issue and problem

- GitHub #1035; Linear THE-51 under THE-20.
- Verify repository-supported OpenCode 1.18.5 against the authenticated owned gateway. Existing OpenCode probes target managed/delegated handlers; merged #1033 verifies AI SDK consumption, not this application.
- API-verified current main is c7b1ea8c1a0b91868c4aaedc6f29bc9cf29f20f3. Complete project/open GitHub inventories found no scoped duplicate or relevant hold. THE-17/18/19 and prior THE-20 children are Done; THE-10/THE-20 remain open. PR1034/THE-48 UI is separate.

## Scope and expected behavior

- Use an actual exact-version client with isolated config/data/cache/state and synthetic input, loopback owned HTTP, deterministic fixed-host injected upstream fixtures, both compatible bases, configured model listing and representative text.
- Measure whether model listing contacts discovery, rather than assuming it does. Record endpoints, unsupported paths, exact blockers and next feasible steps.
- Preserve current IAM/Default Deny, reservations, expiry, mandatory audit/accounting, cancellation and no uncertain replay. Exercise security/failure cases where the actual client permits a bounded probe.
- No new policy, activation, deployment, merge, paid/live calls, external prompts, UI edits or full compatibility claim. At most one small reproduced existing-contract defect may be fixed with regression evidence.

## Design

- Reuse the migration-backed owned gateway fixture and isolated bounded OpenCode process helpers. Every upstream response is injected; no provider network or real key is used.
- Keep actual-client execution explicit and opt-in because CI need not install a global OpenCode binary. Default tests retain existing fixture/security coverage.
- Update OpenCode reproduction, acceptance, owned contract and OpenRouter compatibility evidence. PRD/architecture behavior and domain terminology do not change for a verification-only slice.
- An independent reviewer must verify the exact PR head separately from author and hosted results. No unresolved product decision is converted into a requirement.

## TDD plan

- Add the actual-client measurement before any production correction. Preserve any initial failure and classify client/setup/fixture failures separately from production RED.
- If a compatibility defect is reproduced, first add a meaningful public-boundary regression, record expected RED, make the smallest fix and rerun GREEN. A passing baseline requires no artificial RED.
- Verify discovery admission is non-consuming; text requires usage/audit completion. Add bounded Deny and persistence-failure measurements without changing gateway controls.
- Run focused actual-client probes, Node22 typecheck/lint, and canonical TMPDIR=/private/tmp npm run check.

## Delivery

- Plan precedes implementation; publish review-only PR with reproducible commands and exact limitations. Keep THE-20 open.
- Shared mounted Git metadata emitted dubious-ownership/AppleDouble index errors; work uses private standalone clone /tmp/og-opencode-1035 without shared/global repair.
- Rollback for test/document-only work is reverting the change; it never activates a gateway. Any unavailable client or unsupported client request stays an explicit blocker, with no speculative runtime expansion.
- Report author execution, hosted CI and independent review separately, and resolve findings before reporting review-ready.

## Verification evidence

- Initial environment discovery found default installed OpenCode 1.19.6; it was not used as evidence for the pinned version. Temporary npm installation with scripts disabled supplied the Darwin ARM64 OpenCode 1.18.5 binary, checked through the isolated process helper.
- Acquisition: npm install --prefix /tmp/og-opencode-client-1035 --no-audit --no-fund --ignore-scripts opencode-ai@1.18.5. Actual binary: /tmp/og-opencode-client-1035/node_modules/opencode-darwin-arm64/bin/opencode, SHA-256: 45922f63cf068f5c72d44cf18d1cde9816f359668258608b0272e54c304106c1. No global client/configuration was changed.
- Initial four probes returned400 because the new fixture incorrectly approved function-stream-v1 for the client's text-only request. Captured synthetic request shape showed text messages and no tools; selecting the existing text-stream-v1 fixture corrected all four probes. This was test-fixture failure, not a production defect or production RED/GREEN claim.
- Expanded explicit client command passed24/24 on Node22.23.2/PGlite: four successful text cases, sixteen IAM Deny cases, four required completion-audit failure cases. No production defect was reproduced and no production code changed. Final exact assertions additionally validate the catalog IDs, reservation count and content/token privacy; canonical validation follows.
- Actual model listing makes zero HTTP requests; separate authenticated harness GET models measures discovery without admission. Automatic discovery is blocked by the pinned configured-provider workflow; the next feasible step is administrator-approved explicit alias configuration, not a gateway behavior change. Broader client integration remains outside scope.
- Final author canonical check: PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp OPENGRANTER_OPENCODE=/tmp/og-opencode-client-1035/node_modules/opencode-darwin-arm64/bin/opencode npm run check passed on Node22.23.2/PGlite: 11032 total, 11028 pass, zero fail/cancel, four existing conditional skips. All24 installed-client cases ran and passed, with final exact catalog/reservation/privacy assertions; typecheck, lint, planning/link/contract/fixture-secret checks and all six pinned schema gates passed. No installed PostgreSQL result is claimed.
- Author logs: /tmp/og-1035-baseline.log (fixture failures), /tmp/og-1035-baseline2.log (four corrected passes), /tmp/og-1035-expanded.log (24 passes), /tmp/og-1035-check.log (final full check). Hosted and independent exact-head results remain separate pending evidence; ordinary hosted CI skips the24 opt-in application cases.
