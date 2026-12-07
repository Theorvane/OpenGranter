# Scoped internal proxy credential metadata

## Issue and problem
[#1111](https://github.com/Theorvane/OpenGranter/issues/1111) replaces the internal inventory/detail slices of #749 and #750. Current main's issue, verification, and revocation store has no redacted read model.

## Scope and expected behavior
Provide principal-scoped exact detail and bounded keyset inventory over migration 002. Return only lifecycle metadata with revoked state ahead of inclusive expiry. Reject malformed requests before SQL and unexpected result rows without exposing driver data. Public routes, UI, IAM integration, audit writers and activation are outside this change.

## Design
Use the existing credential SQL client, one shared row projection and parameterized read-only queries. The internal caller remains responsible for authorization and durable audit before exposing data. See the [metadata contract](../../contracts/proxy-credential-metadata.md), [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan
Carry forward exact-scope, malformed row, keyset, lifecycle and no-write cases from both historical proposals. Verify them against migration 002 in embedded PostgreSQL and run the full repository checks.

## Delivery
Publish a focused replacement and obtain CI and independent approval before merge. Reverting these internal readers needs no migration or data rollback.
