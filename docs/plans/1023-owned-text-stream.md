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
- Verification record follows; hosted CI and independent exact-head review remain pending.

## Verification evidence

- Plan committed before production code as 08734a5 on fresh main74a62bf. GitHub API actor sjungwon03 verified all prerequisite PR merges; THE-33/32/29/17/18/19 moved Done after bounded acceptance review, while THE-10 stayed open with the broader remaining scope recorded. THE-20 description and all34 comments were read without pagination gaps.
- Initial real-HTTP RED: approved streaming request returned400 rather than200/SSE; smallest stream composition made the both-base case pass.
- Expanded focused embedded gateway/dispatch/shared stream suites:127/127 PASS before the later audit-observation correction. Separate PostgreSQL17.12 Unix-socket fixture owned gateway suite:66/66 PASS, with no retained database reset or provider calls.
- Incremental audit RED:3/3 mandatory-barrier cases incorrectly recorded upstreamCompleted=false after a validated upstream completion. Added a private audit-only observation, preserving all terminal barriers; embedded3/3 and installed PostgreSQL3/3 GREEN. The isolated installed fixture was stopped afterward.
- Retained test/setup corrections: initial strict-type errors in stream/request/optional-usage/transport ports and SDK role typing were corrected without weakening strictness; the first expanded run had an incorrect extra allow_fallbacks field expectation (the existing adapter uses singleton provider.only), and a missing-usage fixture omitted the required terminal usage event. Corrected to the established adapter encoding and an explicit null-usage event, retaining missing token counts and held liability.
- Full Node22.23.2 canonical TMPDIR=/private/tmp npm run check PASS:10839 total,10835 passed,0 failed/cancelled,4 existing conditional skips; types, lint, planning/links/fixture-secret scan and all6 pinned compatibility gates passed. Initial noncanonical /tmp run is retained:10839 total,10830 passed,5 existing OAuth fixture failures,4 skips. Canonical isolated OAuth verification separately passed13/15 with2 host skips and0 failures; no authentication code was changed. Raw logs: /tmp/1023-full-canonical.log and /tmp/1023-full-check.log.
- Implementation e61a278 passed that full gate; the following commit changes this English evidence record only. Fresh exact-head hosted CI and independent sjungwon03-ai formal review remain required on PR https://github.com/Theorvane/OpenGranter/pull/1024 before readiness. No approval or merge is inferred.
- No dependency or license changes; existing MIT notices and all migration bytes/history remain unchanged. No merge/deployment/activation/live or paid experiments.
- Tool continuations/function streams, richer controls, deployment provisioning, distributed and installed operational acceptance remain THE-20 work; no new owner policy is inferred.
