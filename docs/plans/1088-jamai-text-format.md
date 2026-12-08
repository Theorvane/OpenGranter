# JamAI bounded text and mock-only source auth formatting

## Issue and problem

- Issue #1088 / THE-102, parent THE-75 under THE-55; existing sole adapter owner.
- Exact MIT cd65d648 providers/jamai.ts original/export SHA256 d1f2be33f46074c370f39b51e1a7b84d97fd1ffc6823821d4ac2a11b03beb1bf was author hash-verified. Source defines fixed native text framing/model checks and compound project/PAT formatting into Bearer plus X-PROJECT-ID, never a URL.
- Preserve chat models840–843, literal names/NULL keys/empty scopes/profile824–827 order and independent credential-row-36 relationship. Model names containing provider/architecture words do not establish final inference provider. Historical ordering is a priority proxy, not traffic, health, pricing or current validity. Existing embedding_models-47 stays under the earlier37-row codec, without duplicate implementation.

## Scope and expected behavior

- source-jamai-text-v1 captures exact alias/model/full bounded system-user-assistant text history, explicit output cap/stream:false and optional stop-string-to-array. Native wire uses model/messages/stream/max_tokens/stop, no defaults or caller routing/header overrides. Richer tools/images/audio/sampling/stream/structured-output facets deny explicitly rather than disappear.
- Strict supplied exact-model/single-choice/finish/text/usage/raw UTF8/JSON/duplicate/error/resource parsing. Unknown usage and absent/null/empty/partial/reported-zero observations stay distinct; no billed cost, free entitlement, actual execution or authority inferred.
- Isolated PURE source-format function only: no real credential inputs/access, refs/resolver/store/issuer/approval/ports/auth-principal/trust/bootstrap/held bridge implementation or recovery. This work invokes it ONLY on disposable mock project/PAT components generated inside test memory; never source-protected values, literal keys, fixtures/tool arguments/logs/snapshots.
- Formatter validates exact public source compound syntax, ASCII/header/control/CRLF/size/empty/multiple-separator bounds and component isolation; errors stay constant. Request capture/profiles/manifests expose HEADER NAMES ONLY; no materialized auth values or their digests become an authority record. Future real-ref invocation requires separately permitted trusted resolver/Backend integration, not authorized here.
- All68 protected credentials remain untouched/inactive. No network/invoker, actual model-transport-final IAM, health/quota/reservation/audit/accounting/cancellation, shared registry/importer017 or held Backend scope. Full family/runtime/THE-55 parity remains open.

## Design

- One provider-local module/test/contract and exact source-derived four-chat-model/68-credential evidence with an explicit reference to the prior embedding codec. Separate pure formatter has no call site in public request capture and caches no material values. Mock lexical format success is not a valid-key/principal/permission claim.
- Formatter caps are explicit parser limits, not trust or cost budgets. It rejects control/non-ASCII/header ambiguity rather than guessing; ordinary outer ASCII spaces may follow source trim semantics, while CRLF/tab/Unicode variants remain a documented stricter unsupported subset. Protected source bytes are never changed.
- Source operator/context output limits are private/integration-owned; values are not read or replicated. Explicit tight profile bounds are proposal data only, not authentic admission. No source120-second/other default widening or model-name final-provider inference.
- Same-path raw JSON module SHA2e7c24bd/blob3a179fe8 from1077 dochead689 unchangedEd and its transitive evidence helper SHA4dcca989/blob a5656885 stay VERBATIM. Their own separate unmerged approvals do not transfer here. MIT retained; no packages.
- Tests generate mock components with Node crypto, never persist/log them, and use Boolean assertions/static messages rather than value-bearing equality dumps. Intentionally caught assertion-failure rendering must exclude all generated components. Malformed formatter errors must not retain input/cause/materialized values.
- Update contract/acceptance/OpenRouter notes with unchanged public API/discovery/runtime scope. No new domain policy or costly architectural decision is settled, so no glossary/ADR update.

## TDD plan

- First missing-module RED for exact four-model native framing/source namespaces, stop preservation, mock-only format/component isolation and constant no-material failure behavior.
- Additional full history/unsupported intent/model-choice-finish/duplicate UTF8/usage/size/forgery constraints, source-null/empty/absent semantics and zero fetch; formatter ASCII/control/CRLF/separator/empty/size/failure-leak cases use only runtime-generated mocks.
- Smallest implementation, meaningful behavior regression before any production fix, scoped GREEN/strict/Biome/planning, then exact-tree Node22 npm run check with stable source/test/dependency/evidence hashes. Author full evidence remains separate from hosted CI/independent review.

## Delivery

- Branch feat/1088-jamai-text-format from personally verified canonical bfe14a84. Frozen1087/b5aa877f and all previous candidates stay unchanged with CI/review ownership retained.
- Freeze runnable PR/head/base with source/MIT/dependency/RED-GREEN/full evidence for coordinator-exclusive review. No old-head green/approval inheritance or merge/deploy/activation/live authority.
- Rollback removes the unintegrated codec/formatter only. Real credential materialization/invocation/integration remains unsupported and unauthorized in this task.

## Verification evidence

- Expected missing-module RED preceded implementation (`/tmp/the55-1088-red.log`); first4 then expanded10 focused GREEN. Additional already-denied boundary controls are not fabricated bug fixes. Deliberately caught assertion-failure privacy control is a passing control, not a production regression.
- Author Node22 complete npm run check:11037 total/11031PASS/0FAIL/6SKIP; strict typecheck, Biome (existing baseline diagnostics), planning/link/fixture scan and all6 pinned OpenRouter schema checks PASS (`/tmp/the55-1088-fullcheck.log`). Focused default Node26 tests10PASS separately.
- Five implementation/test/dependency/evidence hashes captured during the full run matched afterward; this is a during-run comparison, not a prelaunch capture. README/contract/acceptance/compatibility describe only offline source facets; no public API, production authority or held integration changed.
- [Contract](../../contracts/freellmapi-jamai-text-format.md), [acceptance](../acceptance.md), [OpenRouter compatibility](../openrouter-compatibility.md). PR/hosted CI/independent review remain separate gates. No production activation/live calls, real formatter inputs or full parity claim.
