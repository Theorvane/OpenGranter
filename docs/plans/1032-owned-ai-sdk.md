# Offline owned AI SDK baseline

## Issue and problem

- Issue: #1032; Linear THE-46 under THE-20; Orca item298.
- Existing AI SDK tests exercise managed/delegated handlers, while merged #1030 has owned HTTP/OpenAI SDK evidence. Actual AI SDK consumption of the authenticated owned gateway remains uncertified.
- Fresh main and merged #1030: 73138fbe4f6eda8d2a23a2a5435dd0fb9de515e6. THE-17/18/19/41 are Done; complete Linear search and open GitHub inventory show no duplicate baseline. Coordinator confirmed ownership and no relevant hold.

## Scope and expected behavior

- Test pinned ai 7.0.153 / @openrouter/ai-sdk-provider 3.1.0 over real local HTTP on both bases, direct OpenAI and singleton-bounded OpenRouter fixtures, text/function nonstream and streaming, including client-side execution and continuation.
- Verify current authentication, Default Deny and explicit model/transport/final-provider Deny, quota, durable usage/audit barriers, runtime expiry, cancellation and no uncertain replay through actual client calls.
- Fix at most one reproducible bounded compatibility gap if found; otherwise deliver conformance tests and explicit evidence limitations without production changes.
- No UI/#1031 work, provider expansion, activation, merge, deployment, live/paid calls, external prompts or full #116 certification. Synthetic prompts stay local. Preserve IAM, secrets, usage, audit and reservation contracts.

## Design

- Reuse the persisted configuration, real token service, migration-backed reservation/audit fixture and owned Node request server in test/postgres-owned-gateway.test.ts. Use an origin-asserting SDK fetch wrapper with maxRetries zero and bounded calls; injected upstream fetchers return deterministic fixtures without network contact.
- Reuse existing runtime capability modes and accounting. No new policy, domain term or ADR is needed. Existing glossary and contracts remain authoritative.
- Update docs/openrouter-compatibility.md, docs/acceptance.md and contracts/owned-runtime-gateway.md to distinguish offline actual-client evidence from installed, distributed and live acceptance. Product behavior is unchanged unless one bounded defect is reproduced.
- Open decisions: any newly discovered product/policy expansion stays outside this slice and is reported, never silently implemented.

## TDD plan

- Add actual-client baseline before changing production code; if it fails, preserve the command and expected HTTP failure, then add/reuse a meaningful regression before the smallest correction. A green baseline is valid verification evidence and does not justify manufacturing a failure.
- Cover approved text/function paths and continuation accounting; security denials before secret/contact; quota, audit failure, expiry, malformed response and cancellation without replay.
- Run focused Node22 owned HTTP tests, typecheck/lint, then canonical TMPDIR=/private/tmp npm run check. Keep author, hosted CI and independent exact-head evidence separate.

## Delivery

- Record plan first, add deterministic client tests, investigate one bounded gap only if present, update evidence/limitations and run required checks.
- Create a review-only PR with plan and exact results. Coordinator arranges independent sjungwon03-ai review; retain PR ownership through checks and findings. No merge authority.
- Risk: pinned SDK fixtures establish only the named local paths, not every client option, provider, operational installation or live behavior. Test-only changes can be reverted without affecting runtime state.

## Verification evidence

- The initial invocation failed because npm ci had not yet installed the pinned SDK. After installation, all 16 actual-client success paths reached valid results but fixture assertions failed: nonexistent reservation state column, JSON property-order-sensitive continuation matching and an incorrect OpenRouter provider.order/allow_fallbacks expectation instead of the existing singleton provider.only wire. Corrected assertions pass16/16; these are setup/test defects, not production RED evidence.
- Expanded success/denial/post-response suite passes68/68, lifecycle cancellation and fresh continuation-authorization extension passes8/8. Exact HTTP-status denial selection passes40/40 (401 authentication;403 Default Deny/destination IAM;429 quota;400 capability;503 expired authority/audit), ensuring unrelated rejections cannot satisfy security cases.
- Initial strict checks exposed empty-schema test tool inference (missing execute and Promise<never> output). Explicit synthetic execution/output typing corrected the fixture without changing strictness. Final standalone Node22.23.2 typecheck and lint pass; lint retains repository warnings/informational diagnostics. Planning/link/contract/fixture-secret checker passes.
- Canonical Node22.23.2 TMPDIR=/private/tmp npm run check passes:10983total/10979pass/0fail/cancel/4 existing conditional skips, including all76 new actual-client cases; strict types, lint, planning/link/contract/fixture-secret scan and all6 pinned compatibility gates pass. Raw log:/tmp/1032-full-check2.log. Its first attempt stopped at the test-helper type error before tests. Final standalone strict types/lint also pass after adding exact-status assertions; that addition preceded this full run's owned-gateway test process.
- No production code, dependency, migration, domain model or product behavior changed. Existing PRD/architecture requirements remain authoritative; this slice updates acceptance and compatibility evidence only. No installed PostgreSQL or live inference evidence is claimed. Hosted CI and independent exact-head review remain separate pending evidence.
