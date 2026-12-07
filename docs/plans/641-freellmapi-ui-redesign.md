# Implementation Plan: FreeLLMAPI-Informed Management UI/UX Redesign (`#641` / `THE-21`)

## Issue and problem

- Issue: `#641` (Linear `THE-21`, parent `THE-10`, coordinator item 352, Designer item 353).
- Problem and affected users: Operators and administrators using OpenGranter's browser management console (`src/management/*`) and isolated read-only preview (`scripts/preview-management-catalog.ts` and `41088` `/` & `/panel`) currently face a fragmented interface:
  1. `scripts/preview-management-catalog.ts` mounts only a 3-model synthetic catalog with inline `<style>` (`style-src 'self' 'unsafe-inline'`), disconnected from production `/management/app.css` and `operations-app.ts`.
  2. `src/management/operations-app.ts` renders a bare 4-button strip (`History`, `Proxy tokens`, `Account`, `Routing configuration`), omits the authorized Model Catalog (`mountSsoManagementCatalog`), and unconditionally auto-loads `History` (`/management/v1/usage`), locking out principals without `usage:Read*` before they can reach other screens.
  3. `/management/app.css` (`src/management/browser-http.ts`) styles only `.og-cfg-*` and 8 `.og-ops-*` rules. `history-app.ts`, `token-management-panel.ts`, `token-issue-panel.ts`, `token-revoke-panel.ts`, `current-principal-panel.ts`, `catalog-view.ts`, `model-detail-view.ts`, and `boundary-view.ts` have almost zero CSS classes, causing `0px` inline label/input and button collisions across `360/390/1280/1440`, invisible active History `Usage`/`Audit` state, nested `<main>` landmarks inside `<main id="app">`, and duplicate `<h1>` headings.
- Current behavior and evidence: Stage 1 audited all 38 files in `src/management/`, relevant `scripts/`, real `main` (`bfe14a84991b1abf4b66b0549c6d3550eb7523a6`) HTTP routes, 48 real headless Chrome BEFORE captures across `360×800`, `390×844`, `1280×800`, and `1440×900`, and Infra Engineer's sanitized LXC125 FreeLLMAPI reference bundle.

## Scope and expected behavior

- In scope:
  1. **CSP-strict FreeLLMAPI-informed design system in `src/management/browser-http.ts` (`/management/app.css`)**: neutral monochrome OKLCH-derived palette (`--og-bg`, `--og-card`, `--og-muted`, `--og-fg`, `--og-border`, semantic info/success/warn/danger/direct/router ramps, WCAG 2.2 AA ≥ 4.5:1 contrast), `tabular-nums`, radius ladder, sticky topbar + mobile `44px` wrappable nav, `PageHeader`, `SegmentedControl`, KPI strips, dashed `EmptyState`, responsive filter grids, dense scannable tables/cards, badges, banners, two-column token cards + dark one-time secret reveal box, centered fail-closed boundary card, and pure-CSS token harmonization of `.og-cfg-*`.
  2. **Unified administration shell (`src/management/operations-app.ts`)**: sticky minimalist topbar (`OpenGranter` dot + wordmark + clean navigation across `Overview`, `Models`, `History`, `Proxy tokens`, `Account`, `Routing configuration`), integrated `mountSsoManagementCatalog` (`Models` tab), optional honest `Overview` initial view & read-only preview guardrail strip (preserving full backwards compatibility for existing 3-argument callers/tests while enabling `Overview` as the default landing in the unified redesigned entry/preview), single `<main>` and single `<h1>` per page.
  3. **Upgraded semantic presentation across management panels**: `boundary-view.ts`, `catalog-view.ts`, `model-detail-view.ts`, `history-app.ts`, `usage-page-summary.ts`, `usage-record-view.ts`, `audit-record-view.ts`, `token-management-panel.ts`, `token-issue-panel.ts`, `token-revoke-panel.ts`, and `current-principal-panel.ts`.
  4. **CSP-strict read-only isolated preview entry (`scripts/preview-management.ts`)**: mounts the unified redesigned `operations-app` (`Overview`, `Models`, `Routing configuration`, `Proxy tokens`, `History`, `Account`) over synthetic local fixtures using real `createManagementBrowserServer` (`style-src 'self'`, zero inline styles), unmistakable `PREVIEW · SAMPLE DATA · INFERENCE DISABLED` banner, and `405` rejection on all writes/inference. Preserves `scripts/preview-management-catalog.ts` and its tests intact.
  5. **Unit/DOM regression tests + real-browser `360/390/1280/1440` verification** (`docs/verification/641-freellmapi-ui-redesign/README.md` + committed PNGs under `test/fixtures/freellmapi-ui-redesign/`).
