# Return from request audit to the prior Usage page

## Issue and problem
[#1109](https://github.com/Theorvane/OpenGranter/issues/1109) carries forward the return navigation from PR #921. Current main already opens request audit using the applied audit scope.

## Scope and expected behavior
Show a scoped return action within the audit investigation. Recheck current Usage authority and preserve its exact prior page, applied filters, and drafts. Preserve audit filtering, JSON and CSV lifecycle, and terminal denials. No gateway, session, IAM, storage, or deployment changes.

## Design
Reuse the same selection and fresh-retry path as the existing Usage tab. Track whether the Audit view was opened from a Usage row; discard that context when its scope is manually replaced, on departure, or on workspace teardown. See [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan
Verify that returning from a request audit refetches the prior Usage cursor and applied filters, preserves unsaved edits, and cancels departing audit CSV. Run the focused history tests and the full repository checks.

## Delivery
Publish the scoped replacement after local checks; require CI and independent review before merge. Reverting the UI change removes the explicit return action without changing server behavior.
