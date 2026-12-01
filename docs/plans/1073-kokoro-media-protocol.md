# Kokoro queued and WAV media protocols

## Issue and problem

- Issue #1073 / THE-95, parent THE-78/shared THE-84 under THE-55; sole adapter owner.
- Public MIT cd65d648 services/media.ts d1c39823... and providers/freeai.ts8c75a841... independently original/export matched. Actual source distinguishes queued metadata and separately downloaded WAV; no runnable destination codec exists and Backend bridge remains safety-held.

## Scope and expected behavior

- Preserve media19/kokoro enabledINTEGER1/priority50/NULLkey/empty endpoint/metadataNULL versus same-platform credential42 source-enabled independently; all migration destinations inactive, selection/health/current validity/entitlement UNKNOWN.
- Pure request capture requires exact proposed alias/native af_heart voice/explicit source SpeechParams input/voice/formatwav, tight serialized input/text/wire bounds and original intent fingerprint. Source standard aliases map to af_heart; native arbitrary voice/richer formats remain unsupported, never silently substituted.
- Fixed source POST api.free.ai/v1/tts/ model/text/voice and auth/header NAMES ONLY. Decode native queuedtrue as explicitly incomplete with NO retry/poll/resubmit; otherwise require exact source allowlisted unfetched output URL metadata and private data capture.
- Separate supplied WAV bytes undergo bounded finalized RIFF structural checks, finite PCM16 mono/stereo facet, chunk/alignment/truncation/magic limits, not provider/voice/quality evidence. Broader compressed/streaming WAV unsupported explicitly; source is more permissive, not silently claimed covered.
- No network/download/credentials/invoker/admission/IAM/health/reservation/audit/settlement/cancellation or held registry/importer/017/bridge. Any actual artifact download needs separate admission/network/credential isolation; data captures never authenticate permission. Unknown usage/cost, no free comments as authority.

## Design

- One provider-local pure codec with immutable captured request/metadata and explicit queued versus unfetched-artifact states. Binary output is separately copied/hashed data, not an approved artifact route or complete inference response.
- Source-media evidence helper reused VERBATIM at SAME path from historical unmerged1061 helper4b, unchanged by JSON9c; no frozen1074/1072/1069 changes.
- Alternative source implicit defaults and arbitrary audio_url follow rejected: exact caller/native voice proposal and strict raw-authority/path checks retain intent and avoid normalization rescue. Endpoint templates are not runtime approval.
- Contract, acceptance and OpenRouter notes state nonintegration and narrowed WAV facet. No settled runtime PRD/ADR/glossary change.

## TDD plan

- RED missing codec, then source request/voice transforms, queued versus artifact metadata and supplied synthetic PCM WAV success.
- Malformed URL authority/origin/path/query/userinfo, unsupported voice/format/alias, fields/bounds/UTF8, malformed queued/error, forged states and cross-request binding, RIFF high-bit magic/truncation/duplicate chunks/declared sizes/PCM framing, no fetch/secret/replay claims.
- Synthetic fixtures only, not recordings or quality proof. Scoped GREEN/strict/Biome, exact-tree Node22 npm run check and document checks.

## Delivery

- Freeze separate functional PR, coordinator-exclusive independent review, own fresh CI/fixes. Rollback removes unintegrated codec only; all protected credentials untouched.
- Full THE55/freeai/media parity remains active, decision HALX/AISense next from separately validated bundle; no activation/deploy/live calls.
- Verification: missing-module RED /tmp/the55-1073-red.log; odd fmt payload RED3PASS/1FAIL -> supported16/18zeroextension GREEN4 (/tmp/the55-1073-fmt-red.log and fmt-green.log); Unicode lookalike artifact-path RED12PASS/1FAIL -> explicit ASCII path guard GREEN13 (/tmp/the55-1073-url-red.log and url-green.log). Final13focused PASS, strict/Biome/planning PASS. Exact-tree Node22 fullcheck11034PASS/0FAIL/6SKIP (11040total), baseline53warnings/215infos and six schema pins PASS at /tmp/the55-1073-fullcheck.log; source/test/helper hashes unchanged, final doc-only stats planning-checked. No original upstream fixtures or author protected credential scan.

### Independent URL-case contract clarification

Review6137280337 at original64b refined an initial URL-case interpretation into an ambiguity, NOT an established routing/security exploit in this unfetched codec. Actual FreeLLMAPI freeAiAudioUrl uses case-insensitive /i for the ENTIRE path/extension pattern; preserve ASCII uppercase path/extension/hex plus scheme-host/default443 canonicalization rather than arbitrarily narrow source behavior. Add explicit positive controls and clarify the contract, without changing production source/helper/fixtures or deleting any previous assertion. Non-ASCII /ſtatic/ remains denied.

Available original probe71c12dd7.../archivea57a94c2... and refined reviewJSON3b5c8cb3... preserved read-only; reported edited-body96a70479... is API body plus final LF (API string alone086bde72...). Original superseded wording and original runtime log were NOT retained and remain UNAVAILABLE, never reconstructed. Independent original Node26focused13+3 probes remain distinct from author old64b Node22full11034PASS/6SKIP.

Current clarification delta is docs plus positive tests only; scoped Node22 tests14PASS/0FAIL, strict/Biome/planning PASS (logs /tmp/the55-1076-case-node22.log and case-planning.log), existing original test file byte-prefix preserved and production/helper/fixture byte equality verified against64b. Fresh hosted CI and same-reviewer exact-head refresh remain pending after publication. The original64b full run does not certify a new source HEAD; no unjustified broad rerun or production behavior change.
