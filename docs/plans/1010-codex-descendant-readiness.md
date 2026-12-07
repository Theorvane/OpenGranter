# Codex descendant fixture readiness

## Current-main refresh after guarded-merge preflight

- The guarded merge under owner `e6584` answering `e5709` correctly stopped when main moved. This continuation authorizes the necessary refresh and revalidation under existing review authority `e5562`, while keeping this refresh phase strictly separate from the later merge.
- Freeze latest main `fed24ef9e9715ae9c00dc606f2f09660c29315ed` and merge into the existing branch from `7f094ea969d02a4e439ce0356772390d95108758`, without history rewriting. Its management-UI and signed-Gemini-history commits do not overlap Codex auth implementation/tests or this plan. Preserve the complete auth/test files byte for byte, all existing assertions, the 300 ms deadline and prior evidence; stop on material conflicts.
- Fresh context/liveness/rules read finds only this owning fixture worker, no new hold on the refresh and unchanged strict current-main/CI/approval/thread gates. No unrelated source, assertion, skip, policy, deployment or live-call change is in scope.
- Local validation: run Linux Codex auth regressions, the newly inherited signed-Gemini-history integration test, typecheck, lint, planning/link/contract/fixture-secret checks and pinned schema checks. The required full `npm run check` runs on the newly integrated head in hosted push and PR CI; no redundant additional local aggregate is scheduled for the unchanged fixture. Report local focused results separately from full hosted results and disclose every inherited optional skip.
- Preserve prior wrong-topology/readiness failures and corrected successes. Use ready loopback-only disposable database topology whenever a selected test requires it; no failed hosted job is rerun to hide results.
- Once new-head CI and meaningful local checks finish, request the same independent reviewer through the coordinator for delta validation and a NEW exact-commit approval under `e5562`. Approval `6142964953` remains historical for the old head and cannot certify this refresh. Report readiness back for separate guarded merge continuation; do not merge or self-approve in this phase, and keep THE-24 In Review.

## December 2 current-main refresh and new review authority

- Resume PR #1018 from `3680fd89cf190ae43a0acc0f82a4525a65169e1b` and merge frozen current main `bad17880957094126a57cf3108105028b9a52b15` without history rewriting. Its three new commits do not overlap the Codex implementation, fixture test or this plan; preserve the implementation and test byte for byte, including the 300 ms timeout, real descendant termination and storage-lock assertions.
- Independently read item201 owner event `e5562`, answering the explicit new independent approval-review question `e5551` (request `a06673d8-fb5d-4543-90e1-a740c0ee682b`). This newly authorizes independent review after refreshed exact-head CI, not implementation-worker approval, PR merge, dismissal, rules changes, deployment or live calls. Earlier authority limitations below remain historical evidence rather than being rewritten.
- Preserve the attributed historical Hermes approval and prior COMMENT evidence. Hermes shutdown is owner-reported, not independently runtime-certified; do not claim that shutdown removes a review or independently certifies the absence of all automation.
- Fresh liveness inventory shows only this owning chat working on the fixture branch; full THE-24 context is complete and remains In Review. No source overlap or new hold on the authorized refresh was found. Current effective main rules still require up-to-date `check`, one approval and resolved review threads; historical green checks and approvals do not certify this new integration.
- Run focused Linux authentication tests and the required full check on refreshed source, retain exact totals and existing skips, and obtain fresh exact-head CI. Then request the same independent reviewer through the coordinator for delta validation and a new commit-bound review under `e5562`. No product behavior, contracts, assertions or test skip conditions are changed; historical RED/GREEN and its limits remain applicable to the unchanged correction.
- Results are pending at preparation; final PR and Linear records must identify the new SHA/base, checks, review and remaining limitations without marking THE-24 Done before the appropriate integration gate.

## November 30 current-main refresh

