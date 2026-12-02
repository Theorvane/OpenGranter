# Direct Gemini signed owned history

## Issue and problem

- Issue: #1045; Linear THE-52, parent THE-20.
- Owner decision: Orca item 316 event e4720 and THE-52 comment f112e70e approve documenting existing direct Gemini signed history and permanent offline conformance.
- The existing owned function contract excludes signed Gemini although the temporary authenticated loopback probe in THE-52 comment a37b73e6 preserved signatures on both chat bases (28 cases). Current main: bfe14a84991b1abf4b66b0549c6d3550eb7523a6.

## Scope and expected behavior

- Document existing direct Gemini nonstream and streaming function continuation on `/v1` and `/api/v1`, under the existing respective function capabilities and administrator bounds.
- Preserve exact signature extensions and fresh authentication, IAM, admission, mandatory audit, per-attempt usage, cancellation and no uncertain replay.
- Docs/tests only. Signed OpenRouter, SDK extension retention, capability changes, deployment, activation, live/paid calls, formal approval and merge are excluded.

## Design

- Add a dedicated authenticated Node loopback/PGlite test and focused test-only fixture derived from the existing owned gateway fixture. Inject every upstream fetch; never call a provider.
- Correct only the primary signed-history exclusion and link a dedicated [contract](../../contracts/owned-gemini-signed-history.md). Coordinator allocated this hunk separately from PR1036's Evidence frontier.
- Leave `test/postgres-owned-gateway.test.ts`, `docs/acceptance.md` and `docs/openrouter-compatibility.md` with PR1036/1042/1043 owners. The latter's line 1402 describes signed history as uncertified evidence, not a rejection requirement; report the new bounded evidence to its owner.
- No domain term or new ADR is required: this records the explicit owner scope decision without changing runtime behavior. PRD and architecture behavior remain unchanged.
- If runtime diverges or a capability/security change is needed, stop and report the precise evidence for a separate decision.

## TDD plan

- No production RED/GREEN is claimed for tests documenting existing behavior. Reuse the prior synthetic probe, strengthen exact stream-signature checks and permanent strict types, and run focused coverage before full validation.
- Cover both bases and modes, fresh model/provider/Default Deny, authentication, expiry, quota, malformed history, capability boundaries, mandatory audit/usage failures, stream completion fences and cancellation retaining unknown usage without replay.
- No implementation change is expected. Refactor only test scaffolding with tests green.
- Run focused Node22 tests, typecheck/lint, then `npm run check`.

## Delivery

- Create issue and issue-numbered branch, record this plan before adding tests, add dedicated contract and allocated primary-contract correction, validate and open a PR.
- Record author test results, hosted checks and independent findings separately in THE-52 and the PR. Freeze and report the exact head for independent review; no approval or merge authority.
- Main/overlap and final diff checks are required. Main drift may require narrow integration, never changes to another owner's branch.
- Risks: synthetic local fixtures do not certify installed PostgreSQL, external clients, live providers or operational provisioning. Rollback removes only these docs/tests.

## Initial author verification

- Node 22.23.2, migrated PGlite and injected upstream fetches: prior probe 28/28 PASS; permanent focused suite 32/32 PASS, zero skips/failures/cancellations.
- Type checking, focused Biome checks, planning/link/contract/fixture-secret checks PASS.
- Initial full-check attempt encountered five existing Codex-auth failures because macOS `TMPDIR` used the noncanonical `/var` symlink; the security boundary rejects that path. Stopped that attempt and reran with command-local `TMPDIR=/private/tmp`. Isolated Codex-auth rerun: 13 PASS / 2 existing conditional skips / zero failures. No runtime/test expectations were weakened for this environment issue.
- Full canonical check, hosted checks and independent review are pending; report each separately before merge readiness. No production RED/GREEN is claimed.

## Independent review follow-up

- Review of da6a3e13871570982d164c0873d64b4bc8a14e9b reproduced setup-inclusive cancellation timeouts under load (30 passed / 2 cancelled; isolated cancellation 2/2) and requested stronger accounting assertions. This is independent evidence, separate from the author's initial 32/32 pass.
- Give fixture migration/setup a bounded 60-second outer test and run cancellation itself in a separate 15-second child-test budget. Preserve bounded waiting and all cancellation expectations.
- Assert exact SQL-visible successful 2/3/5 usage, request/attempt identity, absent billed-cost evidence, closed execution authority, contacted liability retention, untouched fallback release and mandatory reservation audit actions. Cancellation additionally requires missing/null usage and possible billing, never zero counters or an invented settled bill.
- Old-head hosted push Checks run46572047991 passed 11059 total / 11058 pass / 1 conditional skip / zero failures; Container run46572048003 passed. These results do not validate this follow-up head.
- Default local full-run retries encountered unrelated existing service readiness/shutdown deadlines during concurrent host suites; those four exact lifecycle cases passed 4/4 in isolation. A reduced-concurrency full run was stopped to apply these review findings; no completed local full PASS is claimed yet.
- Follow-up author focused suite: 34/34 PASS (32 outer cases plus two separately bounded cancellation operations), zero skips/failures/cancellations. Initial accounting assertions used the incorrect fixture label `complete`; corrected to the existing `reported` usage contract before this green run. This is no production RED/GREEN claim. Strict typecheck, focused Biome and planning checks PASS; final canonical full check is running.

## Node 26 SSE read-boundary regression

- Exact-head CHANGES_REQUESTED review at 5299198b31d4b32e4a2d390de7285f8b6d6683c3 reproduced both cancellation children failing on Node 26.8.2 because a first HTTP read may contain only the assistant-role SSE event. A read is not an event boundary.
- Reproduce the existing test failure on both API bases before editing. Accumulate incrementally decoded chunks and parse complete SSE events until the expected signed weather call arrives, then abort. Keep the existing 15-second operation deadline, setup budget and SQL accounting/liability/audit assertions.
- Test-only correction in the existing issue/PR; no runtime, capability, contract or dependency change. Validate exact Node 22.23.2 and 26.8.2 focused and isolated cancellation runs, canonical and hosted checks, and request independent re-review of the new frozen head. Record RED/GREEN and blockers in THE-52.
- Author RED: Node 26.8.2 focused run 30 pass / 4 fail (both cancellation children and parents); isolated cancellation 0 pass / 4 fail, both bases receiving only a role event on the first read. Unchanged Node 22.23.2 focused run passed 34/34.
- Author GREEN: final exact-file focused runs passed 34/34 on each Node 22.23.2 and 26.8.2; separate cancellation-only runs passed 4/4 on each. All had zero skips, failures or cancellations. Strict types, focused Biome, planning/link/contract/fixture-secret checks pass. Canonical full check and refreshed hosted/independent evidence remain separate gates.
