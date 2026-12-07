# Bounded Google inline audio source protocol

## Issue and problem

- Issue #1082 / THE-99, parent THE-84 under THE-55, cross-reference THE-71; one adapter owner, no duplicate implementation.
- Author-verified MIT cd65d648 public services/media.ts SHA256 d1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f contains six-row REST generateContent audio framing, inline selection, PCM wrapping and WAV preservation. Source selection is permissive and supplies defaults; destination must preserve stricter intent, ambiguity and byte bounds.

## Scope and expected behavior

- Preserve exact media source IDs7/8/14/15/20/21 and their model literals, INTEGER flags/priorities, NULL keys, empty endpoint scopes and metadata states. Historical REST for live-named literals does not prove native Live support, current availability, retirement or permission; no substitutions.
- source-google-inline-audio-v1 requires explicit client alias, source ID, source-native voice, input, format and tight bounds. Capture exact fixed-origin generateContent AUDIO body/header NAMES only, no default voice, caller URL, inference, key selection or live capability.
- One explicit audio-only candidate/part, strict finish/error/model/JSON/UTF8/duplicate/base64/resource checks; mixed text/audio, competing candidates/parts and unsupported facets deny rather than rescue. Report returned identity only when actually present and matched; otherwise request-bound-not-returned.
- Explicit-rate source PCM16 mono framing becomes deterministic WAV; supplied strictly validated PCM16 mono WAV is preserved without wrapping twice. MIME/rate/channel/sample/block/byte-rate/size/RIFF-overflow and serialized projection caps apply. PCM byte interpretation is the historical source assumption, not proof of native encoding, quality or provider completion. No guessed24000 fallback or duration/cost/entitlement estimate.
- Usage presence/partial/reported zero remains observation, not billed usage or settlement. All inventory destinations remain inactive; no actual authority/invocation/accounting/cancellation or held Backend bridge/importer017/registry/bootstrap changes.

## Design

- One new provider-local codec/test/contract. Explicit tight parser profiles are data, not approval, HMAC, liability reservation or credential health. Immutable private captures prevent accidental substitution but do not mint admission.
- Reuse SAME PATH source-media-evidence.ts SHA4dcca989/blob a5656885 and source-decision-choice-noul.ts SHA2e7c24bd/blob3a179fe8 VERBATIM from unmerged pinned source; decoder production bytes unchanged from originaled despite PR1077 dochead689. No helper fork or approval inheritance.
- Bounded raw JSON decoder plus Node buffers; no packages, network, filesystem input, renderer, playback, resample, poll, retries or caller tools. Synthetic in-memory PCM/WAV fixtures, exact wire capture and WAV parse-back, not upstream recordings.
- Explicit source-native voices only; source mapped/default voice rescues and richer modes unsupported. Preserve all16 audio/all57 media rows and all68 source credentials; six codecs do not imply full audio/provider/runtime parity.
- Contract/acceptance/OpenRouter notes retain no public API/discovery/runtime change. No new domain term or costly architecture decision is settled; no glossary/ADR change needed. Existing coordinator bounds and held ownership remain authoritative.

## TDD plan

- First meaningful missing-module RED for six-row exact serialization and deterministic PCM/WAV behavior, then smallest production implementation and GREEN.
- Exercise explicit rates, exact bytes, WAV no-double-wrap, malformed MIME/encoding/chunks/samples/rates/overflow, ambiguity/finish/model/duplicate JSON/UTF8, caps/intent, missing-versus-zero usage, forged/mutated captures and zero fetch.
- Scoped Node tests, strict TypeScript/Biome/planning and exact-tree Node22 npm run check; distinguish author full results, hosted CI and independent review. Pin source/test/dependency hashes during validation.

## Delivery

- Separate branch feat/1082-google-inline-audio from personally verified canonical bfe14a84; frozen PR1081/c3f67adb remains unchanged and owns its hosted CI/review gates.
- Freeze runnable new PR/head/base, source/MIT/dependency provenance and RED/GREEN/full evidence for coordinator-exclusive independent review; retain CI/fix ownership.
- Rollback removes this unintegrated codec only, preserving all source identities/settings and inactive credential rows. No merge/deploy/activation/upstream calls or held scope recovery. Verification pending.

## Source namespace correction and verification

- An author inventory audit found an unpublished inert metadata defect: samePlatformCredentialRowRef incorrectly used credential-row-2 (Kilo), conflating Google chat models-2 with credential source IDs. Corrected matrix SHA9d4bd350 and family inventory SHA0dd20406 independently agree Google is credential-row-7. No secret resolution or contact occurred; this was not a live credential incident.
- Exact source-derived namespace fixture preserves all68 original credential source IDs/platforms/flags, six custom identities and seven selected model references (six audio plus models-2). The meaningful public-boundary regression failed with actual credential-row-2 versus expected credential-row-7; repository RED15PASS1FAIL then corrected typed-source/credential references GREEN16PASS, with all six audio crosswalks and NULL key selection kept distinct. External source-only regression also RED then GREEN.
- Earlier hidden partial/error regression RED3PASS1FAIL became GREEN4 through closed selected framing; no assertion weakening. The pre-correction Node22 full check11036PASS/0FAIL/6SKIP and hashes are retained separately as /tmp/the55-1082-precorrection-fullcheck.log and precorrection-code-hashes.txt, explicitly not corrected-tree certification. Corrected-tree full validation is pending.
- Exact prior frozen1079 Groq5/Cohere15/OVH3 and1081 ElectronHub40 plus1076 Kokoro42 references were independently crosschecked; no frozen source changes or authority inferred. Old1042/1054 provider/contract literal scan found no credential-row-2 literal in those checked paths; this narrow scan is not a global audit.

## Corrected-tree validation

- Required corrected-tree Node22 npm run check completed11037PASS/0FAIL/6SKIP (11043total), existing53warnings/215infos, planning and six pinned compatibility schemas PASS. Five source/test/dependency/namespace-fixture hashes stayed unchanged across the run. This corrected result is separate from the retained pre-correction11036PASS result.
- Final16 focused cases and strict TypeScript/Biome PASS; exact source/MIT/dependency assertions remain author evidence, independent review and current-head hosted CI pending. No upstream calls, credential resolution or activation occurred.
