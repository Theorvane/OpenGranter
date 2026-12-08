# Bounded Moondream source input protocols

## Issue and problem

- Issue #1086 / THE-101, parent THE-74 under THE-55; existing sole adapter owner.
- MIT cd65d648 providers/moondream.ts original/export SHA256 ca9c5f2907725ba5a97ff9c6169400f04851a46176cfd018f9e36eabb5955f3a was independently author hash-verified. Actual source accepts text and inline image dataURL blocks, rejects remote image downloads, uses max_completion_tokens and maps explicit reasoning:none to native reasoning:false.
- Preserve models-438/moondream3.1-9B-A2B and models-439/moondream3-preview, NULL keys, empty scopes and profile444/443 ordering. Credential-row-17 is an independently verified same-platform relationship, not key assignment or approval. Declared vision/source enabled flags and historical profile order do not establish permission, traffic, current API validity, health or pricing.

## Scope and expected behavior

- Separate source-moondream-text-v1 and source-moondream-inline-image-data-v1 proposals, exact alias/model/full bounded role history, explicit output limit/stream:false/reasoningEffort:none. Native wire preserves source model/messages/stream/max_completion_tokens/reasoning:false without invented defaults or routing overrides.
- Text-only rejects image intent. Image-data profile requires exactly one inline image in user history, preserves all text/history order, and returns explicit imageValidationEvidence not-validated/bytes-provided. PNG is a declared MIME restriction, not container/raster/dimensions/rendering/pixel-cost/quality/provider-acceptance evidence. Tests must demonstrate that distinction honestly, including opaque bytes that are not a validated PNG.
- Canonical dataURL/MIME/base64, encoded/decoded/full input-history-wire byte/count/Unicode bounds; malformed controls, noncanonical encoding and remote http/file/authority-less URLs deny without fetch. No local image rendering, decompression, resizing, binary-helper fork or fake ElectronHub binding.
- Reject tools, stops, richer reasoning/stream/sampling/structured-output intent rather than silently drop it. Strict supplied native model/choice/finish/text/usage/error/raw UTF8/JSON/duplicate/resource parsing; absent versus reported-zero usage remains distinct, never fabricated billed usage or prices.
- No actual endpoint approval, secret resolution, invoker, final-provider IAM, health/quota/reservations/audit/accounting/cancellation, source settings reads or held Backend registry/importer017 recovery. All68 source credentials remain preserved/inactive. Full image/family/runtime/THE-55 parity and richer source facets stay open.

## Design

- One new provider-local module/test/contract plus exact two-model/68-credential source-derived evidence and one synthetic known-good PNG fixture. Header NAMES and fixed source api.moondream.ai/v1/chat/completions are protocol metadata, not registered routing authority or auth values.
- Reuse SAME PATH raw JSON module SHA2e7c24bd/blob3a179fe8 VERBATIM from unmerged1077 dochead689 unchangedEd and its transitive evidence helper SHA4dcca989/blob a5656885 VERBATIM from1061. Their separate approvals remain theirs, with no approval inheritance on the new codec. MIT retained; no packages.
- Separately tagged image capability proposal and exact full body/MIME/bytes/bounds are included in data fingerprints; these are not an authenticated approval fingerprint, request HMAC or actual admission capability. Private captures prevent accidental substitution, not permission minting. Final inference-provider identity remains unverified.
- Original source resolveMaxTokens can lower limits through unified settings/context. Protected setting values are not read or replicated here; future admission must supply authentic tight bounds and preserve those settings independently. Parser ceilings, encoded bytes and token wire intent do not establish enforceable provider cost/pixel compliance or a live budget.
- Supplied response reasoning fields are outside the explicit reasoning-off first profile and must deny, not silently disappear. Unknown native encoding/quality/completion/accounting remains an observation gap, not a source-health failure or retirement inference.
- Contract/acceptance/OpenRouter notes retain unchanged public API/discovery/runtime scope. No new domain policy or costly architectural decision is settled; no glossary/ADR update needed.

