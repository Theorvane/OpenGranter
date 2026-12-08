# Serve scoped history from the dedicated read-only listener

## Issue and problem

- Issue: [#642](https://github.com/Theorvane/OpenGranter/issues/642) and [THE-12](https://linear.app/theorvane/issue/THE-12/triage-and-consolidate-existing-opengranter-pull-requests-and-issues)
- The explicit PostgreSQL SSO management runtime and canonical review runtime both dispatch Usage and Audit. The selected runtime policy keeps these history routes on the canonical read-only review service.

## Scope and expected behavior

- Requests to both history paths on the management listener return 404, including when it serves an optional browser artifact.
- The review listener remains the entry point for signed, scoped JSON and CSV history with fresh IAM and mandatory durable access audit. Preserve management token writes, Account, catalog, and both runtimes' lifecycle.
- Installed activation, deployment configuration, provider calls, data migration, and new authority are outside scope.

## Design

- Remove the two duplicate dispatches and handler construction from the management runtime. Reuse the canonical read-only composition as the sole runtime entry point for history.
- Run history integration fixtures on the owned canonical listener. Keep token-issuance and management routing checks on the management runtime.
- Update the [management runtime contract](../../contracts/sso-management-runtime.md), [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan

- Add a signed loopback test for exact Usage and Audit routes returning no-store 404 on the management runtime with and without assets. The original runtime returns successful history for the authorized fixture.
- Reuse the signed read-only runtime cases for JSON, CSV, fresh policy denial, mandatory audit failure, shell behavior, and SQL shutdown. Run type checking, lint, and the default repository check.

## Delivery

- Submit a focused replacement and verify #865, #874 and #875 inherited changes before closure. Preserve the legacy branches. A revert restores the prior source route placement if needed.
