# FreeLLMAPI migration inventory and interim findings

Issue #1040 / THE-55, parent THE-20. See [plan](plans/1040-freellmapi-migration.md) and [contract](../contracts/freellmapi-migration.md). This report contains sanitized metadata only.

Corrected source matrix SHA256 `9d4bd3504ca9a3a383bf8eb17ec59148800fe8b86a684797aa36b01fb11e4a1a`, build `cd65d6485788dfc7828f06c1147cdea207b28322`, snapshot `20261201T001521Z`; original deployment image `sha256:d10b3f1f97e703dea767d4c02873177dd4c1aab80ff4978e27b64410e34d8153`. Earlier null-scope and unrelated-host claims from the first sanitizer are superseded. Archive entries/types and all ten exported module hashes were checked; no source modules were executed.

## Current adapter and execution boundaries

- `src/providers/direct-chat.ts`: administrator credential references, fixed OpenAI/Anthropic/Google destinations, request normalization and safe response/error handling; companion direct text/function stream modules remain separate.
- `src/providers/openrouter-chat.ts`: fixed OpenRouter origin and exact authorized final-provider slugs; OpenRouter stream modules remain separate.
- `src/routing/authorize-candidates.ts`, `owned-route.ts`, `invoke-jev-managed-route.ts`: model/provider IAM, registered transport scope, capability/health/quota gating, reservation and per-attempt usage/audit/no-replay composition.
- `src/providers/freellmapi-migration.ts`: inert metadata reconciliation only; no runnable route generation. `freellmapi-google-text.ts`: unused bounded fixed-Google text binding, separate from production bootstrap. Backend retains authority/auth/bootstrap ownership.

## Reconciled metadata matrix

68 unique credential rows / 63 platforms; 67 source-enabled / one disabled Linkup; six distinct custom rows; all 68 destination-inactive. Preserved model tables: 691 chat,37 embedding,57 media (785 total),691 fallback and691 profile entries. 129 model entries have no credential link and remain unbound. Exact model IDs, unresolved alias status, explicit key references, modalities and ordered fallback/profile metadata live in the [verbatim sanitized matrix](../test/fixtures/freellmapi/provider-matrix.sanitized.json.txt). Counts below are linked models, not executable support; generic static constructor origins and dedicated static literals are evidence only, never allowlists. Effective source endpoints, aliases, auth schemes and region remain unknown/redacted except the explicitly reviewed Google subset.

