# Google inline audio source facet (#1082 / THE-99)

The provider-local source-google-inline-audio-v1 codec captures historical request DATA and parses supplied bytes. It has no invoker, network, secrets, admission, IAM, health, quota, reservation, mandatory audit/accounting, cancellation or runtime bridge. Data captures/fingerprints are not approval/HMAC. All destinations remain inactive and the held Backend scope is unchanged.

## Exact source and narrower intent

MIT FreeLLMAPI cd65d648 services/media.ts SHA256 d1c39823b37f3b21d8c7917e7981397d5f961300bac2cbcb5d00ebff02881f5f was author hash-verified. Its audio branch uses REST generateContent for exact media IDs7/8/14/15/20/21: gemini-2.5-flash-preview-tts, gemini-3.1-flash-tts-preview, gemini-3.8-live, gemini-3.8-live-extended-thinking, gemini-3.8-flash-tts, gemini-3.8-flash-lite-tts. These historical live-named literals do not establish current API availability, native Live support or retirement. No silent replacement is permitted.

INTEGER enabled1, priorities214/213/49/49/50/50, NULL keys, empty endpoint scopes and NULL metadata remain source evidence. Independent credential-row-7 is a same-platform reference only, not a selected key, healthy credential or approved final provider. All16 audio/all57 media rows and broader68 credentials remain preserved; ranks are not observed use.

An explicit alias, source ID, native voice, input, WAV output intent, sample rate, native framing and tight bounds are mandatory. Exact source-native voices are accepted; mapped/default voice rescues, unknown voices, caller URLs/headers and richer options deny. The wire contains only contents.parts.text and generationConfig.responseModalities AUDIO plus prebuiltVoiceConfig.voiceName. No sample-rate or format selector is invented in that historical request. Fixed public origin/path and Content-Type/x-goog-api-key header NAMES describe protocol, not approved routing or auth values.

## Strict response facet

Raw JSON uses the verbatim duplicate-aware UTF8 decoder: one leading signature tolerated, all physical bytes count, strict grammar/depth/nodes and decoded duplicates rejected. Exactly one candidate and one audio-only inlineData part are required. STOP is mandatory, index0/rolemodel if supplied; candidate keys are limited to content/index/finishReason and content keys to role/parts. Mixed text, competing parts, errors, partial frames and richer metadata deny rather than select a rescue. This intentionally excludes source-permissive first-candidate/first-audio selection and richer native safety metadata. No claim that every native response fits this narrow profile is made.

Optional top-level model/modelVersion, when present, must exactly match the request-bound source literal as a destination correlation guard. The source TTS transform does not itself establish such returned-model metadata; absence is explicitly request-bound-not-returned. A match is an observation, not provider identity or execution proof. Prompt feedback and partial/status/error states deny with a constant error; raw bodies are never echoed.

Inline base64 must be canonical and bounded. Explicit pcm16-mono accepts audio/L16;rate=N or audio/L16;codec=pcm;rate=N, with a positive canonical integer matching the captured sample rate. No missing-rate24000 guess is used. Raw PCM bytes are preserved and wrapped in deterministic44-byte WAV according to the historical source mono PCM16 little-endian interpretation; this is not independent proof of native encoding or audible quality. WAV-looking bytes cannot masquerade as PCM.

Explicit wav-pcm16-mono accepts audio/wav or audio/x-wav and preserves valid supplied bytes without double wrapping. This narrow WAV subset requires exact RIFF size, WAVE, fmt16 or fmt18 with zero extension, PCM1/mono/16bits, exact sample rate/byte rate/block alignment, then exactly one terminal data chunk. Extra chunks, stereo, richer formats, truncation, padding mismatches, trailing bytes and invalid samples deny rather than transcode or normalize. Source supports broader permissive WAV responses; those facets remain open.

Input/wire/response/base64/decoded-audio/WAV/projection bytes, UTF8 text bytes versus UTF16 character units, JSON depth/nodes, samples and sample-derived duration bounds apply independently. Safe integer/rate/block/RIFF overflow checks precede allocation/output. Sample duration arithmetic is a resource bound, not reported provider duration, liability, billing or price. Parser ceilings are not authentic admission limits.

Usage remains unknown. Native usageMetadata absence/null/empty/partial/reported safe nonnegative integer token observations remain distinct; reported zero is not billed zero. Unknown additional usage fields are not projected as pricing or settlement. Invalid known counts deny; no source zero-default usage or health/budget logging is copied. STOP does not establish quality/completion/provider-byte provenance; quality is not-measured and completion/provider-byte provenance not-established.

## Offline evidence and dependencies

Synthetic PCM and WAV fixtures are generated in memory, parsed back and checked for byte preservation. They are not upstream recordings or quality evidence. Tests include six exact request frames, meaningful hidden-partial RED/GREEN, canonical MIME/base64, malformed WAV/arithmetic/bounds, model/part/finish ambiguity, decoded duplicate JSON, absent-versus-zero usage, private-copy/forgery, pin checks and zero fetch.

Same-path source-media-evidence.ts SHA2564dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823/blob a5656885c3222c32545718b41de851fb683377bc and source-decision-choice-noul.ts SHA2562e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13/blob3a179fe8a614eaf9bec5b8805b63d2065d985616 are reused VERBATIM. PR1077 dochead6898fef6 retains the originaled production decoder bytes; both dependencies remain unmerged and give no approval inheritance. MIT attribution is retained; producer credential scanning remains producer evidence only, with no protected credential reads.

Rollback removes this unintegrated codec. Six historical framing candidates are not full audio/provider/runtime parity, native validity or full THE-55 completion. No upstream calls, merge, deployment or activation are authorized.

## Namespace witness

The separate source-derived namespace fixture carries all68 original credential IDs/platforms/enabled flags and six custom identities, plus six Google audio model references and chat models-2. Google credential-row-7 and Kilo credential-row-2 are distinct from models-2 and media_models-7. Same-platform relationship is not a source key assignment or administrator approval. Dedicated local union types prevent model source IDs being substituted for the exact Google credential-row reference. The unpublished wrong-row inert metadata observation, meaningful RED and fix remain documented in the plan; no live credential resolution/contact occurred.