- Resume existing PR #1018 and branch from historical head `47df603b879b2a9fc9d21318935de8c3c6deccae`; do not reuse its historical checks or COMMENT as refreshed-head certification.
- Freeze current main `c7b1ea8c1a0b91868c4aaedc6f29bc9cf29f20f3` and merge it without rewriting branch history. Main has no intervening changes to the Codex authentication implementation or test; retain the test and its termination/storage-lock assertions byte for byte.
- Authority checked independently: original owner room message `b3b89d64-db28-4223-a0bc-41becfdecc3c`, recorded November 29 at 13:32:53 UTC in the OpenGranter TF transcript, approves all three pending decisions; item238 records the prerequisite current-code integration, independent review and CI gate. This worker's narrower November 30 dispatch authorizes refresh and validation only, with no implementation-worker approval or merge of the PR.
- Effective main rules require an up-to-date `check`, one approval and resolved review threads; preserve these gates and request a fresh independent `sjungwon03-ai` exact-head review through the coordinator after new CI completes.
- No new product behavior or domain decision is proposed. Historical RED/GREEN below remains evidence for the unchanged fixture correction; refresh validation must run the focused Linux auth suite and required full checks against the newly integrated source, then record actual results and limitations in English. No production changes, live calls, deployment or activation are in scope.
- Fresh full Linear context has no hold or additional dependency for this fixture refresh; THE-24 remains In Review and must not be marked Done. New checks and independent review are pending at preparation.

## Issue and problem