| Opaque credential row | Platform | Source enabled | Modalities | Linked models | Migration availability |
| --- | --- | --- | --- | ---: | --- |
| credential-row-1 | aihorde | true | chat | 31 | unavailable-current-fixed-origin-adapter |
| credential-row-2 | kilo | true | chat | 7 | unavailable-current-fixed-origin-adapter |
| credential-row-3 | ovh | true | chat, transcription | 13 | unavailable-current-fixed-origin-adapter |
| credential-row-4 | parallel | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-5 | groq | true | chat, transcription | 9 | unavailable-current-fixed-origin-adapter |
| credential-row-6 | openrouter | true | chat, embedding | 9 | potential-fixed-origin-match; blocked scope/health/approval |
| credential-row-7 | google | true | chat, embedding, audio | 23 | potential-fixed-origin-match; blocked scope/health/approval |
| credential-row-8 | sealion | true | chat, embedding | 9 | unavailable-current-fixed-origin-adapter |
| credential-row-9 | mistral | true | chat, transcription | 16 | unavailable-current-fixed-origin-adapter |
| credential-row-10 | nvidia | true | chat, embedding | 23 | unavailable-current-fixed-origin-adapter |
| credential-row-11 | aisense | true | decision | 3 | unavailable-current-fixed-origin-adapter |
| credential-row-12 | halx | true | decision | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-13 | keenable | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-14 | routeway | true | chat | 6 | unavailable-current-fixed-origin-adapter |
| credential-row-15 | cohere | true | chat, embedding, transcription | 26 | unavailable-current-fixed-origin-adapter |
| credential-row-16 | typhoon | true | chat, transcription | 4 | unavailable-current-fixed-origin-adapter |
| credential-row-17 | moondream | true | chat | 2 | unavailable-current-fixed-origin-adapter |
| credential-row-18 | agnes | true | chat | 2 | unavailable-current-fixed-origin-adapter |
| credential-row-19 | requesty | true | chat | 4 | unavailable-current-fixed-origin-adapter |
| credential-row-20 | llmkiwi | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-22 | siliconflow | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-23 | pollinations | true | image | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-24 | iteracompute | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-25 | orcarouter | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-26 | plugsky | true | chat | 2 | unavailable-current-fixed-origin-adapter |
| credential-row-27 | unorouter | true | chat | 2 | unavailable-current-fixed-origin-adapter |
| credential-row-28 | kiosapi | true | chat | 3 | unavailable-current-fixed-origin-adapter |
| credential-row-29 | speka | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-30 | kenari | true | chat | 7 | unavailable-current-fixed-origin-adapter |
| credential-row-31 | onomeo | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-32 | beatapi | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-33 | inferbase | true | chat, embedding | 50 | unavailable-current-fixed-origin-adapter |
| credential-row-34 | nabh | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-35 | zro | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-36 | jamai | true | chat, embedding | 5 | unavailable-current-fixed-origin-adapter |
| credential-row-37 | meldport | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-38 | rime | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-39 | cartesia | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-40 | electronhub | true | chat, embedding, audio, image | 100 | unavailable-current-fixed-origin-adapter |
| credential-row-41 | router9 | true | chat | 4 | unavailable-current-fixed-origin-adapter |
| credential-row-42 | freeai | true | audio | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-43 | clod | true | chat | 4 | unavailable-current-fixed-origin-adapter |
| credential-row-44 | airforce | true | chat | 19 | unavailable-current-fixed-origin-adapter |
| credential-row-45 | dreamprompting | true | chat | 13 | unavailable-current-fixed-origin-adapter |
| credential-row-46 | powertokens | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-47 | xkiro | true | chat | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-48 | tavily | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-49 | exa | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-50 | firecrawl | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-51 | tokenreply | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-52 | linkup | false | search | 1 | source-disabled |
| credential-row-53 | ollama | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-54 | tinyfish | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-55 | zhipu | true | chat | 3 | unavailable-current-fixed-origin-adapter |
| credential-row-56 | serpsearch | true | search | 1 | unavailable-current-fixed-origin-adapter |
| credential-row-57 | outcrawl | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-58 | speechify | true | audio | 3 | unavailable-current-fixed-origin-adapter |
| credential-row-59 | speechflow | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-60 | freetts | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-61 | cheapllm | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-62 | puter | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-63 | novai | true | none linked | 0 | unavailable-current-fixed-origin-adapter |
| credential-row-64 | custom | true | chat | 121 | unavailable-current-fixed-origin-adapter |
| credential-row-65 | custom | true | chat | 2 | unavailable-current-fixed-origin-adapter |
| credential-row-66 | custom | true | chat | 3 | unavailable-current-fixed-origin-adapter |
| credential-row-67 | custom | true | chat | 95 | unavailable-current-fixed-origin-adapter |
| credential-row-68 | custom | true | chat | 7 | unavailable-current-fixed-origin-adapter |
| credential-row-69 | custom | true | chat | 15 | unavailable-current-fixed-origin-adapter |

## Evidence stages and parity gap

The 129 unbound model records also preserve platforms without matching credential rows: cloudflare 41, bazaarlink 3, aion 4, modelscope 11, radeon 2, septor 5, waterfall 11, logfare 2, aclide 29, llmtr 4, gizmo 6, blockrun 5, blaze 3, simplellm 2 and brave 1. The 63-platform count refers to credential rows, not the whole model catalog. No credential, endpoint or route is invented for these records.

Inventory metadata reconciliation passes for all68 rows; this does not reverify the protected credential bytes (Infra reports their separate preservation). Contract matching and offline provider tests cover only the explicit Google models-2 nonstream string-text subset, with destination alias supplied independently; no row-wide provider support is claimed. All other provider/modality contracts remain unmatched in this slice. Operational approval and live acceptance are absent for all68. Source enabled flags, source tools/vision declarations, stream/tool text indicators, response usageMetadata and static origins establish none of these later stages.

The first slice excludes streams, tools, images, embeddings, audio/media/search, reasoning, source automatic aliases/profile routing/rotation and all custom origins. Google row7 and OpenRouter row6 are potential current-host matches, not ready routes; the other66 include unsupported rows and disabled Linkup. The six custom origins/scopes remain separately redacted and cannot be merged. Missing endpointScope is distinct from empty string, database null and withheld nonempty scope; the corrected matrix records505 empty strings,243 withheld nonempty strings and37 absent columns. models-363 has a null source model ID.

Dependencies remain administrator identities/IAM, exact destination aliases/key bindings, model/final-provider/region approvals, current capability/health/quota, reservation/settlement composition, operational and external-client conformance, and complete source contracts for remaining adapters/modalities. No authoritative model rates, free entitlement, hard financial liability or invoice correlation are established; no executable live budget or calls are authorized. Backend/coordinator owns one later user approval bundle. No provider activation, production resource, ingress, deployment or cutover change occurred.
