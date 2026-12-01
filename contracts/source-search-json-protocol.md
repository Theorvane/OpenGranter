# Source search JSON codecs (1060 / THE-88)

These provider-local modules preserve exact public source evidence and run bounded Tavily/Exa/Firecrawl request/response protocols. They expose no secret, DNS, HTTP, browser, tools, invoker, audit, accounting, registry, importer or bootstrap ports. Source identities, fixed endpoints, private parser handles and hashes grant no credential selection, capability, IAM, approval or HMAC authority. Backend safety-held integration remains absent. All migration destinations stay inactive, source credentials remain untouched/health UNKNOWN, and full THE-55 parity is not complete.

## Exact evidence and independent axes

`captureSourceMediaEvidence` pins SHA2567b0179355f85f92476b23e4bab2025c32fead2162144ed14bf4f6496c80a65ec before parsing57 original rows:16 audio,9 image,15 transcription,8 search,9 decision. THE-84 owns40 binary-media protocol rows; THE-70/THE-85 share8 search rows and THE-72 owns9 decision rows, with one item348 implementation owner and no dropped/duplicated work. Original source IDs/scalars/INTEGER flags/NULL key refs/actual empty endpoint scopes/metadata states and omissions remain unchanged. `matrixRowRef` adds explicit media-row-N/media_models-N sourceId crosswalk, independently checked against the older corrected matrix.

All57 source models are enabled1 with NULL key refs; these are not grants or actual key assignments. Separate searchAccounting preserves8 models versus9 credential rows: Brave has no credential, Tinyfish/Outcrawl no search-model row, and Linkup has model enabled1 versus credential enabled0. Same-platform accounting never establishes a source binding, health or anonymous auth. No default engine or protected priority overrides are reconstructed. Catalog priority0/1/2 is an explicit scheduling proxy for the first three codecs, not observed use or success.

Source metadata null/json/empty/absent/withheld distinctions remain data, not fabricated defaults or price entitlement. Producer credential-scan receipts are distinguished from this worker, which never reads protected values/config/SQL. All13 source receipt module hashes independently match sanitized source after the four-module bundle SHA256e4f2e58bf2d081421c0d470d05ce912e68c00cda81dc0c4047f23d4ad533192b; original/export sizes/hashes, safe regular paths, zero redactions and MIT were verified. No supplied source is executed.

## Proposed profile and request contract

`SourceSearchJsonProfileV1` has literal version source-search-json-v1, exact source model ID23/24/25 and explicit nonauto clientEngineAlias. Required limits are maxInputBytes/maxWireBytes/maxResponseBytes/maxProjectionBytes (1..16777216), maxQueryBytes (1..65536), maxResults (1..20), maxTitleCharacters (1..4096), maxContentCharacters (1..1500), maxAnswerCharacters (1..65536) and maxUrlCharacters (1..8192). There are no defaults. Parser maxima are structural rejection ceilings, not operational approval, liability or current upstream limits; trusted future admission must supply tighter enforceable bounds.

`captureSourceSearchRequest(evidence, profile, input)` requires exact engine alias, nonempty query, explicit integer maxResults and optional topic general/news/includeAnswer boolean. Arbitrary source IDs/URLs/headers/provider overrides/richer modes/default engines reject. Both normalized whole body and full target/profile/source are fingerprinted; wireDigest separately covers exact serialized UTF8 request bytes. Profile changes cannot rewrite a captured body, target or bound.

Source-proven native transforms:

- Tavily: POST https://api.tavily.com/search; Bearer header-name contract; query/max_results and optional topic/include_answer.
- Exa: POST https://api.exa.ai/search; x-api-key header-name contract; query/numResults/type:auto/contents.text.maxCharacters1500, optional category:news.
- Firecrawl: POST https://api.firecrawl.dev/v2/search; Bearer header-name contract; query/limit/sources:[web|news].

