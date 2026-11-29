# Automatic routing health collector

## Issue and problem

- Issue: [#1019](https://github.com/Theorvane/OpenGranter/issues/1019), THE-29 under THE-20 / item200.
- The owner selected automatic collection first in THE-20 comment009f388e. The owned core currently accepts health booleans without producing trusted observations.
- This independent main-based slice imports no unmerged prerequisite code.

## Scope and expected behavior

- Opt-in in-memory collector for trusted passive attempt telemetry and injected non-inference status metadata, with an abortable automatic polling loop.
- Explicit validated policy: source mode, sample window/capacity/minimum, maximum failure ratio, freshness, polling interval, timeout and capped exponential failure backoff. No production threshold defaults.
- Timestamped, destination-bound evidence; missing, stale, insufficient, invalid, failed or cancelled required sources cannot establish healthy eligibility.
- No public endpoint, default wiring, database migration, provider probe, credential access, prompt transfer, IAM/capability/quota/budget authority or replay permission.

## Design

- Capture a fixed trusted destination registry and policy version; expose passive ingestion, collection, evidence read and run(signal). All source data are validated and copied before retention.
- Retain bounded samples per registered destination, reject duplicate/out-of-order/future events, and derive freshness from source observation time rather than poll completion.
- Optional injected status reader receives only the registered destination and cancellation signal. No built-in fetcher, URL or secret port. Deployment must supply an approved non-inference reader; none is activated here.
- Timeouts/cancellation invalidate required status evidence and fence late results. An uncooperative outstanding reader occupies its destination slot until settlement, preventing overlapping retries and unbounded outstanding calls. Automatic polling waits between cycles and respects per-target capped backoff.
- Restart loses evidence and starts unknown. Durability, distributed aggregation, provider-specific readers, telemetry wiring and operational health-policy values remain future work.
- Contract: [automatic-routing-health](../../contracts/automatic-routing-health.md). Update PRD, architecture and acceptance for this bounded slice.
- Core1007, configuration1013, audit1015 and migration-safe reservations1017 are now merged prerequisites. Their preserved015/016 history contract is independent of this collector. Trusted runtime capability/liability provisioning, adapter bounds and durable gateway/stream composition remain separate work; discovery performs no request-budget admission under the recorded THE-20 decision. Health grants none of those authorities.

## TDD plan

- First RED: public collector import is absent; tests specify missing evidence, trusted passive success/failure, source timestamps and expiry.
- Additional RED/GREEN cases: invalid policy/registry/observations, retained-input mutation, exact threshold/sample limits, status error/malformed/future/stale responses, timeout, cancellation, late completion, backoff/cap, no overlap, bounded automatic run and registry scope.
- Run Node22 focused tests, strict typecheck/lint, then npm run check with canonical TMPDIR. Record actual results rather than counting environmental setup failure as functional evidence.

## Delivery

- Plan and contract first, failing tests, smallest collector, refactor with green tests, complete checks and PR with independent review evidence.
- Rollback: stop opting into the collector and abort its loop; default routes remain unchanged. Restart/closure discards evidence and never restores eligibility optimistically.
- This completes only THE-29's bounded library contract, not THE-20 or operational gateway acceptance.

## Historical standalone verification

- Initial RED: Node22 public test import failed with ERR_MODULE_NOT_FOUND for automatic-health.ts; no dependency-install failure is counted as functional evidence.
- Incremental RED: older operational status overwrote a newer unavailable observation (healthy true instead of false). Monotonic status evidence and same-time conflict rejection made it GREEN.
- Focused GREEN: 14 cases pass, including two additional capture/accessor checks added after aggregate startup; strict typecheck and changed-file Biome pass. Aggregate source/test snapshot initially contained 12 collector cases; final extra tests pass separately.
- Full npm run check PASSED on Node22.23.2 with TMPDIR=/private/tmp: 10,654 tests, 10,651 passes, zero failures/cancellations, three existing conditional skips. Strict types, full lint, planning/link/contract/fixture-secret checks and all six offline compatibility gates passed. The two subsequently added capture/accessor tests pass in the final 14-case focused run, with final typecheck/Biome/doc checks also passing; production source is unchanged from the aggregate snapshot.
- Dependency reads confirm PR1007/1013 remain OPEN/APPROVED and PR1015/1017 OPEN/REVIEW_REQUIRED at their prior frozen heads, all returned check contexts successful. None were modified or imported.
- Independent review and exact-head remote CI are pending; no operational or gateway acceptance is claimed.

## THE-20 prerequisite integration — item238

- Owner decision THE-20/a0dbedf0 authorizes this named prerequisite only after fresh independent formal approval, current-main CI and all branch/thread gates. Original standalone head is34c0787b388aef75587c8dd34fa7edfbec9ab32f; its historical checks/review are not approval of an integrated head.
- Integrate actual main1751e50d59250bc9e38c47cf2b97a8afefd17713 after guarded1007/1013/1015/1017 merges by a normal branch merge. Preserve both published015 bodies and published016 bytes, all migration history/data and the combined audit behavior. Resolve documentation conflicts by retaining both bounded contracts; do not alter collector production policy, defaults, source semantics or tests to accommodate integration.
- Run the14 collector cases and fresh Node22 `npm run check` on the actual integrated source, including installed PostgreSQL generic/reservation/migration paths. Record real failures and fixes before a new frozen head and remote CI; no unrelated1018 fixture change is included absent a proven dependency.
- Route final exact head/base/delta/checks/complete threads for NEW independent sjungwon03-ai formal review. Merge only after new approval and immediate rules/current-main/all-CI/thread gates. No default gateway wiring, deployment, activation, live status probe or inference is performed. THE-33/GitHub1021 remains the subsequent bounded composition, not complete THE-20 acceptance.
- Integrated implementationb5ba52393757012758482ccfed354f8295906659 has normal parents8ee51021 and actual main1751e50d. Three top-of-document conflicts retained both the health section and merged core/configuration/reservation sections; no production/test conflict was present. Collector source and all14 tests are byte-identical to original34c0787. Both015 and published016 SHA256 remain unchanged.
- Focused14/14 passes. Fresh complete Node22.23.2/canonical-TMPDIR `npm run check` passes10,757 total/10,755pass/0fail/cancel/2 existing host descendant-termination skips, with generic installed PostgreSQL URL and both reservation/migration socket opt-ins enabled. Types/lint/planning/links/contracts/fixture-secret scan and six offline schema gates pass. Installed PostgreSQL17.12 uses only owned disposable schemas and is stopped again after verification. This follow-up changes verification documentation only; document/whitespace checks are rerun, and final exact-head hosted CI/NEW independent formal review remain pending.