- Out of scope (strict non-touch boundaries & parented follow-up issues):
  - Zero edits to `src/configuration/*`, `src/gateway/*`, `src/providers/*` (LLM Master item 348 / PR #1042), `src/usage/*` (Backend item 349 / PR #1043), `src/audit/*`, `src/identity/*`, `src/policy/*`, `src/routing/*`, `src/storage/*`, `src/streaming/*`.
  - Zero edits to `src/management/owned-configuration-panel.ts`, `src/management/owned-configuration-registration.ts`, `docs/contracts/owned-configuration-viewer.md`, or `test/owned-configuration-browser-fixture.ts` while open PR #1039 exists (harmonized purely via `/management/app.css`).
  - Zero edits to shared `docs/PRD.md`, `docs/acceptance.md`, `docs/architecture.md`, or `CONTEXT.md`.
  - Zero third-party FreeLLMAPI files committed; zero duplicate preview deployments or shared infra/bootstrap/network changes (Infra owns `192.168.0.199:41088` refresh).
- User-visible behavior and API or data contract:
  - Wired strictly to existing `main` HTTP endpoints: `GET/HEAD /management`, `/management/`, `/management/app.js`, `/management/app.css`, `GET /management/v1/{me,principal,models,models/:alias,usage,audit}`, `POST /management/v1/proxy-tokens`, `POST /management/v1/proxy-tokens/revoke`, and separately mounted `POST /management/v1/routing-configurations/{read,create,publish}`.
  - Zero guessed `/auth/*` login/logout/cookie/CSRF routes (`THE-56` remains unimplemented/unapproved).
  - Zero fake live metrics, fake health/readiness, fake budgets, or single `"Ready"` badges; `null` (`Unknown`), `""` (`Empty`), and absent (`Not published`) remain distinct; `Runtime readiness: unknown` and `Not activated` remain explicit.
- Permission, secret, usage, and audit effects:
  - Preserves exact CSP (`default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`), zero inline styles, caller-owned RFC9068 authorized request ports, Default Deny, mandatory audit, ephemeral one-time bearer reveal, `pagehide` teardown, and fail-closed `401`/`403` wipe (zero private controls retained).
  - In `Overview`, each summary card handles `403` / `503` / unmounted routing independently so a missing permission on one surface never breaks access to other authorized tabs (while `401` immediately triggers fail-closed unauthenticated wipe, and navigating into an unauthorized tab still enforces full terminal `403` fail-closed boundary!).

## Design

- Visual-idiom attribution (read-only inspiration, zero third-party code copied):
  - Sticky minimalist topbar (`max-w-6xl` centered layout, bottom-underlined active nav links), neutral monochrome OKLCH-derived token palette, `PageHeader` with bottom hairline divider, dashed `EmptyState` cards, `tabular-nums`, and dense scannable tables with honest dashed `"Unknown"` tracks are adapted from FreeLLMAPI (`github.com/tashfeenahmed/freellmapi`, commit `cd65d6485788dfc7828f06c1147cdea207b28322`, MIT License, Copyright (c) 2026 Tashfeen Ahmed). All CSS and TypeScript in OpenGranter are original, zero-dependency, CSP-strict implementations.
- Proposed flow and affected components:
  - `src/management/browser-http.ts`: expanded static `/management/app.css` with tokens, responsive breakpoints (`360/390/768/1024/1280/1440`), and harmonized `.og-cfg-*` styling.
  - `src/management/operations-app.ts`: sticky topbar shell (`<header class="og-topbar">` + `<nav class="og-ops-nav">`), `Overview` & `Models` tabs added alongside `History`, `Proxy tokens`, `Account`, `Routing configuration`, optional 4th `options` argument (`initialView`, `preview`), single `<h1>` coordination.
  - `src/management/boundary-view.ts`: styled fail-closed `.og-boundary-card` using `<section>` when mounted inside `<main>` (zero nested `<main>`) and `<main>` when mounted standalone (preserving existing component tests).
  - `src/management/catalog-view.ts` & `src/management/model-detail-view.ts`: `<section class="og-page-section">`, `PageHeader`, responsive filter card, scannable model list/cards preserving `null`/`""`/absent distinction and honest `Unknown` live-health disclosure.
  - `src/management/history-app.ts`, `usage-page-summary.ts`, `usage-record-view.ts`, `audit-record-view.ts`: `<section class="og-page-section">`, `PageHeader` with styled `Usage`/`Audit` `SegmentedControl`, responsive filter grid, 4-tile `tabular-nums` current-page summary card preserving exact cost/coverage copy, scannable record cards with semantic badges and `<details>`.
  - `src/management/token-management-panel.ts`, `token-issue-panel.ts`, `token-revoke-panel.ts`: `PageHeader`, `Token Secrecy & Lifetime Caps` info banner (30d human / 90d service caps; active token list pending API), 2-column Issue & Revoke cards, separated Cancel/Confirm actions, dark monospace one-time reveal box.
  - `src/management/current-principal-panel.ts`: `PageHeader`, crisp Identity card, explicit IAM scope notice, spaced quick handoffs.
  - `scripts/preview-management.ts`: CSP-strict loopback read-only synthetic preview server (`405` on all non-GET/HEAD writes and inference paths) + clean Infra Engineer `41088` refresh handoff contract.
- Alternatives considered and reason for the choice:
  - *Dark persistent left sidebar vs. FreeLLMAPI minimalist sticky topbar*: Chose the sticky topbar + `max-w-6xl` centered container because it directly matches FreeLLMAPI's actual `App.tsx` shell, maximizes horizontal space for dense model/routing/history tables on `1280×800`, and collapses cleanly to 44px wrappable mobile pills on `360×800` without off-canvas drawer complexity or JS focus-trap regressions.
  - *Editing `owned-configuration-panel.ts` directly vs. CSS-only `.og-cfg-*` token harmonization*: Chose CSS-only harmonization to guarantee zero merge conflicts with open PR #1039 (`feat/641-configuration-copy-draft`).
- Open decisions and parented follow-up issues (under `THE-21` / `#641`):
  1. **Proxy Token Inventory Listing UI** — blocked on backend `GET /management/v1/proxy-tokens` contract.
  2. **Routing Configuration Composition in Operations Gateway & Post-PR #1039 Copy-Draft Polish** — blocked on PR #1039 merge and backend composition of `/management/v1/routing-configurations/*`.
  3. **Aggregated Usage Analytics, Budgets & Reservation Controls UI** — blocked on Backend item 349 / PR #1043 and explicit summary/budget API contracts.
  4. **Multi-Provider Migration State & Runtime Health Surface** — blocked on LLM Master PR #1042 merge and ADR 0009 runtime health/activation contracts (preserving distinct `source-enabled inventory`, `imported / inactive`, `unsupported`, `contract-matched`, `offline-tested`, `operationally-approved`, and `live-accepted` states).
  5. **Browser OIDC BFF Login/Logout & IAM Policy Management UI** — blocked on approved `THE-56` session/BFF and policy-CRUD contracts.

## TDD plan

- First behavior-focused test or contract case and expected red result:
  - Add `test/management-ui-redesign.test.ts` asserting:
    1. `/management/app.css` includes monochrome OKLCH-derived design tokens (`--og-bg`, `--og-card`, `--og-fg`), sticky topbar (`.og-topbar`), `PageHeader` (`.og-page-header`), `SegmentedControl` (`.og-segmented`), KPI strip (`.og-kpi-grid`), dashed `EmptyState` (`.og-empty-card`), and boundary card (`.og-boundary-card`) with strict CSP and zero `@import`/`url(`.
    2. `mountManagementOperations` exposes `Overview` and `Models` tabs alongside `History`, `Proxy tokens`, `Account`, `Routing configuration`, supports `initialView: 'overview'` with per-card `403`/`503` resilience (without locking out other authorized tabs) while `401` still fails closed, mounts `Models` via `/management/v1/models` with null/empty/absent truthfulness, and renders zero inline styles and zero nested `<main>`.
    3. `mountManagementBoundaryView` avoids nested `<main>` when mounted inside a `<main>` ancestor while preserving `<main>` when mounted standalone.
    4. `scripts/preview-management.ts` serves the unified redesigned shell under strict `style-src 'self'` CSP with `PREVIEW · SAMPLE DATA · INFERENCE DISABLED`, synthetic reads, and `405` on all write/inference routes.
  - Expected red failure: missing CSS token/component classes, missing `Overview`/`Models` tabs and 4th `options` parameter on `mountManagementOperations`, nested `<main>` inside `boundary-view`/`history-app`/`catalog-view`, and missing `scripts/preview-management.ts`.
- Additional success, denial, failure, and edge cases:
  - Verify all existing management tests pass unchanged (`management-operations-app`, `management-operations-session`, `management-account-operations`, `management-history-*`, `management-token-*`, `management-catalog-*`, `management-boundary-*`, `management-browser-http`, `owned-configuration-*`).
- Smallest implementation expected to make the tests pass:
  - Update `/management/app.css`, `operations-app.ts`, `boundary-view.ts`, `catalog-view.ts`, `model-detail-view.ts`, `history-app.ts`, `usage-page-summary.ts`, `usage-record-view.ts`, `audit-record-view.ts`, `token-management-panel.ts`, `token-issue-panel.ts`, `token-revoke-panel.ts`, `current-principal-panel.ts`, and add `scripts/preview-management.ts`.
- Refactoring and full-check commands:
  - Run `TMPDIR=/private/tmp npm run check` (typecheck, Biome lint, all unit/integration tests, `python3 scripts/check.py`, and OpenRouter schema checks).

## Delivery

- Implementation steps:
  1. Write plan (`docs/plans/641-freellmapi-ui-redesign.md`) and failing tests (`test/management-ui-redesign.test.ts`); run and confirm red.
  2. Implement CSP-strict `/management/app.css` tokens and `.og-cfg-*` harmonization in `src/management/browser-http.ts`.
  3. Upgrade `operations-app.ts`, `boundary-view.ts`, `catalog-view.ts`, `model-detail-view.ts`, `history-app.ts`, `usage-page-summary.ts`, `usage-record-view.ts`, `audit-record-view.ts`, `token-management-panel.ts`, `token-issue-panel.ts`, `token-revoke-panel.ts`, `current-principal-panel.ts`, and add `scripts/preview-management.ts`.
  4. Run full `TMPDIR=/private/tmp npm run check` until 100% green.
  5. Capture real headless Chrome `360/390/1280/1440` AFTER verification screenshots and telemetry against actual `createManagementBrowserServer` + `mountManagementOperations`; commit `docs/verification/641-freellmapi-ui-redesign/README.md` and PNGs under `test/fixtures/freellmapi-ui-redesign/`.
  6. Compute built bundle SHA-256 hashes for Infra Engineer `41088` handoff, push branch, open PR requesting `sjungwon03-ai`, and monitor GitHub Actions CI until all checks pass.
- Risks and rollback or recovery:
  - Risk: CSS/DOM updates could affect focus restoration or existing DOM-fixture tests. Mitigation: preserve `<label>` direct `<input>` child ordering, `aria-pressed`, exact copy assertions, and run full test suite + real Chrome telemetry.
  - Rollback: Pure presentation/UI branch with zero schema, migration, backend, or infra changes; reverting the PR cleanly restores prior `/management/app.css` and panels.
- Verification evidence to include in the pull request:
  - Red/green test output, full `TMPDIR=/private/tmp npm run check` counts, real-browser `360/390/1280/1440` BEFORE vs. AFTER telemetry table and PNG links, zero conflict confirmation, and Infra `41088` handoff details (build command, read-only `405` proof, CSP header, SHA-256 digests).
