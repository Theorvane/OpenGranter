# Speechify source audio protocol envelopes

## Issue and problem

Issue #1062, implementation under THE-79 and shared THE-84 audio acceptance, parent THE-55; one item348 owner. New branch from canonical main bfe14a84991b1abf4b66b0549c6d3550eb7523a6. Frozen1054/1056/1059/1061 remain unchanged. Implement native source Speechify JSON/base64 audio framing and bounded binary-container parsing without adding an external audio endpoint or held runtime integration.

## Scope and expected behavior

One new provider-local speechify-audio-protocol.ts plus tests/generated synthetic silence fixtures, exact source evidence, English contract and MIT attribution. Reuse source-media-evidence.ts VERBATIM at the same path originally from PR1061 commit4b272a2cc247dba6f625c4dac64dba1bc9196306, now merged as1570c98decc682373e23bcc0530a9412bac0c023. Expected helper SHA2564dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823; blob/file equality must hold in tests/PR. This is an explicit code dependency, not a helper fork, claim of merge/review settlement or active registry. Later integration/rebase needs coordination without force/history loss.

Source media rows12/13/49 are simba-3.2/simba-3.0/simba-3.5 at configured priority50 (tie ordering/actual usage not inferred), with NULL key refs. Credential58 is same-platform evidence only, not source assignment/current validity. Preserve exact models/aliases/flags/empty scopes and unknown defaults/voice configuration. Source public voice aliases map standard OpenAI names to alec; require explicit proposed allowed voice/format instead of inventing an effective private default or silently changing model/codec.

## Design

Source cd65d648 media.ts d1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f and speechify.ts3fa331821a438ece24763d67a397b9af50f3299646e242b23656012cad3660de prove POST https://api.speechify.ai/v1/audio/speech, Bearer/header-name contract plus public Speechify-Version2026-09-08, model/input/voice_id/audio_format and native JSON audio_data/audio_format response. Pin complete57-row source artifact7b0179355f85f92476b23e4bab2025c32fead2162144ed14bf4f6496c80a65ec via the unchanged helper. Source modules are read, never executed; no protected config/credential/SQL read.

Proposed separately versioned profile binds source row, explicit client model alias/allowed voices/formats, full normalized input, static endpoint/version/auth-name contract and mandatory input/text/wire/response/decoded-audio/projection limits. Parser maxima are not approved liability or defaults. Preserve original voice alias and exact transformed native voice in fingerprints; source model/voice evidence is request-bound, not fabricated returned identity. No caller URL/header/default model/voice/format or unsupported opus/pcm/flac coercion.

Canonical bounded base64 with exact returned format is required before decode. Validate bounded RIFF/WAVE chunks, complete LayerIII/ADTS frame lengths and Ogg page/lacing/checksum/stream structure with explicit supported subsets, rejecting JSON errors/mismatched/truncated data. These are structural container checks, not synthesis quality, current upstream validity or full codec decode/authentication. Adapt existing MIT FreeTTS/Rime container guards; use primary Ogg/MPEG byte-format references for framing facts, never provider metadata calls. No audio playback/external codec executable required at runtime.

Generate small silence fixtures offline using the already-installed FFmpeg9.0.2 (lavfi anullsrc, fixed16kHz mono,0.25s) for wav/mp3/ogg/aac. Commit precomputed bytes and generation receipt/hashes; tests use only bytes and do not execute FFmpeg or infer provider voices. These are clearly synthetic independent encoder fixtures, not historical upstream recordings or inference calls.

Usage/cost stays unknown; decoded byte counts are observations, not tokens/billed characters/money. Native error strings/bodies and source timeout/probes/retries are excluded. No secret/DNS/network/invoker/accounting/registry/bootstrap/importer/schema/migration017 or held-scope recovery. Future actual invocation must authenticate exact model/voice/format/key/destination/final-provider scope, current approval/health/limits/durable intent and mandatory audit/accounting/cancellation/uncertainty/no replay. Those remain absent and safety-held; pure fingerprints/handles do not grant authority.

