# Owned configuration UI responsive, usability, and accessibility verification

## Scope & Verification Context

- Issue / Ticket: GitHub `#641` / Linear `THE-21` (follow-up bounded UI, responsive, usability, and accessibility fixes on post-PR #1025 `main` `7b9b59a683c9cda04ed52617195f95669d5a1bed`).
- Branch: `fix/641-owned-configuration-ui-a11y`.
- Baseline reference: PR #1025 visual & responsive review (`3e0692e9ae7f802cdc232036063dbc6fbbe78694`, 41 captures across `1440×900`, `1280×800`, `390×844`, and `360×800`).
- Verification engine: Real headless Google Chrome driven over Chrome DevTools Protocol (`Emulation.setDeviceMetricsOverride` & `Input.dispatchKeyEvent`), rendering verbatim `mountOwnedConfigurationPanel` (`src/management/owned-configuration-panel.ts`) and `mountManagementOperations` (`src/management/operations-app.ts`) served through the actual `createManagementBrowserServer` (`src/management/browser-http.ts`) with exact production CSP headers (`default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`) and exact `/management/app.css`.
- Verification notice: All captures use **synthetic local mock fixtures only**. Nothing in this report establishes live SSO authentication, live PostgreSQL persistence, live IAM or audit enforcement, live upstream provider calls, gateway activation, runtime readiness, or live assistive-technology (screen-reader) certification.

## Before vs. After Telemetry Summary (42 Captures across 360 / 390 / 1280 / 1440)

| Metric / Audit Check | PR #1025 Baseline | After Fix | Status |
| --- | --- | --- | --- |
| Mobile long-ID reflow (`360px` / `390px`) | `818 / 360` (+458px), `818 / 390` (+428px) | `360 / 360` (+0px), `390 / 390` (+0px) | Fixed (0 / 42 overflow) |
| Minimum interactive target height (mobile `360px` / `390px`) | `21px` (fails WCAG 2.2 SC 2.5.8) | `44px` | Fixed |
| Minimum interactive target height (desktop `1280px` / `1440px`) | `21px` (fails WCAG 2.2 SC 2.5.8) | `36.8px` | Fixed |
| Minimum gap between adjacent controls | `0px` (flush touch on Cancel/Confirm & nav) | `8px` (nav), `12px` (panel/mobile confirm), `500px+` (desktop confirm) | Fixed |
| Minimum text/control contrast ratio | `18.26:1` (unstyled native) | `7.24:1` (all badges, banners, buttons, text >= WCAG AA `4.5:1`) | Verified |
| Publish vs. rollback vs. initial distinction | Identical static heading/CTA; no rollback warning | Distinct Initial, Forward, and Rollback labels + amber warning callout | Fixed |
| Inspected target payload during confirmation | Wiped (`root.replaceChildren`) | Compact secret-free providers, routes, ordered candidates, consent, provenance retained | Fixed |
| Same-revision no-op handling (`selected === current`) | Offered review button (`true`) | Review button omitted (`false`) + `Revision 2 is currently published.` | Fixed |
| Passive initial mount focus | Stole focus onto `p[role="status"]` | `body` (no focus theft) | Fixed |
| `Enter` in revision input submits read | `false` | `true` (CSP-safe `keydown` + `preventDefault()`) | Fixed |
| `Escape` cancels confirmation without mutation | `false` | `true` (0 publish requests) | Fixed |
| Cancel restores focus to review trigger button | `false` (moved to `p[role="status"]`) | `true` (`button: Review rollback to revision 1`) | Fixed |
| Nested live regions (`aria-live` ancestor) | Present (`<main id="app" aria-live="polite">`) | `0` nested live regions across all 42 captures | Fixed |
| Loading state UX | Wiped all controls (`controls: 0`) | Disabled controls preserved (`aria-busy="true"`, `controls: 3`) | Fixed |
| Publication summary across `400` / `404` revision reads | Erased | Preserved (`Published revision: 2. Publication generation: 7.`) | Fixed |
| Client validation a11y (`0`) | Cleared text, no `aria-invalid` / `aria-describedby` | `aria-invalid="true"`, linked `aria-describedby`, retains numeric typo only | Fixed |
| Heading hierarchy | Flattened `h2 -> h3, h3, h3` | Nested `h2 -> h3 -> h4` | Fixed |
| Direct-provider candidate copy | `"provider slug direct."` | `"routing: direct (no OpenRouter slug)"` | Fixed |
| Inline `style` attributes | `0` | `0` across all 42 captures | Preserved |
| CSP violations under real `browser-http` headers | N/A | `0` across all 42 captures | Verified |
| Credential reference / raw diagnostic leaks | `false` | `false` across all 42 captures | Preserved |

## Committed After-Fix Visual Captures

PNG captures are stored under `test/fixtures/owned-configuration-ui-a11y/` (outside `docs/` so the UTF-8 planning/secret scanner in `scripts/check.py` inspects text documentation cleanly):

- Empty initial (no published revision): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/empty-initial--1440x900.png), [360×800](../../../test/fixtures/owned-configuration-ui-a11y/empty-initial--360x800.png)
- Loading (in-flight read with disabled controls): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/loading--390x844.png)
- Saved populated (direct + OpenRouter, rollback CTA): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/saved-populated--1440x900.png), [1280×800](../../../test/fixtures/owned-configuration-ui-a11y/saved-populated--1280x800.png), [390×844](../../../test/fixtures/owned-configuration-ui-a11y/saved-populated--390x844.png), [360×800](../../../test/fixtures/owned-configuration-ui-a11y/saved-populated--360x800.png)
- Saved same-revision safe no-op (rev 2 === published rev 2): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/saved-same-revision-noop--390x844.png)
- Long-ID & long-origin stress test (0px overflow): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/saved-long-ids--390x844.png), [360×800](../../../test/fixtures/owned-configuration-ui-a11y/saved-long-ids--360x800.png)
- Forward publication confirmation (rev 3 over rev 2, retained summary): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/confirm-forward--1440x900.png), [390×844](../../../test/fixtures/owned-configuration-ui-a11y/confirm-forward--390x844.png)
- Rollback confirmation (rev 1 over rev 2, amber rollback warning + retained summary): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/confirm-rollback--1440x900.png), [390×844](../../../test/fixtures/owned-configuration-ui-a11y/confirm-rollback--390x844.png), [360×800](../../../test/fixtures/owned-configuration-ui-a11y/confirm-rollback--360x800.png)
- Publish acknowledged (rev 3, gen 8): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/publish-acknowledged--1440x900.png)
- Client validation error (`0`, `aria-invalid`, retained numeric typo): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/error-validation-client--390x844.png)
- Stale CAS conflict (`409`, cleared authority, no review trigger): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/stale-cas-conflict-409--390x844.png)
- Permission denied lockout (`403`, 0 controls, cleared data): [390×844](../../../test/fixtures/owned-configuration-ui-a11y/denied-403--390x844.png)
- Mounted in `operations-app` shell (active nav styling & mobile wrap): [1440×900](../../../test/fixtures/owned-configuration-ui-a11y/operations-shell-routing--1440x900.png), [360×800](../../../test/fixtures/owned-configuration-ui-a11y/operations-shell-routing--360x800.png)

