# ElectronHub bounded WAV speech and reusable PCM16 validation

## Issue and problem

- Issue #1094 / THE-105, parent THE-84/THE-55. Narrow GitHub/Linear duplicate searches empty, full current context read; sole existing adapter owner. Separate feat/1094-electronhub-wav-speech from fresh personal API-verified mainbfe14a84. Frozen1093/71e084f7 and all previous candidates remain unchanged with CI/review ownership retained.
- Exact sanitized MIT cd65d648 media.ts original/exportd1c39823 and providers/electronhub.ts40fc16832068bc50dcdfdc46cda6e3fb86759bd3d5b6e9f628ba285b2c9f92c2 matched source manifests by author. Native speech body has model/input/voice/response_format and binary response; no requested rate/channels exist.

## Scope and expected behavior

- source-electronhub-wav-speech-v1 covers source audio IDs16/17/18: gemini-3.8-flash-tts, gemini-3.8-flash-lite-tts, humain-tts. Preserve source NULL key refs/empty scopes/INTEGER flags/ranks and independent credential-row-40 relationship, not assignment/health/approval. All68 credential rows/63platforms/sixcustoms stay inactive.
- Explicit client/source model binding PROPOSAL, nonempty text, exact explicit voice and format:wav. Reject alloy alias/default mapping, absent voice, MP3/other formats, speed/richer/route/header intents rather than silently changing them. Native fixed POST https://api.electronhub.ai/v1/audio/speech with HEADER NAMES ONLY Authorization/Content-Type; no invented sample rate/channel request fields or provider guarantees. Tight whole request/wire/UTF8 byte versus UTF16 character/code-unit limits are proposal/parser bounds, not liability authority.
- Supplied binary finalized PCM16 WAV only, with exact profile rate/channels/output byte/frame/chunk/ancillary bounds. Profile rate/channel is an OUTPUT acceptance guard, not a guarantee that the API returns it. Preserve complete original WAV bytes in canonical base64 without wrapping/transcoding. MP3 and source WAV-for-MP3 format rescue are unsupported. Actual rendering, quality, provider completion/byte provenance/current model validity and audio cost are not established.
- All16 audio rows remain preserved: prior3Speechify/6Google/1Kokoro plus this3 first facets leave Cloudflare4/5/6 uncovered. Codec row counts do not complete formats/runtime/provider/THE55 parity; image/transcription gaps remain explicit.
- No credentials/private settings/endpoint reconstruction/network/DNS/invoker/retry/actual cancellation/audit/accounting or held Backend bridge/importer017 recovery. Exact model/transport/final-provider IAM, approval/capability/health/quota/reservation/mandatory accounting remain real integration prerequisites.

## Design

- Accepted THREE provider files only: VERBATIM source-media-evidence.ts4d from unmerged1061 head9c; NEW bounded-pcm16-wave.ts reusable PURE byte validator and NEW source-electronhub-wav-speech.ts. No unused rawJSON module, fake existing provider binding, frozen helper edits, packages or shared runtime types. MIT retained. Helper provenance/reuse is not inherited approval.
- Utility public bounded-pcm16-wave-v1 contract requires explicit maxBytes/chunks/frames/ancillary and expected PCM16 rate/channels. Validate complete RIFF size, fmt-first/data-last order, duplicates, fmt16/18-with-cbSize0, block/byte alignment, safe integer/overflow/rate/channel guards. Only explicitly allowed JUNK/LIST ancillary chunks may occur between fmt/data, once each, with zero odd-size padding and full entry bytes bounded; unsupported chunks/layouts reject rather than claim all-WAV support. Ancillary payload is uninterpreted, not quality/metadata proof.
- Utility snapshots bounded bytes, returns immutable mathematical descriptor only, never provider/ref/approval handles. Adapter snapshots structured input/profile, binds private parser context, validates binary bytes before canonical base64/projection. Digests and private context identity are DATA, never HMAC/authenticated admission. Binary response has no returned model or native usage; identity is request-bound and usage always unknown.
- Public validateBoundedPcm16WaveLimits snapshots immutable numeric/format proposals before any bytes, so the adapter need not duplicate its schema or validate via fake WAV input. Separate missing-export RED preceded this export; it authenticates no approval/principal/liability. inspectBoundedPcm16Wave uses the same validator.
- Update reusable/helper and provider contract, acceptance/OpenRouter limitations. No public API/domain policy changes, no glossary/ADR requirement. Future reuse/extraction is explicit, not retroactively applied to frozen other codecs. Rollback removes these unintegrated files only.

## TDD plan

