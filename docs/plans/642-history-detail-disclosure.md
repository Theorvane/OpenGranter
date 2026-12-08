# Narrow the signed-in history detail panels

## Issue and problem

- Issue: [#642](https://github.com/Theorvane/OpenGranter/issues/642) and [THE-12](https://linear.app/theorvane/issue/THE-12/triage-and-consolidate-existing-opengranter-pull-requests-and-issues)
- Legacy PRs #914 and #915 proposed narrower detail disclosure. The current workspace displays credential identifiers, policy versions, and the projected Audit details object.

## Scope and expected behavior

- Omit credential identifiers and recorded policy versions from both panels. Render the Audit diagnostic fields named in #915 as individual text values. Preserve the event envelope, Usage price version and cost precision, and existing page lifecycle.
- Keep API and CSV contracts, listener placement, authorization, storage, and mandatory access audit outside this UI change.

## Design

- Use the existing validated projections. Select Audit fields explicitly at render time, retain zero and false, and show Unknown for absent values.
- Update the [Audit](../../contracts/management-audit-record-details.md) and [Usage](../../contracts/management-usage-record-details.md) contracts, [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan

- Exercise the actual history mount with synthetic credential and policy values. Expect the old renderer to expose them and serialize Audit metadata.
- Reuse the signed local HTTP cases for authorized display, isolation, fresh denial and teardown. Run the focused tests and `npm run check`.

## Delivery

- Submit a focused replacement on main. Retain the legacy branches until the replacement and inherited behavior are verified. Revert the focused commit if the display change needs rollback.
