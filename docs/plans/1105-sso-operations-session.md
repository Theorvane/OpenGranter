# Approved SSO bearer transport for management operations

## Issue and problem

[#1105](https://github.com/Theorvane/OpenGranter/issues/1105) replaces the transport and lifetime proposal in legacy PR #969. The canonical operations session accepts an authorized request port, but has no opt-in adapter for a caller-owned management access token.

## Scope and expected behavior

The caller supplies an already approved management access token, known expiry, and trusted same-origin fetch port. Forward credentials only to the existing management identity, catalog, history, and token issue/revoke endpoints. Keep authentication, IAM, and audit on the server. Token acquisition, storage, refresh, routing configuration authority, and production activation remain out of scope.

## Design

Add a narrow bearer request adapter and attach its invalidation to the existing operations session. Existing callers can continue to pass an authorized request port. Clear and abort the adapter on denial, expiry, replacement, logout, or page exit. The existing session continues to fence streamed body delivery. See [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan

First verify credential confinement in the request adapter and cleanup on denial and disposal through the session. An integration test with an injected clock covers expiry and replacement. Run the focused tests and `npm run check` before publication.

## Delivery

Publish on a fresh issue branch and verify with current-head CI and independent review. Reverting the adapter and its opt-in session entry point restores the current behavior without schema or deployment changes.
