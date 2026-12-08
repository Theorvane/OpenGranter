# First-registration rendering verification

Local synthetic responses only; no real authentication, database, provider calls, activation, prompt transmission or runtime acceptance is established. The fixture bundles the actual panel and serves the actual management document, stylesheet and CSP through `createManagementBrowserServer`. Run `node --experimental-strip-types test/owned-configuration-browser-fixture.ts` on Node22, then open the printed local URL with the Orca browser.

Inspected actual Orca browser viewport captures:

- [Desktop candidate editor](../../../test/fixtures/owned-configuration-registration/desktop-candidates.png), 1440×800, scrolled to the route: direct/OpenRouter choices, stable IDs, priorities, disabled Jev, separate consent and save/cancel.
- [Mobile candidate editor](../../../test/fixtures/owned-configuration-registration/mobile-candidates.png), 360×800, scrolled to the route: wrapped names and full-width controls.
- [Mobile priority error](../../../test/fixtures/owned-configuration-registration/mobile-priority-error.png), 360×800: invalid fractional priority blocks save and focuses the linked alert.
- [Saved revision](../../../test/fixtures/owned-configuration-registration/mobile-saved.png), 360×800: saving is acknowledged independently from publication, with runtime readiness unknown.
- [Denied discovery](../../../test/fixtures/owned-configuration-registration/mobile-denied.png), 360×800: 403 clears all private controls/data and focuses the denial.
- [Unconfirmed save](../../../test/fixtures/owned-configuration-registration/mobile-unconfirmed.png), 360×800: fixed failure, erased draft/choices, no save retry control.

Measured `innerWidth / documentElement.scrollWidth` was 360/360 and 1440/1440. Mobile controls had a 44px minimum height. Invalid priority had `aria-invalid=true`, `aria-describedby=og-cfg-registration-status` and focused `role=alert`. Actual Enter activation added an approved route and attempted validation through native buttons. No inline styles or fixture credential reference appeared in the DOM text; browser console contained no entries during these flows.

Visual RED found priority labels accidentally inheriting a 192px flex basis; using the existing metadata column class reduced desktop label heights to about 66px. Full-page stitching and viewport heights beyond the visible surface produced repeated sections in experimental captures; those captures were discarded. Committed candidate/error/saved evidence uses ordinary viewport screenshots; denied and unconfirmed captures fit within one viewport. These are inspected fixture samples, not assistive-technology certification or exhaustive browser acceptance.
