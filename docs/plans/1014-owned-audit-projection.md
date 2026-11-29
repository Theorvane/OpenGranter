# Durable owned-routing audit projection

## Issue and problem

- Issue: [#1014](https://github.com/Theorvane/OpenGranter/issues/1014), THE-19.
- The original public append projector rejects the three event kinds emitted by the owned core.

## Scope and expected behavior

- Persist only bounded attribution, route/model, candidate and selection provenance through the existing audit table and reader.
- Reject malformed and unknown owned fields, including nested policy fields; preserve existing projections and history IAM.
- Exclude content, credentials, raw Jev responses, arbitrary metadata, gateway activation, UI, reservations and retention changes.

## Design

- Extend the shared projector and append input type with a standalone discriminated metadata contract. Reuse existing SQL, acknowledgement and history validation.
- Depend on the event shapes at PR #1007 head `7a494e20e5fbb2df6b8bc6c7a1f7e6636e4ace04`, without copying its production implementation into this branch. Run genuine core compatibility in a temporary overlay against main and this change.
- THE-18's six reservation policies are approved; their durable implementation/integration remains a separate prerequisite. Test-only reservation ports prove audit ordering, never durable budget enforcement.
- Existing acknowledgement has no idempotency key or exactly-once guarantee: SQL/acknowledgement uncertainty stops the request, with no automatic replay; an operator investigates existing request-correlated history before any deliberate new request. No parallel recovery ledger.
- Update the owned audit contract and acceptance scenarios. No new domain decisions or runtime activation.

## TDD plan

- First capture a genuine frozen-core event and show public append rejects it before SQL.
- Add public append/read tests for all three kinds, enum variants, bounds, unknown fields, nested data, malformed attribution, SQL and acknowledgement failure, and authorized/denied history access.
- Verify frozen core performs no selection or inference on preselection append failure.
- Implement the smallest shared projection extension, then run focused tests and `npm run check`.

## Delivery

- Record RED/GREEN commands and frozen-core compatibility evidence in the PR; request separate independent review.
- Embedded PostgreSQL tests are API/storage evidence, not installed PostgreSQL or operational acceptance.
- Roll back the new projector cases and type; existing gateway remains unchanged. Authenticated gateway composition and durable reservations remain product prerequisites.

## THE-20 prerequisite integration — item238

- Owner decision THE-20/a0dbedf0 authorizes sequential prerequisite integration only after fresh independent formal approval, CI and all current branch/thread gates. Deployment, activation and live experiments remain unauthorized.
- Core #1007 and configuration #1013 are merged. Integrate actual main `d5417aac96871efd40c397e7871d0edde72240aa` by normal merge; preserve audit production/tests and the exact core event contract. Update current dependency descriptions while retaining the historical verification record explicitly as historical.
- Run the offline source-pinned verifier against the merged local owned core, then Node22 `npm run check`. Freeze the final head and obtain a new formal review; previous COMMENT or approval evidence cannot authorize a changed integration head. Preserve all failed evidence if fixes are necessary.
- Durable reservation/usage composition #1017 (including the THE-32 migration015 bridge), automatic health #1020 and authenticated gateway/streams remain separate. This slice introduces no routing activation or broader compatibility claim.
- Integrated implementation `61adfe90deecf03fd3a1f284936531e643097920` passed local Node22/canonical-TMPDIR `npm run check`: 10,679 total, 10,676 passed, zero failures/cancellations and three existing conditional skips; types, lint, planning/secret checks and all six offline schema gates passed. The source-pinned verifier ran against the actual merged local owned core: success persisted five events, SQL/acknowledgment failure stopped at the first append with zero selection/inference, and denial persisted owned-denied. Audit production/tests are unchanged from the original feature head; the final follow-up changes only this plan's approved-policy wording and verification record. Re-run document/whitespace checks, then require fresh exact-head remote CI and formal review. Installed owned-event PostgreSQL and operational activation remain unclaimed.
