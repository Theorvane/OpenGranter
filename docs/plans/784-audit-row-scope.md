# Canonical Audit row scope

## Issue and problem

Issue #784 and legacy PR #785. The canonical History workspace has fixed Audit details and request navigation but lacks the legacy same-Audit principal and model actions.

## Scope and expected behavior

An authorized Audit row offers a fresh read by its principal and, when projected metadata includes one, its model. Replace the selected dimension in the applied Audit query, preserve the other applied filters, discard local drafts, and reset the cursor. Use the existing gated Audit client and row-action lifecycle. No server, session, export schema, or public entry change.

## Design

Extend the existing canonical Audit row actions and let Audit review perform pagination reset and fresh authorization. The legacy six-column local CSV and inherited changes require separate comparison before closing the stale branch. See [the workspace contract](../../contracts/management-history-workspace.md).

## TDD plan

Mount the canonical workspace with synthetic Audit pages. Check that the actions submit the projected value and preserve an applied request and time bound, clear unapplied edits, retire detached buttons, and omit model actions when the event has no allowlisted model. Expect the action test to fail before implementation. Run focused history tests and the full repository check.

## Delivery

Publish the scoped change with current-base CI and independent exact-head review. Record the legacy obligations before any closure. Revert the focused contribution if the actions regress history navigation.