## TDD plan

RED missing protocol with source model12/13/49 and four generated native format-envelope roundtrips; then meaningful canonical-base64/size/format/container/alias/malformed-boundary regressions. Cover unsupported options/defaults/voices/formats, header/URL overrides, full body/profile/target immutability, byte-versus-character/decoded caps, malicious/mismatched/truncated containers/JSON/UTF8, request-bound model/voice metadata, unknown usage and unchanged helper hash. Run strict TypeScript/Biome, planning/link/fixture scan and full supportedNode22 npm run check/sixpins; retain independent exact-head review and CI ownership. No network or provider calls.

## Delivery

Frozen incremental PR records exact dependency/source/fixture hashes and RED/GREEN/fullcheck evidence. Exclusive sjungwon03-ai review only through coordinator. Current main contains the byte-identical merged dependency; readiness is protocol-only, no merge/deploy/activation/live acceptance or whole THE-79/THE84/THE55 completion. Other audio/image/transcription/search/decision/provider facets remain explicit. Rollback removes unused codec/fixtures, never protected secrets/imported state/published routes. No executable live budget established or upstream calls authorized.

## Recorded validation

Initial absent-module RED0PASS1FAIL is separate from meaningful high-bit WAV magic regression RED6PASS1FAIL (/tmp/the55-1062-magic-red.log). Node ASCII decoding masked high bits; byte-preserving Latin1 magic comparison fixed it, GREEN7PASS. Expanded focused suite11PASS covers immutable/forged contexts, canonical base64/UTF8, all byte/text caps, five fixture hashes, native Vorbis/Opus and malformed/truncated containers. Source helper remains byte-identical. Exact-tree supportedNode22 npm run check PASS:11032PASS0FAIL6SKIP (11038total), strict TypeScript, Biome baseline53warnings/215infos with no new-file diagnostics, planning/links/fixture scan and all six unchanged pins. Canonical TMPDIR realpath was used for preexisting macOS symlink-sensitive controls; no warning suppression. FFmpeg unavailable libvorbis encoder was an environment observation, not TDD failure; existing encoders produced all fixtures and offline decode controls passed. THE-89 is the single implementation child of THE-79; THE-84 shared audio matrix remains open.

## Coordinated current-main reconciliation (2026-12-07)

PR #1063 original head9907430bf80f051c09c69208aba502b6691158df is retained as the first-parent ancestor of the local merge candidate with main fa8ce9de356bcbfbf000e6306ff1a2081efa6dc2. Only append-only acceptance and compatibility sections conflicted; both main and Speechify sections are retained. No production behavior changes or new domain decisions are introduced. The helper Git blob a5656885c3222c32545718b41de851fb683377bc and recorded SHA256 are identical in the original PR, merged #1061 and main; source rows, license and synthetic fixtures are inherited unchanged. Original red/green evidence above is historical, not rerun evidence. Current local Node22 validation is recorded separately in the reconciliation report. No provider requests, credentials, authority, activation or deployment are involved; held #1043/#1058/#931 work is excluded. Publication remains coordinator-guarded and non-force.

## Post-publication main reconciliation

After published head b2b16169f434ac7ead4ac3b9ae864924b3f4ce79 passed the exclusive stock Node22 full check and hosted CI, main advanced to a0c9c75fce7bb7d87d691cf13a1fefc8ffe04741 through merged #1067. Merge that exact main without rewriting published ancestry; its six search-GET files are inherited main work, not new Speechify scope. The merge is conflict-free and adds no Speechify behavior or domain decisions. Preserve synthetic fixtures, source evidence and helper bytes unchanged, and run the focused Speechify plus both search-codec suites offline. Prior full-check receipts apply to their recorded older tree; no new full check or publication is authorized until the coordinator assigns a slot or release.
