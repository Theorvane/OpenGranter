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

## Main integration validation (item331 / merge decision item310)

- Resume from reviewed b3e6c0a09a7453ca40996721133581c590921bad against fetched main bfe14a84991b1abf4b66b0549c6d3550eb7523a6, which includes merged #1034 and #1038. Merge rather than rebase preserves reviewed ancestry and permits a normal fast-forward PR-branch push.
- The only manual conflict is concurrent introductory sections in docs/openrouter-compatibility.md. Retain the exact OpenCode baseline and installed owned-routing evidence sections together. Other overlaps in acceptance and the owned-runtime contract merge automatically, retaining both requirements/evidence sets.
- No production correction, policy, domain term, capability expansion or new acceptance claim is introduced. The reviewed OpenCode test file and reproduction guide remain byte-identical. Current-main production, migration, UI and installed-process behavior must remain untouched in the PR delta.
- Rerun the pinned OpenCode1.18.5 suite and standard Node22 full check; report exact candidate head/base and separate local, hosted and fresh independent-review evidence. Previous-head approval does not approve this new integration head. No merge, formal approval, activation, deployment or live-provider call is authorized by this validation work.
- Fresh pinned-client execution passed24/24 with zero skips/failures/cancellation on Node22.23.2/PGlite; log /tmp/og-1035-resume-client.log. The default-concurrency npm run check encountered two existing direct/dual shutdown tests exceeding their unchanged15000ms deadlines while neighboring migration/startup cases took15–23s; the partial run was stopped through only its verified task-owned process group after retaining /tmp/og-1035-resume-full.log. No aggregate success is claimed for that run.
- Both original shutdown cases then passed alone2/2 without source or timeout changes (8.8s and6.5s); log /tmp/og-1035-resume-shutdown.log. Rerun every check gate with only Node test-file concurrency bounded to2: npm run typecheck, npm run lint, node --experimental-strip-types --test --test-concurrency=2 test/*.test.ts, python3 scripts/check.py and npm run compatibility:check. Test selection, assertions, skips and deadlines are unchanged. Keep this resource-bounded result distinct from canonical hosted CI and the interrupted local run.
- The complete resource-bounded gate run passed11051 total/11021 pass/30 conditional skips/zero fail or cancel; log /tmp/og-1035-resume-bounded-full.log. All type/lint/document/secret and six pinned-schema gates passed. The24 optional OpenCode skips are covered by the separate24/24 actual-client run; remaining conditional cases do not establish installed PostgreSQL or live-provider certification. Fresh hosted CI and independent exact-head review remain required after the integration push.

### Exact installed-client command and scope (review clarification)

The fresh24/24 result above is the targeted owned-gateway suite in
test/postgres-owned-gateway.test.ts, not scripts/conformance-opencode.ts.
From /tmp/og-opencode-1035, the exact executed command was:

```sh
PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp \
  OPENGRANTER_OPENCODE=/tmp/og-opencode-client-1035/node_modules/opencode-darwin-arm64/bin/opencode \
  node --experimental-strip-types --test --test-name-pattern='owned OpenCode' \
  test/postgres-owned-gateway.test.ts > /tmp/og-1035-resume-client.log 2>&1
```

The retained log has SHA-256
eb45c3b1540dfce61a263967ab3ec98ad6454344187fbdda76d8bf419e632dba.
It starts with owned OpenCode text /v1 router=false, ends with owned OpenCode
completion-audit /api/v1 router=true, and captures this final TAP summary:

```text
1..24
# tests 24
# suites 0
# pass 24
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 305962.153667
```

These24 cases are two bases × direct OpenAI/singleton OpenRouter × six modes
(text, Default Deny, model Deny, transport Deny, final-provider Deny and
completion-audit failure). Each case checks the actual executable version.
This matches the #1035 / THE-51 owned acceptance section and reproduction guide;
independent execution of this PR's installed-client acceptance uses this targeted
suite. The separate npm run compatibility:opencode command runs the existing98
managed/delegated text/tool/image/native probes through a different fixture.
It does not target the authenticated owned composition and cannot substitute for
the24-case owned result. This PR makes no fresh98/98 claim and does not introduce
a requirement to rerun that separate inventory; a partial run of it is not a
completed result for either suite. This clarification changes no tests or scope.
