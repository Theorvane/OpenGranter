# Clarify provenance and billing in history details

## Issue and problem

- Issue: [#642](https://github.com/Theorvane/OpenGranter/issues/642) and [THE-12](https://linear.app/theorvane/issue/THE-12/triage-and-consolidate-existing-opengranter-pull-requests-and-issues)
- PR #1121 consolidated the selected disclosure policy from #914 and #915. The remaining legacy guidance explains what a recorded upstream target and a possibly billed attempt establish.

## Scope and expected behavior

- Usage identifies one recorded attempt and labels its upstream model as the recorded target. Both panels explain that a recorded target does not confirm which model served the request.
- Audit explains the billing warning when a projected event marks an attempt as possibly billed. Keep false and Unknown distinct, along with the established field allowlist.
- Preserve history authorization, retention, JSON/CSV contracts, and dedicated service placement.

## Design

- Use text already rendered from the existing safe projections. Scope Audit guidance to rows with the corresponding evidence.
- Update the [Usage](../../contracts/management-usage-record-details.md) and [Audit](../../contracts/management-audit-record-details.md) contracts, [PRD](../PRD.md), [architecture](../architecture.md), and [acceptance](../acceptance.md).

## TDD plan

- Extend the current renderer tests with a recorded Usage attempt and an Audit attempt that has a target and a possibly-billed flag. Before the change, the label and guidance assertions fail.
- Verify that unrelated and false Audit cases omit the warning, and retain exact costs, privacy, lifecycle, and signed loopback HTTP coverage.

## Delivery

- Run the focused regressions and the full repository check. Verify legacy behavior and dependencies before closure, and preserve both original branches. Reverting the small renderer change restores the previous display.
