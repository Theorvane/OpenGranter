# Preserve the canonical Audit heading

## Issue and problem

Issue #867 and legacy PR #869. Current History has an Audit tab, but the shared management boundary drops its heading when the selected Audit view is blocked.

## Scope and expected behavior

Display the selected Audit heading during loading, temporary failure, denial, sign-out or expiry. Render only fixed status and guidance when the trusted authority ends. Do not restore private rows, filters, actions, or the selected view into a new authority epoch. Keep Account and other boundary headings intact.

## Design

Read the active History view just before existing cleanup. Pass the fixed Audit title into the existing boundary renderer. Use the trusted Operations mount and session authorities without changing their checks, transport, or teardown.

## TDD plan

Verify mounted Audit loading, unavailable, 401, 403 and timer expiry. Check that controls are removed at terminal transitions and a replacement grant begins with the normal History view. Run focused History and Operations session tests and the full repository check.

## Delivery

Publish the canonical implementation for a separate exact-head independent review and required CI. Keep legacy #869 separate until its disposition is authorized.
