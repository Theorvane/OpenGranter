# Source-bound Cohere text protocol

## Issue and problem

Issue #1064, child implementation of THE-73 under THE-55. Sole item348 adapter owner; frozen PR1063 and earlier reviewed lineage remain unchanged. Cohere's effective source uses its compatibility/v1 OpenAI-shaped text protocol, with overrides that must not disappear under generic-family classification. Runtime integration remains safety-held and is outside this slice.

## Scope and expected behavior

One new provider-local pure source-cohere-text-protocol.ts and source-derived synthetic request/response tests. Preserve all26 Cohere model records (17chat,7embedding,2transcription), credential-row15, exact NULL key refs/empty versus absent scopes/disabled embedding flag and profile/fallback priorities in a derived secret-free evidence fixture. Existing embedding PR1059 is separate; no duplicate embedding implementation. All destinations remain inactive, credential validity and per-family observed usage unknown. Model20 priority23 is an explicit profile/fallback prioritization proxy, not observed traffic/current availability or retirement evidence.

Support a separately versioned exact historical model/client alias proposal, mandatory request/wire/response/projection/text/output limits and explicit output token request. Strict plain-text messages and bounded temperature/top_p/stop preserve supported caller intent. Unsupported tools/streams/vision/other fields deny. Do not silently strip schema restrictions, flatten nontext content, clamp token requests or infer source private settings/defaults. Source-supported richer facets remain separate later work.

## Design

Pin corrected full source matrix SHA2569d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a and verify actual Cohere/content/sampling module hashes against the existing MIT bundle manifest before use. Source cd65d648 establishes fixed POST https://api.cohere.ai/compatibility/v1/chat/completions and Bearer/Content-Type header names. Native response is OpenAI-shaped with exact returned model, one assistant text choice and bounded observed usage. Missing counts remain missing; no total-to-input or zero/billed-money inference. Reject malformed/contradictory identity, fields, token totals or response bounds with constant errors. Return immutable projections; source metadata and private parser captures are not credential selection, HMAC, IAM, capability or approval.

No public API/transport/resolver/secret/accounting/registry/bootstrap/importer/migration/shared types or held Backend bridge edits. Future invocation requires real admission/fences/full request/endpoint/final-provider scope and durable attempt accounting/audit/cancellation/no replay. Protocol errors after contact must remain uncertain and never replay; this codec has no contact or replay machinery. Keep unknown current API drift and unsupported facets explicit; no retired model substitution.

## TDD plan

First RED: missing codec while exact source17chat identities and normalized request/response/partial-versus-zero usage fixtures exercise public functions. Then strict request/profile/source evidence, no arbitrary URL/header, malformed text/UTF8/identity/finish/tool fields, usage bounds/contradictions, byte/UTF16 limits, immutability/forgery and all26-row scalar crosswalk cases. Implement smallest source-proven behavior, preserve meaningful RED/GREEN, run strict TypeScript/Biome/planning/six unchanged pins and exact supportedNode22 fullcheck before PR. No provider metadata/inference calls.

## Delivery

New issue-numbered branch from fresh verified canonical main bfe14a84, separate functional PR and exclusive coordinator sjungwon03-ai review, own current-head CI/fixes. MIT notice and exact derived-source provenance included. Rollback removes unused codec/evidence only; no protected state changed. No whole THE-73/THE-55 parity, live validity, approval, activation, merge/deployment/cutover or executable live budget claimed. Existing holds and all68 preserved credential rows remain untouched.

## Recorded evidence

THE-90 is parented to THE-73/projectOpenGranter. Source fixture SHA256dca31b13598a20a4701a23374ceb8a6f8e2cd3a22cb6af363bb8d22fc7201991; three actual original/export module hashes match MIT manifest with no module redactions. Initial public-boundary RED failed because the codec was absent (/tmp/the55-1064-red.log); first implementation3PASS, expanded11PASS covers17 historical chat identities/all26scalar rows, request/richer-mode denial, unknown/partial/zero usage, malformed identity/usage, independent caps, UTF8/UTF16, body/profile fingerprints, accessor/forgery rejection and immutability. Focused Biome has no diagnostics; Exact-tree supportedNode22 npm run check PASS11032PASS0FAIL6SKIP (11038total), strict TypeScript/lint/planning/fixture scan/all six unchanged pins. Focused new files have no diagnostics; baseline53warnings/215infos unchanged. Canonical TMPDIR realpath preserves existing macOS controls, no warning suppression. Full source private output caps/defaults are not reconstructed and live validity/retirement remain unknown; parser limits/observations are not liability or approval.

## Local reconciliation (2026-12-07)

Prepared PR #1065 locally from exact head bfb0694cdfe2d2c6b083acd12f9563b8fcb23138 against main 0890936a10506be15262e225eb6d103cabc88add. A non-force merge retains both ancestries; documentation append conflicts retain both Cohere and all newer main sections. The codec, tests, synthetic crosswalk and contract remain byte-identical to the reviewed head. The MIT notice is already byte-identical on main. Search protocols remain separate. All provider/runtime authority holds, inactive destinations, unknown credential health and no-live-access restrictions remain in force.

An independent-object private clone avoided AppleDouble pack index errors without changing the shared store. Command-scoped GitHub authentication verified actor sjungwon03; no remote writes or global auth changes occurred. Node v22.23.2 focused offline validation: 11/11 Cohere tests pass, focused Biome passes, planning/link/contract/fixture scan passes, and six pinned compatibility integrity checks pass. Initial test loading failed for absent zod in the fresh clone; offline dependency installation resolved it. This is environment setup evidence, not a new behavioral RED. The full suite remains deferred pending the PM slot; existing approval applies to the original head and requires current-candidate review before publication or merge.

## Follow-up local reconciliation (2026-12-07)

Merge published head 84fb7fc193baf318ed244655cddc6c8736779688 with main 4dad194dc289d07197604b6e680430bc12cc308d without rewriting ancestry. Retain both Cohere and newly merged Keenable documentation sections; the Cohere codec, tests, fixture and contract remain byte-identical. Focused offline Node22 validation passes all11 Cohere tests, focused Biome, planning/link/contract/fixture scan, six compatibility pins and diff whitespace checks. The full suite awaits an assigned slot; no remote writes, provider access or authority/held integration changes are authorized by this preparation.
