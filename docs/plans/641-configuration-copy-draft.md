# Configuration revision copy to draft

## Issue and problem

- Issue: [#641](https://github.com/Theorvane/OpenGranter/issues/641), THE-21.
- The selected immutable revision cannot initialize the existing registration editor. The owner approved the assessment's bounded copy semantics on December 1.

## Scope and expected behavior

- Copy an exactly read revision into a separate ephemeral draft. Preserve provider membership, route and candidate IDs, aliases, subsets, priorities and destinations.
- Reset every route to disabled private research, with explicit local re-consent available. Show source revision only in the editor; ordinary create stores no lineage.
- Fresh discovery must match every provider ID/kind/origin and exact candidate mapping. Use current approved references internally; block the entire copy for any missing approval or changed identity.
- ReadConfiguration and WriteConfiguration remain server enforced; publication remains separately authorized and reviewed. No new API, registry provisioning, runtime activation, provider calls or deployment.

## Design

- Pass the projected selected configuration to the existing editor, invalidate panel selection/publication authority, reconcile fresh discovery and use ordinary immutable create.
- Reconstructing routes through Add approved route was rejected because it changes membership and IDs. Historical credential references are deliberately unavailable in the display projection.
- Preserve all source providers, including unused registrations. Added routes may use fresh approved providers. Removed routes do not implicitly remove source provider registrations.
- Existing epochs, aborts, detached-control guards, denial locking and uncertain-create recovery apply to copied drafts.
- Update PRD, architecture, acceptance and the viewer contract. No unresolved product decisions or new costly domain trade-off requires an ADR.

## TDD plan

- First RED: selected revision exposes copy and saves exact IDs/subset/priorities with reset consent and rotated current reference; baseline lacks the action.
- Cover missing/changed provider and mapping, re-consent, denied discovery/create, unavailable audit/validation, late disposal and uncertain create without retry; source metadata and references stay out of display/storage.
- Implement the smallest editor seed/reconciliation and shared panel entry, then refactor with focused tests green.
- Run focused Node tests, formatting, npm run check and offline browser verification with synthetic fixtures only.

## Delivery

- Record RED/GREEN and browser evidence; open a PR with Refs #641 and this plan, then watch CI and reviews.
- Registry changes after discovery remain authoritatively rejected at create. Unconfirmed creates may have committed and must never be retried automatically.
- Independent exact-head review is coordinated separately. Formal approval and merge require owner authorization.

## Verification evidence

- RED: Node26 focused registration run had 16 expected failures, all because the copy action was absent; the existing cases remained green. The complete pre-implementation output is retained locally in `/tmp/opengranter-copy-red.log` for this run.
- GREEN: Node22 focused panel/registration suite passes 92/92, including exact source membership, unused providers, new-mapping omission, rotated references, every OpenRouter mapping dimension, consent reset/re-consent, stale actions after list/read/refresh/disposal, late discovery, denied read/write and uncertain-create recovery.
- [Offline rendering evidence](../verification/641-configuration-copy/README.md): eight inspected screenshots at actual 360/390/1280/1440 widths, source label, candidates, re-consent, saved state, blocked copy, denial and unconfirmed save; browser keyboard limitation is disclosed.
- Initial full check completed 11034 passes, five Codex-auth fixture failures and five skips. The five failures reproduce the macOS default temporary-directory symlink restriction; command-scoped canonical TMPDIR makes the focused auth suite pass 13 with two platform skips.
- Initial full Node22 `npm run check` with command-scoped canonical TMPDIR: **11043 pass, zero failures, five skips** (11048 tests), plus strict typecheck, lint, planning/link/fixture-secret checks and pinned OpenRouter schema integrity. The initial focused tests passed 92/92; no global configuration or credential-store changes were needed.

## Independent review remediation

- Exact-head review of b7e97e81 found a P2 collision: copied route ID `second` with alias `first` conflicts when the editor adds alias `second`. Existing ID-based consent/removal then affect both routes and save fails strict decoding before HTTP.
- Preserve every copied ID. New routes keep the alias as their ID when available; otherwise allocate the first unused bounded `route-N` ID. Never truncate an alias or rename a copied route.
- First regress isolated consent, isolated removal and successful immutable save with this collision and a pre-existing `route-1` ID before implementing the allocator. Re-run focused and full checks, document RED/GREEN, update THE-21 and return the new exact head for independent re-review.
- RED: Node22 collision regression run failed all three cases for the expected duplicate-ID effects (two consent records, synchronous save exception and absent unique removal target). GREEN: the allocator passes all three and the combined focused suite passes 95/95 with zero skips/failures.
- After remediation, full Node22 `npm run check` with command-scoped canonical TMPDIR passes **11046 tests, zero failures, five skips** (11051 total), plus strict typecheck, lint, planning checks and pinned schema integrity. The [rendering report](../verification/641-configuration-copy/README.md#independent-review-collision-remediation) adds two inspected mobile captures and verifies isolated consent/removal and successful three-route saving in the collision fixture.

## Local backlog refresh assessment (December 3, 2026)

- Read-only personal-account GitHub comparison verifies open PR #1039 at `6c13e59609fc1f8a97a5e45d346e21c9cc9ca19f` and current main at `0e81bf749069121451b92a1a35138b8d0c66fa23`. Historical reviews and checks are not authorization or verification of the refreshed tree.
- The merged management redesign (`b49cb57b`) explicitly excluded this editor, panel, viewer contract and browser fixture. Main's editor/panel and registration tests are unchanged from the original PR base, so copy initialization, reconciliation, consent reset and collision-safe IDs remain unique to this PR. Its shared shell/CSS and read-only preview are complementary; no production mounting, browser authentication or write-enabled preview is added here.
- Exact changed-file intersection with main is `docs/PRD.md`, `docs/architecture.md` and `docs/acceptance.md`. A trial merge reports only an acceptance EOF conflict between the copy scenarios and the landed offline OpenCode scenarios. Preserve both independent sections; retain automatic PRD/architecture combinations without changing either scope.
- Prepare a local merge of verified main, retaining both original PR commits and all landed main changes. Run focused offline copy, management-shell/redesign, browser/CSP and preview tests, strict typecheck and planning checks. No production behavior change beyond the existing PR is intended, so no new production regression is required for this mechanical refresh.
- Do not push, close, approve, merge remotely, deploy, touch other PRs/held work or treat the historical unexplained approval as a gate. New-head full CI, browser sampling with current CSS and fresh independent review remain prerequisites before any later owner-authorized remote action.
- Prepared the merge tree locally without committing: branch HEAD remains `6c13e596`, `MERGE_HEAD` is verified main `0e81bf74`, and there are no unresolved conflict paths. The acceptance resolution retains both complete copy-to-draft and offline OpenCode sections. Original panel/editor/test/fixture production changes remain byte-for-byte unchanged from the existing PR head.
- Focused Node22 offline validation: **174/174 pass, zero skips/failures**, across copy registration/panel, operations app/session, management redesign, browser HTTP/CSP and preview CLI tests. Strict typecheck and planning/link/fixture-secret checks also pass. This does not establish refreshed full-suite, hosted CI, browser-rendering or installed/live acceptance; historical verification is not transferred to this prepared tree.
