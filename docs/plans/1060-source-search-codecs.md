# Source search JSON protocol codecs

## Issue and problem

Issue #1060, scoped implementation under THE-85/THE-70 and parent THE-55, sole item348 owner. Start from canonical main bfe14a84991b1abf4b66b0549c6d3550eb7523a6; frozen PR1054/1056/1059 remain unchanged. Implement source-proven Tavily/Exa/Firecrawl protocol code and full57-row public media/search evidence preservation, not a new external API or runtime route.

## Scope and expected behavior

Two provider-local modules: source-media-evidence.ts (pure exact-byte data capture, no persistence/importer/registry) and source-search-json-protocol.ts (pure request/response framing). Add pinned sanitized rows/receipt, tests, contracts and MIT notice. Preserve all57 rows:40 binary media,8 search,9 decision; nine search credential rows are a separate axis. Brave lacks credentials, Tinyfish/Outcrawl lack search-model rows, Linkup model enabled1/credential disabled0. Source flags/NULL refs/defaults never grant execution or establish health/retirement.

First three source catalog priorities0/1/2 are an explicit ordering proxy, not observed use. Fixed native source origin/path/auth-header names are protocol metadata, not administrator approval. No caller destination/header overrides, default engine, credential selection, key values, fallback/probe/retry or transport. Results are unfetched untrusted data; never follow links, execute snippets or perform DNS.

## Design

Pin exact57-row artifact SHA2567b0179355f85f92476b23e4bab2025c32fead2162144ed14bf4f6496c80a65ec and source cd65d648. Preserve all original scalars, NULL key refs, INTEGER flags, actual empty endpoint scopes, metadata null/json/omissions/withheld descriptors, search accounting and explicit media-row-N/media_models-N sourceId crosswalk. All13 receipt module hashes independently verified after the four-module archive e4f2e58bf2d081421c0d470d05ce912e68c00cda81dc0c4047f23d4ad533192b; original/export/size hashes and MIT verified, source never executed. Producer secret scan remains producer evidence, not this worker's private access.

Request capture uses a separately versioned source-search-json-v1 profile, exact source model23/24/25, explicit nonauto client engine alias and mandatory input/wire/response/projection/query/result/title/content/answer/URL limits. Numeric maxima are structural ceilings, not operational defaults, permission or liability. Whole normalized body/profile/target/source and exact serialized wire are fingerprinted. Private captures and hashes provide only parser context/source integrity, never HMAC/approval.

Tavily sends query/max_results plus optional topic/include_answer with Bearer header contract; Exa sends query/numResults/type:auto/contents.text.maxCharacters1500 and optional news category with x-api-key; Firecrawl sends query/limit/sources web/news with Bearer contract. Source Exa upstream1500 content budget is fingerprinted separately from stricter local projection clipping; response projection does not reduce actual wire/response/provider liability bounds. Unsupported includeAnswer=true on Exa/Firecrawl rejects instead of silently ignoring caller intent.

Native normalization preserves source text/summary/highlights and grouped-v2/flat-v1 result facets. Decode source entities before character bounds; safe clipping must not split Unicode scalars, and raw byte bounds remain separate. Preserve unknown entities/surrogate-entity text. Distinguish provider score from generated source-rank proxy. Missing optional strings may normalize empty and missing-URL hits may be discarded as in source; malformed arrays/errors/unsafe URI schemes/userinfo/invalid UTF8/oversize fields reject with constant diagnostics. Search result links are data, never approved fetch destinations. Missing token/cost usage stays unknown; source query-length estimates/raw error bodies are not copied.

Actual invocation/cancellation/expiry/no replay/mandatory audit/accounting/IAM/approval/health/reservation and secret/network composition remain Backend safety-held and absent. No shared types, bootstrap, registry, importer, schema or migration017 edits; no bypass/recovery/repackaging. Unknown private defaults/priority overrides/pricing/credential choice remain explicit. No upstream calls, merge/deployment/activation or full-family/THE55 completion.

## TDD plan

RED absent module with exact57-row preservation/search axes and three source request/response examples; then meaningful regressions for ignored includeAnswer/default overrides, serialized wire versus character/byte limits, entity expansion/Unicode clipping, forged/altered contexts, missing/partial/malformed native fields, grouped/flat data, generated versus provider score, answer/URI controls and opaque error privacy. Verify mandatory tight bounds, body/profile immutability and no source account/NULL/default coercion. Run focused Node22/strict TypeScript/Biome, planning/link/secret scan, full npm run check and six pins. No network ports, source execution or protected data access.

## Delivery

Next frozen incremental PR with exact head/base, source/fixture hashes, explicit unsupported remaining search/media/decision families and source-versus-authority distinctions. Independent sjungwon03-ai review through coordinator only; retain CI/fix ownership. Backend integration stays blocked, full THE-55 remains active. Rollback removes unused pure protocol/evidence modules without changing source keys/imports/published routing. No runnable live budget established or calls authorized.

## Recorded implementation evidence

- Auto-synced THE-88 reused and parented to THE-85 with THE-70 shared acceptance; no second implementation owner/worker. Two new provider-local modules only, no held integration/persistence/importer/registry changes.
- Initial absent-module RED0PASS/1FAIL, then three actual source framing fixtures GREEN. Meaningful ignored-answer/default/Unicode clipping regressions3PASS/2FAIL; after answer denial, the default regression remained independently RED; safe clipping/default guards made all GREEN. Alias preservation regression6PASS/1FAIL then GREEN. Final12 focused cases PASS with malformed/partial/UTF8/field/byte boundary tests, immutability, unknown usage and unfetched links.
- Full57-row metadata deep-equality and search axes verified; source flags/NULL refs/empty scopes/default/withheld distinctions preserved. All13 receipt hashes independently matched sanitized modules, with producer-only credential scan explicitly separate. Source is not executed.
- Strict TypeScript/three-file Biome without diagnostics PASS; exact-tree supportedNode22.23.5 full npm run check completed exit0:11,039 total/11,033PASS/0FAIL/6SKIP, planning/link/fixture scan and all six schema pins PASS. Canonical macOS TMPDIR avoids preexisting symlink-sensitive CLI fixtures; no warning suppression or weakened assertions. Published-head CI and independent review remain separate pending gates. Frozen1054/1056/1059 histories remain unchanged; full THE-55 is active and no calls/activation/merge/deployment/held-scope recovery occurred.
