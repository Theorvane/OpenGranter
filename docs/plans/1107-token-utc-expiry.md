# Readable UTC expiry for canonical proxy-token issuance

## Issue and problem

[#1107](https://github.com/Theorvane/OpenGranter/issues/1107) carries the UTC input behavior of #963 into the canonical operations UI. Operators currently have to calculate Unix milliseconds manually.

## Scope and expected behavior

Accept explicit UTC ISO timestamps and preserve canonical integer Unix millisecond input. Reject invalid calendar dates and ambiguous offsets. The review screen displays UTC where representable and the exact numeric value. The existing confirmation, server permission and lifetime policy, audit and payload remain authoritative. The separate synthetic frontend is outside this change.

## Design

Reuse the strict UTC-millisecond parser from the management history input and keep formatting local to the issuance panel. See the [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance criteria](../acceptance.md).

## TDD plan

Exercise the real issuance panel through invalid input, explicit review, exact numeric submission and repeat-confirm protection. Run the existing token and operations regressions and the full repository checks.

## Delivery

Publish the scoped replacement with CI and independent review. Close #963 only after this change is merged and its inherited work is accounted for. Reverting the UI change restores numeric-only entry without changing stored data or server behavior.
