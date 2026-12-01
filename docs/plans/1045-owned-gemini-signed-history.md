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

## Author verification

- Node 22.23.2, migrated PGlite and injected upstream fetches: prior probe 28/28 PASS; permanent focused suite 32/32 PASS, zero skips/failures/cancellations.
- Type checking, focused Biome checks, planning/link/contract/fixture-secret checks PASS.
- Initial full-check attempt encountered five existing Codex-auth failures because macOS `TMPDIR` used the noncanonical `/var` symlink; the security boundary rejects that path. Stopped that attempt and reran with command-local `TMPDIR=/private/tmp`. Isolated Codex-auth rerun: 13 PASS / 2 existing conditional skips / zero failures. No runtime/test expectations were weakened for this environment issue.
- Full canonical check, hosted checks and independent review are pending; report each separately before merge readiness. No production RED/GREEN is claimed.
