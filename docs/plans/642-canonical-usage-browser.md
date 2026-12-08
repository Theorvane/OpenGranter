# Canonical Usage browser acceptance

## Issue and problem

Issue #642 and legacy PR #701. The old native acceptance runner used a retired Usage mount and did not complete browser startup.

## Scope and expected behavior

Run the canonical trusted Operations session and History screen in a disposable Chromium profile against a loopback signed synthetic Usage handler and migrated PGlite. Verify rendered self scope, filters, paging, a real CSV download, denial, fresh IAM revocation, expired JWT, unavailable audit and late-response teardown. No session acquisition, installed service change or provider calls.

## Design

Reuse the legacy CDP runner with the canonical mount and existing CSV adapter. Keep credentials on the loopback server and use an explicit local browser executable. Use a temporary profile and download directory.

## TDD plan

Capture the missing runner on base. Run the real browser assertions against the shipped mount and production request handler, then run the normal repository checks. Keep native evidence separate from test doubles and installed acceptance.

## Delivery

Publish exact-head browser evidence and obtain independent approval and hosted checks. Verify #701 inheritance and dependencies before closure. Reverting this test does not affect the operation of the application.
