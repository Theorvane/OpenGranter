# Explicit reservation policy configuration

## Issue and problem

- Issue: [#1041](https://github.com/Theorvane/OpenGranter/issues/1041), THE-56 / THE-20.
- Trusted tooling needs a source-independent validator before supplying explicit principal reservation policy configuration. Existing durable admission validates persisted rows, but there is no reusable pure configuration boundary.
- THE-18's six reservation policies and THE-20's versioned administrator authority, automatic health, non-consuming discovery and uncertain-execution rules are already approved. This change does not reopen them.

## Scope and expected behavior

- Add a pure TypeScript parser for explicit principalId, version, currency, windowMs, requestLimit, budget, validUntil and blocked values, matching the current reservation schema and exact decimal representation.
- Require trusted expected principal/version/currency/window and a valid current timestamp; reject mismatch and expiry at or before now. Preserve exact Unicode principal references and decimal strings. No coercion, inferred defaults or rounding.
- A validated blocked or zero-quota/budget configuration remains restrictive; a parsed record grants neither IAM nor admission. No database, HTTP, source protocol, provisioning writes, secrets, settlement, health or production numeric settings are added.
- Contract: [reservation policy configuration](../../contracts/reservation-policy-configuration.md). Acceptance is added to the existing planning documents without changing public inference behavior.

## Design

- New dedicated `src/usage/reservation-policy-configuration.ts` follows the existing `reservation_principals` schema and durable service field semantics. A separately supplied expected context prevents wrong-principal/version/currency/window substitution; retained-state currency/window invariants remain enforced by the existing service.
- Return a detached immutable validated record; fixed safe errors never echo configuration or dependency exceptions.
- Rejected alternatives: modifying durable admission duplicates existing guards and adds deployment coupling; adding a source-specific HTTP/file/identity protocol would guess at unverified authority; provisioning SQL would require separate authenticated/audited mutation semantics.
- Production integration and trust decisions remain outside this patch. The parser proves representation and consistency only; it cannot prove that an operator/source is authorized or a price is correct.

## TDD plan

- First RED: add meaningful public-boundary configuration tests before the module exists; separately record module-absence RED rather than representing it as a regression. Add a functional RED against the initial parser for strict expiry/mismatch handling before implementing those guards.
- Test exact accepted field values, zero restrictive limits, maximum safe integers, decimal precision, expiry boundary, stale/invalid clock, principal/version/currency/window mismatch, malformed/missing/extra fields, accessor/prototype input, detached output and safe errors.
- Integrate a parsed synthetic configuration into real migrated local PostgreSQL reservation admission; prove admitted/blocked/expired and unknown-liability retention across expiry without production writes or provider egress.
- Run focused Node22 tests, strict type/lint checks and `npm run check`; use canonical temporary directory to avoid the previously documented macOS CLI fixture symlink issue, without changing THE-58 code.

## Delivery

- Plan and contract before code, RED/GREEN evidence, smallest parser, integration tests, full check, signed-off/Assisted-by commit and PR linking this plan.
- Rollback: do not call the opt-in parser. Existing service, migrations and bootstrap remain unchanged; no persisted history or holds are mutated by this module.
- Request coordinator independent review for concrete PR; no self-approval, merge, production activation or live-call authorization is implied.

## Verification evidence

- Node22.23.2 module-absence run failed as expected before the new module existed; this is separate from functional regression evidence.
- Functional RED: the public parser suite reported39 tests,34 passes and5 failures because wrong expected principal/version/currency/window and expired configuration were accepted by the initial structural parser. Added the minimal exact-context/strict-expiry guards; GREEN39/39.
- Real PostgreSQL17.12 with the existing explicit socket opt-in: the parser suite and new cross-boundary integration test passed40/40 with zero skips. The test maps parsed fields to the exact current schema in fixture-only SQL and proves blocked/version/budget denial, expiry fencing and cross-window uncertain liability retained with missing settlement evidence. Temporary schemas are dropped in finally.
- Full `npm run check` passed on Node22.23.2 with canonical TMPDIR=/private/tmp and both existing local PostgreSQL socket opt-ins:11067 tests,11063 passes,0 failures/cancellations and4 conditional skips,451.15seconds. Strict types, Biome, planning/links/fixture-secret checker and six pinned compatibility schemas passed. The new integration test ran without skipping. PostgreSQL was stopped cleanly afterward and no new test schemas remained.
- The earlier THE-56 Node26/default-temp baseline had five unchanged CLI fixture failures tracked by THE-58. Current canonical environment passes those fixtures without any auth-code change; THE-58 is not fixed or closed by this PR. Exact-head hosted CI and independent review remain separate evidence in the PR.

## Current-main reconciliation (2026-12-08)

- Merged main `983f6d6928587f369966f667ad95b811fb55038c` into the existing PR branch without conflicts or changes to the parser, tests, contract or authorized policy scope. The original eight-file feature diff is preserved.
- Node22.23.2 offline dependency install with scripts disabled passed. Focused parser/durable regressions passed79 cases:77 passes,0 failures,2 database opt-in skips. A separate isolated PostgreSQL17 run passed all40 parser/configuration-to-admission cases with zero skips; the temporary server was stopped cleanly.
- Full `TMPDIR=/private/tmp npm run check` passed:11430 tests,11397 passes,0 failures/cancellations,33 conditional skips,235.17seconds. Types, lint, planning/links/fixture-secret scan and all six pinned compatibility schemas passed. This full run used no database opt-in; the separate40-case PostgreSQL evidence is not attributed to the full run.
- No production-code change was needed, so no new RED/GREEN cycle is claimed. Historical functional RED/GREEN evidence above remains applicable. Hosted exact-head CI and independent review of the reconciled head remain separate gates; no merge, deployment, new provisioning authority or additional policy feature is authorized.
