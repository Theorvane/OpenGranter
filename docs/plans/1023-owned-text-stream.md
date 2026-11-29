# Authenticated owned text streaming

## Issue and problem

- Issue: #1023; Linear THE-36, parent THE-20; Orca item270.
- Main 74a62bf implements owned nonstream text; owned streaming is rejected.

## Scope and expected behavior

- Explicitly opt-in text streams on both chat bases, cancellation and bounded delivery.
- Require explicit text-stream-v1 runtime approval; nonstream-text-v1 grants no stream authority.
- Preserve all model/transport/final-provider IAM, publication and runtime freshness fences, real reservation intent/handoff/completion and mandatory audit.
- Final usage/DONE follows accounting/audit/completion; unknown usage remains unknown and possible billing stays held. No replay after upstream response start.
- Tool continuations/function streams and richer controls remain THE-20 work and deny before contact. No activation, deployment, live calls or Jev.

## Design

- Reuse existing text adapter normalization, text stream framing/identity coordinator and bounded HTTP response transport; inject owned execution into shared coordination rather than nest managed/delegated execution.
- Extend current owned lifecycle to stream completion and per-attempt cancellation, retaining current server binding and principal checks. Stream capability is separately attested and included in immutable runtime/request binding.
- Keep current default gateway, immutable migrations and dependencies unchanged. No new domain terms, ADR or owner policy decision required.
- Update owned gateway contract, PRD, architecture, acceptance and OpenRouter compatibility limits.

## TDD plan

- First RED: real local authenticated HTTP stream against persisted publication rejects instead of delivering SSE.
- Cover both bases, direct/OpenRouter, IAM default/explicit Deny, missing stream authority, cancellation before contact/after deltas, malformed/response-started upstream, usage/audit/completion failures, authority revocation and unknown usage.
- Smallest implementation shares existing stream coordinators with owned lifecycle.
- Run focused Node22 tests and npm run check, then exact-head hosted CI and independent formal review.

## Delivery

- Commit plan before code; implement RED/GREEN; update docs and record evidence here.
- Rollback disables opt-in admission, retains full migration bundle and all unresolved holds/history; no silent default-route conversion.
- Risks: point-in-time freshness is not atomic distributed revocation; fixtures do not certify installed deployments or live providers.
- Verification: pending.
