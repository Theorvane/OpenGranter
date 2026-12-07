# Retry the current model lookup

## Issue and problem

Issue #784 and inherited PR #785 commits c19522b5 and 80be8f03. A temporarily unavailable model lookup loses its retry entry in canonical Models. Existing catalog renders already retire detached controls.

## Scope and expected behavior

Offer one explicit retry after a temporary list or detail failure. A detail retry uses the exact alias from the failed lookup. The authorized request port makes a fresh request. Missing, denied, expired and disposed views do not offer retry. Back to models remains available where already supported.

## Design

Keep the target in each catalog mount and pass the retry action through the shared renderer. Reuse the renderer's existing active-view guard so detached controls and prior grants cannot initiate a retry.

## TDD plan

Exercise mounted standalone and integrated Models views with a synthetic failure, exact retry, and detached click. The missing retry action must fail on base. Run the catalog, Operations, build and repository checks.

## Delivery

Obtain exact-head independent review and CI on current main. Verify inherited behavior before retiring the legacy PR. Revert the scoped change to restore the prior recovery UI if necessary.