- Issue: [#1010](https://github.com/Theorvane/OpenGranter/issues/1010), Linear THE-24.
- The Linux descendant timeout test failed at `assert.ok(pid > 0)` in CI attempt 1 of run 46121192919. Its recorded duration was 42 ms, before the 300 ms timeout. The shell opens/truncates the PID file before writing; the reader currently accepts an empty read as a completed publication (`Number('') === 0`). This is a candidate fixture race, not evidence of a production termination regression.

## Scope and expected behavior

- Fix only descendant fixture readiness and add deterministic coverage of delayed PID publication under Linux process load.
- Preserve real descendants, the 300 ms command timeout, the 1000 ms SIGTERM grace/SIGKILL escalation, lock assertions, and termination assertions. Do not skip or weaken tests.
- No public behavior, permission, secrets, audit, usage, provider, OAuth, or routing changes. Existing PRD, architecture, acceptance and `contracts/codex-oauth.md` behavior remains authoritative and unchanged.

## Design

- Poll until a positive safe integer PID is actually published; missing and empty files are not readiness. Keep the existing bounded polling window and timeout/abort paths.
- Exercise both immediate publication and a shell-held empty file before publication, preserving actual OS process-group signals. The controlled delay models scheduling between open and write, separately from the command termination deadline.
- Do not extend production deadlines or change authentication code. No new domain terms, irreversible decisions, or ADR are needed.
- Original CI root cause remains unconfirmed without instrumentation; report the reproduced mechanism and its limits explicitly. Linux container evidence is distinct from hosted Ubuntu CI evidence.

## TDD plan

- First add a delayed-publication variant without changing the reader; run on Linux and record the expected PID assertion failure.
- Correct readiness validation; run the same regression and both original termination paths, then run a bounded process-start load experiment and the required full `npm run check`.
- Preserve unrelated-lock denial, owned-lock lifetime/release, private diagnostics, and public CLI signal tests. No production-code change is planned.

## Delivery

- Use branch `fix/1010-codex-descendant-readiness`, record all failures and environment details, and link this plan in the PR.
- Obtain independent validation through coordinator using `sjungwon03-ai`; no formal approval or merge.
- Risks: Linux architecture/scheduler differences and the original CI race cannot be retrospectively proven. If representative reproduction or full validation is unavailable, report the exact blocker rather than claim completion.

## Verification record

- Environment: real Linux container on a macOS host; OrbStack kernel `7.2.12-orbstack-00394-gbecdd6130068`, Debian 12, arm64, Node `22.23.4`, two available CPUs (`cpu.max = 200000 100000`). This is not hosted Ubuntu x64 evidence.
- RED: `node --experimental-strip-types --test --test-name-pattern='termination stops descendant' test/codex-auth.test.ts` with delayed-publication cases and the original reader: 2 pass / 2 fail / 0 skip. The delayed timeout and abort cases failed the unchanged positive-PID assertion in 28.7 ms and 20.5 ms, before the 300 ms timeout.
- An intermediate reader correction without sleeping between empty reads also failed both delayed cases (54.1 ms and 36.7 ms); the final reader retains a 10 ms delay after every unsuccessful read.
- GREEN: `node --experimental-strip-types --test test/codex-auth.test.ts`: 17 pass / 0 fail / 0 skip, including both publication modes and both termination reasons. No production files changed.
- Full-check setup failure: an initial macOS tar copy included AppleDouble `._*.sql` metadata files, which correctly caused migration-manifest rejection. That contaminated run was stopped, its log retained, and those files removed only from the disposable container before a clean full check. An initial production-mode dependency install also omitted development tools; the environment was corrected using `npm ci --include=dev` and Python 3.11.2.
- Representative bounded process-start experiment: run the two delayed-publication cases concurrently with eight Node startups, each executing a busy loop until a 500 ms wall-clock deadline, inside the same two-CPU quota. With the original reader: 0 pass / 2 fail, at the PID assertion after 177.4 ms / 14.0 ms. With the corrected reader: 2 pass / 0 fail / 0 skip. All eight workload processes exited zero in both experiments. The controlled publication gap remained 50 ms; the 300 ms command timeout was unchanged. This is a disclosed fault-injection experiment under Linux load, not repeated CI reruns or proof of the historical cause.
- Clean full `npm run check` with disposable PostgreSQL 17: exit 0; 10,644 pass / 0 fail / 0 cancel / 0 skip, test duration 405,368 ms. Typecheck, lint, planning documents, links, contracts, fixture-secret scan and all six pinned OpenRouter schema checks passed. The full test runner exercised the real Linux process boundaries with two available CPUs. Source verification logs remain at `/tmp/the24-full-check-clean.log`; failed setup and RED logs are retained separately.
- Independent reviewer validated frozen implementation commit `8b9185ef2eebfce586ae1db35c2b83fad9cacb4d` without editing implementation files: exact suite 17/17, plus a separate 150 ms publication-gap/load probe 2/2, on Linux arm64 Node 22.23.4 with half a CPU, a read-only filesystem and no network. The unrelated process sentinel survived, and no live fixture descendants remained. The reviewer's first noexec-tmpfs setup failure is separately retained; allowing executable temporary fixtures corrected that environment without changing assertions. The report is `/tmp/the24-independent-review/report.md` (Orca item202). No actionable implementation defect was found; this was independent AI validation, not human approval.
- Hosted Ubuntu CI and incremental COMMENT-only review of the eventual PR head (including this verification-only documentation update) remain pending. No formal approval, merge, activation or deployment is authorized.

### Process-start experiment harness

Use the checked-out test file for GREEN. For RED, use an ephemeral copy with the original reader (unconditional `break` immediately after `readFile`, sleep only in `catch`); do not change production files or the delayed fixture. Run this JavaScript from the repository root inside a two-CPU Linux container using Node 22:

```javascript
import { spawn } from 'node:child_process';
const loads = Array.from({ length: 8 }, () => spawn(process.execPath, ['--eval',
  'const end=performance.now()+500; while(performance.now()<end) { Math.sqrt(Math.random()); }'],
  { stdio: 'ignore' }));
const tested = spawn(process.execPath, ['--experimental-strip-types', '--test',
  '--test-name-pattern=delayed PID publication', 'test/codex-auth.test.ts'],
  { stdio: 'inherit' });
const closed = child => new Promise(resolve => child.on('close', code => resolve(code)));
const codes = await Promise.all([closed(tested), ...loads.map(closed)]);
console.log({ testExit: codes[0], loadExit: codes.slice(1) });
process.exitCode = codes[0] ?? 1;
```
