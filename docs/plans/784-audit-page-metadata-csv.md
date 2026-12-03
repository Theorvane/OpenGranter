# Audit current-page metadata CSV

## Issue and problem

Issue #784, legacy PR #785. Canonical Audit has a server-generated CSV with a different schema. Preserve the legacy six-column download for readers who need the minimal projection.

## Scope and expected behavior

Add an explicit Audit-row-page download with event ID, UTC time, event kind, request ID, principal ID and projected model alias. Read the displayed query and cursor afresh through the validated Audit JSON client. Use the canonical bounded page size, authorization, cancellation and browser download lifecycle. Preserve the server CSV and its format. Do not export arbitrary details, policy or credential IDs in this new format.

## Design

Use a separate bounded Audit read client inside the existing export controller so that export cancellation does not retire the visible JSON list. Both export formats use the same revision checks and browser delivery path. See [the workspace contract](../../contracts/management-history-workspace.md).

## TDD plan

Mount canonical Audit to verify a fresh read of the applied query, exact six-column output, absent private fields, and no delivery after a denied read. Expect the metadata action to be missing on base. Run focused Audit and History tests and the full repository check.

## Delivery

Publish on current main and obtain independent exact-head approval after CI. Verify inherited #783 bounded client behavior before closing legacy #785. Roll back by reverting the scoped UI and controller change.