Headers contain names only, no key values. These fixed origins and paths are source protocol metadata, NOT administrator-approved destinations or ready routes. Exa/Firecrawl includeAnswer:true rejects rather than silently discarding caller intent. Source Exa upstream content request1500 is separately fingerprinted as upstreamContentCharacters; a smaller local content projection does not reduce actual wire, response or provider liability. Byte caps apply to serialized request/raw response/normalized projection separately; character limits count UTF16 units while preserving valid Unicode scalars.

## Native response normalization

Tavily uses results/title/url/content and optional native answer/provider score. Exa uses text, then summary, then string highlights joined with source separator; Firecrawl accepts source grouped-v2 or flat-v1 data and description/snippet/markdown fallbacks. Missing optional strings normalize empty; missing/nonstring URL hits are discarded as in source. Invalid arrays, errors, extra results, unsafe URI schemes/userinfo/control-bearing URLs or bounds violations fail with constant Invalid source search protocol, without raw diagnostics.

Firecrawl news requests do not silently substitute grouped web results; that permissive source fallback is unsupported in this stricter facet. Native answer remains an optional unchanged source string, separately bounded; it is not treated as HTML or billing evidence. Source entity decoding applies to hit title/content before character bounds, preserves unknown/surrogate entities as literal text, and clips content without splitting surrogate pairs. A truncation marker may add one UTF16 unit; contentTruncated makes projection loss explicit. Title/answer/URL caps reject overflow; normalized total bytes have a separate bound.

Only Tavily's finite native score is preserved as scoreSource:provider. Missing Tavily score and Exa/Firecrawl source ordering generate the original rank proxy, explicitly labeled source-rank-proxy. No rank is reported as observed provider usage or capability. Native engine identity and proposed clientEngineAlias remain separate in output.

All result URLs/snippets are **unfetched untrusted data**, never approved outbound targets. The parser performs no DNS, probe, follow, browser execution or fetch, including for private-address links; safe HTTP(S) URI structure does not make a link trusted. A caller must not repurpose these links as approved fetch destinations. Text is returned as data, never executed/rendered as HTML by these modules.

Require explicit case-insensitive http:// or https:// and nonempty authority before URL parsing. Reject authority-less slash normalization, raw backslashes and any authority userinfo marker, including an empty username. Valid explicit ports, IPv6, Unicode hosts and encoded path/query values remain unfetched data and are preserved without decoding them as destinations. The evidence helper is unchanged by this JSON-codec correction; helper-only downstream dependencies do not import the affected module.

## Usage and held invocation boundaries

Usage is explicitly unknown. Source query-length token estimates, credit heuristics, cooldown/error-body parsing, key rotation, fallback and validation probes are not copied. Provider spend, current rates/free entitlement, settlement/invoice correlation and a live budget are unestablished. No upstream call or ledger use occurred.

A future real invoker must authenticate complete alias/model/transport/final-provider scope, approved origin/protocol/auth/key/capability, full request/wire/profile limits, current generation/revision/health/quota, durable intent/reservation and HMAC. It must check cancellation/expiry through I/O, retain postcontact uncertainty without replay and persist per-attempt mandatory usage/audit/reconciliation before success. Those guarantees are not implemented by pure codecs, parser identities or evidence rows; Backend hold forbids integration/recovery here.

## Provenance and remaining gaps

Adapted from FreeLLMAPI cd65d6485788dfc7828f06c1147cdea207b28322 services/search.ts SHA256c6db90b1ec62a6439cd5542d95f74b110929a4f01df99ca1f0e0dc64f45a59e5 and exact public provider constants, Copyright(c)2026 Tashfeen Ahmed; [MIT notice](../licenses/FreeLLMAPI-MIT.txt) retained. Synthetic tests derive source transforms, not recorded upstream fixtures. Remaining search protocols, all40 binary media,9 decision/provider families, credential/alias/default/live validity and actual integration remain explicit backlog. See [plan](../docs/plans/1060-source-search-codecs.md). Rollback removes unused pure modules/evidence without changing protected secrets/imports/published routes. No merge/deployment/activation/live authority is inferred.