## TDD plan

- First missing-module RED: both exact model bodies, text versus opaque-image tags, source string-block normalization, explicit image evidence and strict native text/usage observations.
- Test role/history/count/byte/MIME/base64/control/UTF8/source-namespace/model/choice/finish/duplicate/partial/usage bounds, unsupported richer intent, forged/mutated contexts and zero fetch. Known-good synthetic PNG does not certify provider acceptance; opaque non-PNG bytes must not gain a validity claim.
- Smallest TypeScript implementation, meaningful failing regression before any production fix, then scoped GREEN/strict/Biome/planning and exact-tree Node22 npm run check with stable source/test/dependency/evidence/asset pins.

## Delivery

- Branch feat/1086-moondream-inputs from personally verified canonical bfe14a84; frozen1085/5dcc6187 and all other candidates remain unchanged with CI/review ownership retained.
- Freeze new runnable PR/head/base and source/MIT/dependency/RED-GREEN/full evidence for coordinator-exclusive review; no prior-head green/approval transfer.
- Rollback removes this unintegrated codec only. No upstream calls, merge, deployment, activation or held-scope recovery. Verification pending.

## Recorded source-derived checks

- Expected missing-module RED preceded implementation; first3 source body/profile/opaque-evidence/native observations then GREEN. Expanded16 focused cases and strict TypeScript/Biome PASS. Terminal URI control probes already denied without production change; no nonexistent defect or security fix is claimed.
- Test asset paeth.png is a same-path verbatim copy from unmerged1081/c3f67adb, SHA f569ac8af55a2e0cc382800dc913a6b9868b974b3b0d0e23e5f6b8207d975f46, originally local synthetic FFmpeg data. No native fixture/quality or validation claim is inherited. Exact-tree full validation pending.

## Exact-tree verification

- Node22 npm run check completed11037PASS/0FAIL/6SKIP (11043total), existing53warnings/215infos, planning and all six pinned compatibility schemas PASS. Six source/test/dependency/evidence/asset hashes remained unchanged across the run. Final16 focused cases/strict TypeScript/Biome PASS remain author evidence; current-head hosted CI and independent review are pending.
- Image input evidence remains not-validated, including the deliberately canonical non-PNG byte fixture. Source protocol/metadata preservation does not establish native availability, actual image execution/quality/cost or runtime authority. No upstream calls or held-scope changes occurred.

## Local main reconciliation (2026-12-08)

- Prepare the existing published head b5aa877fd2e45fc1b299fb688bf950aeec2c295d against verified main 3738f69fe09540de2be598edf35fde6046b9cb3f by a local merge retaining both ancestries. Resolve only additive acceptance and compatibility documentation conflicts, keeping both sections.
- Preserve the existing codec, canonical helpers, synthetic evidence and PNG asset byte-for-byte; all runtime, authority, activation and held integration boundaries remain unchanged. No production behavior change or new domain decision is intended.
- Run focused offline Moondream/helper tests and applicable static/document checks only. Full-suite execution, publication, live/provider access and remote writes remain unassigned. Prior-head CI and approval do not transfer to this candidate.
- Local reconciliation validation: Node v22.23.2; offline install with scripts disabled; Moondream 16/16 and canonical raw-JSON helper 16/16 tests passed with zero failures/skips. Strict typecheck, scoped Biome, planning/link/contract/fixture-secret scan and six pinned compatibility schemas passed. The codec, test, two helpers, evidence and PNG hashes remain identical to the published head; no new production change or RED cycle was needed. Full npm run check was intentionally not run under this offline preparation assignment.
- Main advanced after the first local merge: also retain 8dd19aebb5fa0e59956dab38f4229b57c89fcf00 (#1085) by a second non-force local merge. Existing source/helper/fixture pins and all held boundaries remain unchanged.