## Full 42-Capture Telemetry Matrix

| State | Viewport | `scrollWidth / clientWidth` | Overflow | Controls (`min h`, `min gap`) | Min Text Contrast | Active Element | Nested Live | CSP | Secret Leak |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `empty-initial` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `9.52:1` | `body` | 0 | 0 | No |
| `empty-initial` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `9.52:1` | `body` | 0 | 0 | No |
| `empty-initial` | `360×800` | `360 / 360` | No | 3 (`44px`, `12px`) | `9.52:1` | `body` | 0 | 0 | No |
| `loading` | `1440×900` | `1440 / 1440` | No | 3 disabled (`36.8px`, `12px`) | `8.40:1` | `body` | 0 | 0 | No |
| `loading` | `390×844` | `390 / 390` | No | 3 disabled (`44px`, `12px`) | `8.40:1` | `body` | 0 | 0 | No |
| `saved-populated` | `1440×900` | `1440 / 1440` | No | 4 (`36.8px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-populated` | `1280×800` | `1280 / 1280` | No | 4 (`36.8px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-populated` | `390×844` | `390 / 390` | No | 4 (`44px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-populated` | `360×800` | `360 / 360` | No | 4 (`44px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-same-revision-noop` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-same-revision-noop` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-long-ids` | `1440×900` | `1440 / 1440` | No | 4 (`36.8px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-long-ids` | `1280×800` | `1280 / 1280` | No | 4 (`36.8px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-long-ids` | `390×844` | `390 / 390` | No | 4 (`44px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `saved-long-ids` | `360×800` | `360 / 360` | No | 4 (`44px`, `12px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `confirm-initial` | `1440×900` | `1440 / 1440` | No | 2 (`36.8px`, `549.6px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-initial` | `390×844` | `390 / 390` | No | 2 (`44px`, `12px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-forward` | `1440×900` | `1440 / 1440` | No | 2 (`36.8px`, `500.4px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-forward` | `1280×800` | `1280 / 1280` | No | 2 (`36.8px`, `500.4px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-forward` | `390×844` | `390 / 390` | No | 2 (`44px`, `12px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-forward` | `360×800` | `360 / 360` | No | 2 (`44px`, `12px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-rollback` | `1440×900` | `1440 / 1440` | No | 2 (`36.8px`, `547.6px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-rollback` | `390×844` | `390 / 390` | No | 2 (`44px`, `12px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `confirm-rollback` | `360×800` | `360 / 360` | No | 2 (`44px`, `12px`) | `7.24:1` | `h2` | 0 | 0 | No |
| `publish-acknowledged` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `9.52:1` | `p[role=status]` | 0 | 0 | No |
| `publish-acknowledged` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `9.52:1` | `p[role=status]` | 0 | 0 | No |
| `error-validation-client` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `8.31:1` | `p[role=alert]` | 0 | 0 | No |
| `error-validation-client` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `8.31:1` | `p[role=alert]` | 0 | 0 | No |
| `error-missing-404` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `error-missing-404` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `stale-cas-conflict-409` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `stale-cas-conflict-409` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `uncertain-publish-503` | `1440×900` | `1440 / 1440` | No | 3 (`36.8px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `uncertain-publish-503` | `390×844` | `390 / 390` | No | 3 (`44px`, `12px`) | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `denied-403` | `1440×900` | `1440 / 1440` | No | 0 | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `denied-403` | `390×844` | `390 / 390` | No | 0 | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `session-expired-401` | `1440×900` | `1440 / 1440` | No | 0 | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `session-expired-401` | `390×844` | `390 / 390` | No | 0 | `9.16:1` | `p[role=alert]` | 0 | 0 | No |
| `operations-shell-routing` | `1440×900` | `1440 / 1440` | No | 8 (`36.8px`, `8px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `operations-shell-routing` | `1280×800` | `1280 / 1280` | No | 8 (`36.8px`, `8px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `operations-shell-routing` | `390×844` | `390 / 390` | No | 8 (`44px`, `8px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
| `operations-shell-routing` | `360×800` | `360 / 360` | No | 8 (`44px`, `8px`) | `7.24:1` | `p[role=status]` | 0 | 0 | No |