- Write utility public-boundary success/malformed RIFF/order/duplicates/padding/fmt/rate/channel/overflow/limit tests before helper exists, record expected RED, smallest helper then GREEN. After that, write three-row exact native wire/binary/model/profile/unsupported-intent tests before adapter exists and record separate RED/GREEN.
- Additional all16/all68 crosswalk, raw output/header mismatch, copy/forgery, UTF8/byte/encoded/projection, no transcode/double-wrap and zero-contact tests. Generated byte fixtures are explicitly synthetic and not provider/audio quality evidence. Any actual production correction needs its own failing regression; fixture/setup mistakes remain separately labeled.
- Strict/Biome/planning and complete Node22 npm run check with PRELAUNCH hashes. Hosted CI and coordinator-exclusive independent review remain separate gates; no inherited approval or broad rerun absent change/failure.

## Delivery

- Freeze next runnable PR/head/base for coordinator-exclusive review; retain all prior CI/fix ownership and protected stash. No live calls/activation/merge/deploy/fullTHE55completion. Remaining Cloudflare rows/formats/native validity/key selection/runtime authority/invocation/accounting/cancellation remain open.

## Interim verification and failed-run attribution

- Utility missing-module RED -> first5GREEN; immutable-limit export missing-export RED ->8GREEN. Separate adapter missing-module RED ->3GREEN, expanded utility+adapter19GREEN, strict typecheck PASS. Synthetic malformed bytes are not actual provider fixtures or quality proof.
- First complete check STOPPED at lint with6 intentional-C0-regex diagnostics and NEVER reached the full test suite. Retained `/tmp/the55-1094-first-full-lint-fail.log` and original prelaunch hashes; do not claim that run passed or completed tests. Earlier scoped Biome command also returned those diagnostics; formatting alone did not clear them.
- Added exhaustive128ASCII behavior controls BEFORE refactor:20focusedPASS. Replaced the intentional control regex with equivalent explicit code-point checks, without rule suppression/semantic widening;20focusedPASS afterward plus scoped Biome/strict PASS. This is a lint-driven equivalent refactor, not a newly reproduced provider/security bug or changed C0 policy.

## Corrected final verification

- Author Node 22 complete npm run check on the corrected tree: 11,047 total, 11,041 PASS, 0 FAIL, 6 SKIP; strict type checking, Biome (existing baseline diagnostics), planning and all six pinned OpenRouter schemas PASS (`/tmp/the55-1094-fullcheck-corrected.log`). Seven corrected-tree PRELAUNCH implementation/test/dependency/fixture hashes matched afterward. No source or test changes occurred during this run.
- Eight utility tests plus twelve source-facet tests passed separately, with explicit mathematical byte-format evidence only. Original utility structure reference is PR #1079 commit3ea4c41fbe3bdcfc39f692e95daa23b7c714644a, with its historical COMMENT review; the new stricter reusable implementation requires its own review and inherits no approval.
- [Contract](../../contracts/electronhub-wav-speech.md), [acceptance](../acceptance.md), [compatibility](../openrouter-compatibility.md) describe the same bounded behavior. Hosted CI and coordinator-exclusive independent review remain separate pending gates. The first lint-stopped run remains a failure and is not transferred as successful full-suite evidence.

## Reconciliation with main

- Merged current main without changing ElectronHub WAV scope. Only `docs/acceptance.md` and `docs/openrouter-compatibility.md` conflicted; both were additive section conflicts, resolved by keeping every section from both sides.
- `bounded-pcm16-wave.ts` (SHA256 `d98ad382...795d`) first appeared in this PR at `a7e67c03` and reached main unchanged through Rime (#1101). `source-media-evidence.ts` (SHA256 `4dcca989...e823`) reached main unchanged through #1061. Neither file is edited, so this PR now adds the utility tests, adapter, fixtures and docs only. The earlier "THREE provider files" design text records the original delivery, and helper provenance stays separate from this facet's review.

## Review fixes for be50112 (review 6238341573)

- [P2] Intrinsic extent: the decoder used to trust the shadowable `byteLength`, then `Buffer.from(input)` read the shadowable `length`. It now reads `byteLength`/`byteOffset`/`buffer` through the intrinsic %TypedArray% getters and the backing `ArrayBuffer` length. It applies the response, output and encoded caps to that real extent, then copies a bounded snapshot from the backing buffer, so caller accessors, subclass properties and iterators never run. This is the same pattern Rime uses. Proxies, DataViews, non-byte views, shared buffers, bare prototypes and detached buffers are rejected.
- [P2] Projection preflight: the exact projection size is now computed from the metadata JSON plus the canonical base64 length (ASCII with no JSON escapes) before `toString('base64')` runs. The exact final projection check is kept.
- RED against the be50112 adapter: three new focused regressions failed for the expected reasons. A forged 1 MiB view ran its length getter six times. Subclass accessors were invoked. With an over-budget projection, base64 was encoded twice before rejection. The first GREEN attempt failed only because of a test setup mistake: a capture profile violated the existing `output.maxBytes <= maxResponseBytes` rule. Adapter behavior was unchanged, and after correcting the fixture the focused PCM16, ElectronHub and Rime suites pass 40/40. Valid outputs, the three wire bodies and the codec scope are unchanged.
