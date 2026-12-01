# JamAI source text and mock-only format (#1088 / THE-102)

This unintegrated codec adapts MIT FreeLLMAPI cd65d648 providers/jamai.ts, original/export SHA256 d1f2be33f46074c370f39b51e1a7b84d97fd1ffc6823821d4ac2a11b03beb1bf. License/attribution are retained. Fixtures are explicitly synthetic source-derived evidence, not recorded provider responses.

## Inventory and protocol

All68 credential rows stay inactive, preserving flags, six custom identities and namespaces. Models-840–843 have exact source literals, NULL key references and empty scopes. Credential-row-36 is a same-platform relationship, never assignment. Embedding_models-47 remains owned by THE-83. Profile rank is a proxy, not observed traffic, health, entitlement or current validity; model names do not identify final inference provider.

source-jamai-text-v1 requires an explicit source row/alias, full bounded system/user/assistant text history, output cap and stream:false. Text blocks normalize to source text objects; stop strings become arrays preserving contents/order. Native model/messages/stream/max_tokens/stop are serialized with a whole-wire byte cap. Fixed POST origin/path metadata is https://api.jamaibase.com/api/v1/chat/completions. Public captures expose HEADER NAMES ONLY: Authorization, X-PROJECT-ID, Content-Type. Tools, images/audio, sampling, stream, arbitrary headers/origins and richer intents reject rather than disappear. Profile caps are parser proposals, never authentic liability or replacements for private operator/context caps.

The supplied response must have one exact returned-model choice/index0/assistant text/literal stop-or-length finish. Selected richer fields, empty text, partial/errors, invalid UTF8, decoded duplicate JSON keys, unsafe usage and resource overflows reject with a constant error. Length is truncation data. Leading BOM tolerance follows the unchanged strict raw decoder; physical bytes count. Absent/null/empty/partial/reported-zero native usage remain separate; overall usage stays unknown. No billed settlement, actual execution, quality or byte provenance is established.

## Isolated formatter

formatJamaiSourceAuth is PURE syntax encoding, not authentication. It is invoked ONLY on disposable MOCK project/PAT components generated inside test memory here. No real inputs, protected values, refs/resolver/store/issuer/ports/principal/approval/bootstrap or held Backend scope are accessed or implemented. Future real-ref use requires separately authorized trusted integration.

The public source compound grammar yields transient Bearer and X-PROJECT-ID values. Ordinary outer ASCII spaces follow source trim; controls/CRLF/tabs/non-ASCII/empty/ambiguous separators/component and header overflows reject as a documented stricter subset. Protected source data is untouched. The exact canonical three-header name/value CRLF representation is bounded, not a complete real HTTP/TLS request. Outputs are immutable/uncached; errors retain no input/cause. Mock components never enter fixtures, arguments, logs or snapshots. Boolean assertions/static messages plus a deliberately caught assertion-failure rendering control avoid diagnostic dumps. Public captures/profiles/manifests contain no materialized values or authority digests.

## Missing authority and dependencies

Private capture identities/fingerprints constrain codec context only, never authenticate approval/HMAC or principals. There is no network/DNS/secret resolution/invoker/retry, actual cancellation or accounting acknowledgement. Model/transport/final-provider IAM, Default Deny, approval/health/capability/quota, durable start and mandatory per-attempt audit/accounting/no replay remain prerequisites. Backend's absent endpoint bridge is safety-held and is not replaced. Richer source facets, runtime/full parity and credential health remain open. Rollback removes the unintegrated codec only.

Same-path raw JSON decoder SHA2562e7c24bd1800bc5ec6368a5002acf7b102cd8fec587ce4b9179bf3e70527ae13 and transitive evidence helper SHA2564dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823 are verbatim unmerged dependencies from PR1077 dochead6898fef6, production unchanged from its original head. Their separate approvals neither transfer here nor are revoked by reuse.
