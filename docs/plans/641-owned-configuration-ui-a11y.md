# Owned configuration UI responsive, usability, and accessibility fixes

## Issue and problem

- Issue: [#641](https://github.com/Theorvane/OpenGranter/issues/641), [THE-21](https://linear.app/theorvane/issue/THE-21).
- Real-browser visual, responsive, usability, and accessibility review of PR #1025 (`7b9b59a683c9cda04ed52617195f95669d5a1bed`) across `1440×900`, `1280×800`, `390×844`, and `360×800` identified 12 concrete UI findings (3 P1, 4 P2, 5 P3) in the owned configuration management panel and shell presentation:
  1. Schema-valid non-breaking IDs (up to 256 chars) and origins (up to 2048 chars) overflow mobile viewports (`818px` `scrollWidth` at `390px`/`360px`).
  2. Confirmation makes no visual or copy distinction between initial publish, forward publish, and rollback, hides the target revision payload during confirmation, and offers a no-op publish review when the inspected revision is already published.
  3. All interactive controls render at `21px` height with `0px` adjacent spacing, failing WCAG 2.2 SC 2.5.8 target size and mobile touch ergonomics.
  4. Flat unstyled prose obscures errors, alerts, status, and route candidates; controls sit at the bottom with detached mobile labels; keyboard/focus behavior lacks `Enter` lookup submit, `Escape` confirmation cancel, focus restore on cancel, non-stealing initial mount, and non-nested live regions; loading and `400`/`404` reads wipe controls and known publication metadata.
  5. Heading levels flatten child sections, active shell navigation lacks visual state, persistent boilerplate pushes live data down on mobile, client validation omits `aria-invalid`/`aria-describedby` and clears numeric typos, and direct-provider candidates display `"provider slug direct"`.

## Scope and expected behavior

- In scope:
  - CSP-compliant public presentation CSS in `/management/app.css` (`src/management/browser-http.ts`) with zero inline `style` attributes and zero `@import`/`url(`.
  - Bounded layout, transition classification, retained secret-free confirmation summary, keyboard/focus handling, live-region hygiene, loading/state preservation, heading hierarchy, validation a11y, and direct-provider phrasing in `src/management/owned-configuration-panel.ts`, `src/management/operations-app.ts`, `src/management/browser-http.ts`, and `CatalogElement` event typing in `src/management/catalog-view.ts`.
  - Regression unit tests and real-browser `360`/`390`/`1280`/`1440` visual verification report under `docs/verification/641-owned-configuration-ui-a11y/README.md`.
- Out of scope:
  - Backend configuration APIs, schemas, storage, or approved-configuration discovery (`src/configuration/*` untouched to avoid conflict with parallel discovery work).
  - Gateway activation, live inference, live authentication wiring, or production deployment composition.
- User-visible behavior and contract:
  - Reflows valid long IDs/origins cleanly without horizontal overflow (`scrollWidth <= clientWidth`) at `360px`, `390px`, `1280px`, and `1440px`.
  - Explicitly distinguishes initial publication, forward publication, rollback (with high-contrast warning), and already-published no-op (omits publish review action with explicit status text).
  - Retains a compact, secret-free summary of target providers, routes, ordered candidates, consent, and provenance inside confirmation.
  - Enforces accessible touch/pointer target heights (`>= 44px` mobile, `>= 36px` desktop), `1rem` input font size, spatial control separation, WCAG AA contrast (`>= 4.5:1`), `Enter` revision lookup submit, `Escape` confirmation cancel, non-stealing initial mount focus, focus restoration on cancel, and non-nested live regions.
  - Keeps controls rendered in `disabled` state while busy, preserves known publication pointer across `400`/`404` revision lookup failures, and displays structured post-publish acknowledgement while still requiring explicit refresh before another mutation.
- Permission, secret, usage, and audit effects:
  - Preserves all CAS, server IAM, fail-closed `401`/`403` clearing/lockout, non-retrying `409`/`503`, zero-credential-reference projection, strict CSP (`style-src 'self'`, `form-action 'none'`, `script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`), and `Runtime readiness: unknown` non-claim invariants.
  - Non-numeric client validation input is cleared rather than retained; numeric typo drafts are cleared on lock, confirmation, successful load, or disposal.

## Design

- Affected components:
  - `src/management/browser-http.ts`: move `aria-live="polite"` from `<main id="app">` to the initial loading `<p role="status">` so mounted panel live regions are never nested; expand static `/management/app.css` with restrained responsive layout, wrapping, WCAG AA color/contrast, target-size, and active-nav rules while preserving `.management-model-description`.
  - `src/management/catalog-view.ts`: add optional `readonly key?: string` to `CatalogElement.addEventListener` event parameter for keyboard handlers.
  - `src/management/operations-app.ts`: add semantic `og-ops-*` class hooks for responsive wrapping and active navigation tab styling.
  - `src/management/owned-configuration-panel.ts`: classify publish transitions (`initial`, `forward`, `rollback`, `noop`), retain secret-free revision summary in confirmation, move toolbar to top with stacked `<label>` field wrapper, handle `Enter`/`Escape`/focus cleanly, preserve `current` across `400`/`404` reads and render disabled controls during `pending`, fix `h2 -> h3 -> h4` hierarchy, add `aria-invalid`/`aria-describedby` validation hooks, and clarify direct-provider routing phrasing.
- Alternatives considered:
  - Using `<form>` for `Enter` submission was avoided because the shell enforces `form-action 'none'` in CSP; handling `keydown` `Enter` on `<input>` with `preventDefault()` provides native keyboard submission with zero CSP form-submission risk.
  - Hiding overflow with `overflow-x: hidden` was rejected in favor of true CSS reflow (`min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: break-word;`).
- Open decisions and dependencies:
  - Approved-configuration discovery, first registration, revision listing, configuration editing, import creation, and runtime readiness APIs remain outside this UI fix and tracked separately ([THE-38](https://linear.app/theorvane/issue/THE-38)).
- Contracts:
  - Updated [owned configuration viewer contract](../contracts/owned-configuration-viewer.md).
  - Unchanged backend [owned route configuration contract](../contracts/owned-route-configuration.md) and [acceptance criteria](../acceptance.md).

## TDD plan

- First behavior-focused tests to add and run RED before implementation:
  - Transition classification: initial publish (`current.revision === null`), forward publish (`selected > current`), rollback (`selected < current`, with rollback warning and label), and safe no-op (`selected === current`, omits publish review trigger with explicit status copy).
  - Confirmation view retains secret-free summary of providers, routes, ordered candidates, consent, and provenance without leaking `credentialRef`.
  - Keyboard & focus regressions: `Enter` submits revision lookup, `Escape` cancels confirmation without mutation and restores focus to review trigger, passive initial mount does not steal focus onto `role="status"`, and `browser-http` shell does not nest live regions under `<main id="app">`.
  - Loading & error preservation: pending read renders disabled controls (`aria-busy="true"`); `400`/`404` revision read errors preserve known `current` publication summary; `401`/`403` still fail closed with zero controls and cleared data; `409`/`503` publish failures still clear stale publication authority and require refresh.
  - Validation a11y (`aria-invalid="true"`, `aria-describedby`, retains numeric typo only, clears non-numeric text), nested heading hierarchy (`h2 -> h3 -> h4`), semantic CSS class hooks with zero inline styles, direct-provider phrasing, and `/management/app.css` responsive/target-size/wrap rules.
- Refactoring and full-check commands:
  - Run targeted tests RED, implement minimal clean changes, run targeted tests GREEN, then run `TMPDIR=/private/tmp npm run check` and real headless Chrome `360`/`390`/`1280`/`1440` verification.

## Delivery

- Implementation steps:
  1. Author plan and update viewer contract.
  2. Add failing regression tests in `test/owned-configuration-panel.test.ts` and `test/management-browser-http.test.ts`, confirm RED.
  3. Implement bounded UI, shell, and stylesheet fixes; update affected unit test assertions for explicit transition labels and initial-mount focus; confirm GREEN.
  4. Run full `TMPDIR=/private/tmp npm run check`.
  5. Run headless Chrome `360`/`390`/`1280`/`1440` telemetry and capture before/after verification artifacts under `docs/verification/641-owned-configuration-ui-a11y/README.md`.
- Risks and rollback:
  - Rollback is reverting the UI/stylesheet commit; zero persistence, schema, or API changes are involved.
  - Remaining risks: synthetic local mock verification does not substitute for live SSO/IAM/DB integration or assistive-technology screen-reader certification.
- Verification evidence:
  - RED: Added 7 new regression tests across `test/owned-configuration-panel.test.ts`, `test/management-browser-http.test.ts`, and `test/management-operations-app.test.ts` on Node 22; all 7 failed for their expected reasons (nested `aria-live` on `<main id="app">`, missing `og-ops-*` hooks, missing initial/forward/rollback/no-op classification, missing retained confirmation summary, passive focus theft on initial mount, wiped controls during loading, and missing `aria-invalid`/`aria-describedby`).
  - GREEN: After bounded updates to `src/management/owned-configuration-panel.ts`, `src/management/operations-app.ts`, `src/management/browser-http.ts`, and `src/management/catalog-view.ts`, all 71 targeted cases across `test/owned-configuration-panel.test.ts`, `test/owned-configuration.test.ts`, `test/management-browser-http.test.ts`, and `test/management-operations-app.test.ts` passed alongside `npm run typecheck`, `npm run lint`, and `python3 scripts/check.py`.
  - Full repository gate: `PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp npm run check` passed cleanly (`typecheck`, `lint`, `10,872` tests: `10,868` passed, `4` conditional skips, `0` failures/cancellations in `177.8s`, `scripts/check.py`, and all 6 pinned OpenRouter schemas).
  - Real-browser visual & telemetry verification: [verification report](../verification/641-owned-configuration-ui-a11y/README.md) (42 captures across `1440×900`, `1280×800`, `390×844`, and `360×800` using real headless Chrome and `createManagementBrowserServer` CSP headers; 0 horizontal overflows, 44px mobile / 36.8px desktop control heights, >=8px gaps, >=7.24:1 contrast, Enter submit, Escape cancel + trigger focus restoration, 0 passive initial focus theft, 0 nested live regions, 0 inline styles, 0 CSP violations, 0 secret leaks). Synthetic local mocks only; no live auth/API/AT certification or runtime readiness claimed.
