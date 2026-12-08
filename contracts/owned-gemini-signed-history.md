# Direct Gemini signed owned function history

Issue: #1045; THE-52, parent THE-20. [Plan](../docs/plans/1045-owned-gemini-signed-history.md). Owner decision: Orca item 316 event e4720 / THE-52 comment f112e70e.

## Supported boundary

The explicitly selected authenticated owned gateway supports the existing bounded direct native Gemini signed function-call continuation on both `/v1/chat/completions` and `/api/v1/chat/completions`. Nonstream requests require `nonstream-function-v1`; streaming requests require `function-stream-v1`. Text approval never authorizes function history, and one function mode never authorizes the other. Administrator input/message/output and liability bounds still apply to the complete history, including signatures. This documents existing runtime behavior; it adds no capability, registration, default listener or activation.

A complete native function-call part's sibling `thoughtSignature` is transported exactly as `tool_calls[].extra_content.google.thought_signature` in a nonstream assistant message or stream delta. Complete correlated assistant calls and matching text tool results can be submitted on the next authenticated request; the direct Gemini adapter restores the original string as `thoughtSignature` beside its corresponding native `functionCall`, never beside a `functionResponse`. Existing IDs, missing-ID correlation, ordering and function sequence validation apply. The gateway does not execute client tools.

Signatures remain opaque strings: no decoding, re-encoding, verification, fabrication or inference of identity/permission. The exact extension is `google: { thought_signature: nonempty-string }`; malformed/unknown shapes reject. Existing per-signature/group bounds and the shared stream retained string-unit budget remain as defined by the [function-signature](gemini-function-signatures.md) and [stream-signature](gemini-signature-streams.md) contracts. Signed text, visible thoughts, partial native function objects and standalone late signatures remain unsupported. Existing thinking defaults and effort conflicts are unchanged.

Signed history through an OpenRouter transport is outside this supported contract. This does not certify SDK retention of provider extensions; the existing OpenRouter SDK stripping limitation remains. Broader external clients, live providers, installed PostgreSQL and operational provisioning require separate evidence.

## Control and failure cases

Each continuation authenticates anew and evaluates current model, registered transport-provider and final inference-provider permissions, including Default Deny and explicit Deny precedence. Runtime/health authority, approval expiry, limits and real reservation admission apply before credentials or provider contact. A prior successful signed call grants no continuation authority.

Every attempt retains the existing immutable usage ledger, reservation lifecycle and mandatory audit. Missing usage is never invented as zero; estimated liability is not provider-billed cost. Operational audit, usage records and errors exclude prompt/result/response bodies, signatures and provider secrets. Content auditing remains separately protected and explicitly opt-in.

Mandatory reservation audit failure prevents contact. Required usage or terminal audit persistence failure cannot deliver usable terminal success; stream failures withhold final usage and `[DONE]`. Cancellation after delivery preserves unknown usage and possible liability. Opened/uncertain or response-started attempts cannot replay, including through another registered candidate.

## Permanent offline acceptance

`test/postgres-owned-gemini-signed-history.test.ts` runs authenticated real loopback HTTP over migrated local SQL with an injected synthetic Gemini fetcher. On both bases it checks exact signature output and replay for both modes, per-request accounting/reservations and private operational metadata. It covers fresh Deny, authentication/capability barriers, expiry/quota, malformed history, mandatory audit/usage failure, stream terminal fences and cancellation without replay. The fixture retains a second registered candidate to detect accidental replay; it never calls a real provider.

These cases certify only this bounded local composition. Author runs, hosted checks and independent review must be reported separately; this contract does not establish complete OpenRouter compatibility, deployed acceptance or merge authority.
