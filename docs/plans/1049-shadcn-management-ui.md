# Implementation Plan: Issue #1049 — React 19, Tailwind CSS v4, and shadcn/ui Management Browser UI

## Issue and problem

- Issue: `#1049` (refs `#641`, `#1044`)
- Problem and affected users: Operators and maintainers extending OpenGranter's management browser UI currently hand-assemble imperative DOM nodes and maintain a monolithic CSS string inside `src/management/browser-http.ts`. Adopting standard **React 19 + Tailwind CSS v4 + shadcn/ui** provides composable, accessible, theme-tokenized admin primitives while preserving OpenGranter's strict CSP and truthful API boundaries.
- Current behavior and evidence: `origin/main` serves a minimal static HTML shell + inline stylesheet string in `src/management/browser-http.ts` and imperative DOM panels (`operations-app.ts`, `catalog-view.ts`, `history-app.ts`, `token-management-panel.ts`, `current-principal-panel.ts`, `owned-configuration-panel.ts`). Zero React/Tailwind/shadcn dependencies exist in `package.json`.

## Scope and expected behavior

- In scope:
  - Record ADR [`docs/adr/0012-shadcn-react-tailwind-management-ui.md`](../adr/0012-shadcn-react-tailwind-management-ui.md) for the frontend stack and strict-CSP trade-off.
  - Add frontend dependencies (`react`, `react-dom`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/cli`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`), `components.json` (standard shadcn/ui New York configuration), and JSX/DOM support in `tsconfig.json`.
  - Extend `src/management/browser-http.ts` with an optional `stylesheet?: string` option on `ManagementBrowserHttpOptions` (defaulting to the existing stylesheet so all existing callers and tests remain unchanged).
  - Build authentic shadcn/ui primitives under `src/management/shadcn/`:
    - `lib/utils.ts` (`cn` via `clsx` + `tailwind-merge`)
    - `styles/globals.css` (shadcn/ui New York OKLCH tokens: `--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, `--radius` + `@import "tailwindcss"` + `@theme inline`)
    - `components/ui/{button,card,badge,input,label,alert,tabs,separator,table}.tsx` (CSP-safe: zero runtime inline `style=""` attributes)
  - Build the complete React + shadcn/ui management console under `src/management/shadcn/`:
    - `App.tsx` (sticky topbar shell with `Overview`, `Models`, `History`, `Proxy tokens`, `Account`, `Routing configuration`, optional read-only preview banner, `401` fail-closed wipe, and `pagehide` teardown)
    - `views/OverviewView.tsx` (independent per-card reads against `GET /management/v1/principal`, `GET /management/v1/models`, `POST /management/v1/routing-configurations/read`, `GET /management/v1/usage?limit=5`, per-card `403`/`503` resilience, zero focus theft, `Runtime readiness: unknown`, `Not activated`, explicit pending-API indicators)
    - `views/ModelsView.tsx` (authorized publication search, modality/parameter filters, list & detail views preserving `null`/`""`/absent distinction and dashed `Live health: unknown`)
    - `views/RoutingView.tsx` (read-only revision/publication inspection via `POST /management/v1/routing-configurations/read`, direct vs. OpenRouter transport badges, explicit `Runtime readiness: unknown`)
    - `views/TokensView.tsx` (issue & revoke cards with `30d` human / `90d` service lifetime cap notices, explicit two-step review/confirm, dark monospace one-time reveal box, screen-switch clearing)
    - `views/HistoryView.tsx` (Usage & Audit segmented tabs, explicit UTC/Unix-ms filters, current-page 4-tile `tabular-nums` estimated vs. reported cost & usage coverage summary, expandable record details, current-page CSV notice)
    - `views/AccountView.tsx` (current principal identity card, explicit permission boundaries, quick handoffs)
    - `views/BoundaryCard.tsx` (centered shadcn Card for `401`/`403`/`503`/loading/empty states, zero nested `<main>`)
  - Add static build helper `scripts/build-management-shadcn.ts` (compiles Tailwind CSS v4 `globals.css` -> static CSS + bundles `src/management/shadcn/main.tsx` via `esbuild` ESM browser bundle; validates browser-only boundary and zero `style=""` / `@import http`) and read-only loopback preview CLI `scripts/preview-management-shadcn.ts` (canonical `PORT`/`HOST` + `--port`/`--host` precedence, strict loopback-only bind, RFC 9110 `405`/`Allow` headers).
  - Add unit, build, CSP, and CLI regression tests (`test/management-shadcn-ui.test.ts`) plus real headless Chrome verification report & screenshots (`docs/verification/1049-shadcn-management-ui/README.md`, `test/fixtures/shadcn-management-ui/*.png`).
- Out of scope:
  - Removing or rewriting existing imperative `src/management/*.ts` modules or PR `#1039` (`owned-configuration-panel.ts`, `owned-configuration-registration.ts`).
  - Backend gateway, IAM, database, SSO `/auth/*`, active proxy-token listing API, budget/spend rollup API, or routing activation changes.
  - Modifying `docs/PRD.md`, `docs/acceptance.md`, `docs/architecture.md`, or `CONTEXT.md`.
- User-visible behavior and API or data contract: Consumes only existing `/management/v1/*` endpoints; never fabricates metrics, activation, readiness, or budgets; fails closed on `401` and isolates per-card `403`/`503` on Overview.
- Permission, secret, usage, and audit effects: Never logs or stores secrets in `localStorage`/`sessionStorage`; clears displayed issued tokens on view switch or `pagehide`; preview refuses all writes, inference (`/v1/*`), CSV exports, and `approved-registry` with HTTP `405` + `Allow`.

## Design

- Proposed flow and affected components:
  - `src/management/browser-http.ts`: optional `stylesheet?: string` parameter (defaulting to the existing fixed CSS string) preserving the exact strict CSP header (`default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`).
  - `src/management/shadcn/**`: React 19 + Tailwind CSS v4 + shadcn/ui components and views using existing typed management HTTP clients (`src/management/*-client.ts`) so wire-format validation, abort handling, and security checks are shared with zero duplication.
  - `scripts/build-management-shadcn.ts`: compiles `src/management/shadcn/styles/globals.css` with Tailwind CSS v4 (`@tailwindcss/cli`) and bundles `src/management/shadcn/main.tsx` with `esbuild` (`platform: 'browser'`, `format: 'esm'`, `jsx: 'automatic'`, `charset: 'utf8'`), returning `{ javascript, stylesheet, javascriptSha256, stylesheetSha256 }`.
  - `scripts/preview-management-shadcn.ts`: serves the compiled shadcn/ui bundle and stylesheet via `createManagementBrowserServer` on strict loopback with synthetic read-only data and RFC 9110 `405`/`Allow`.
- Alternatives considered and reason for the choice:
  - Keeping pure hand-authored CSS/DOM (already delivered in PR `#1044`): simpler dependencies, but harder to scale standardized interactive components and themes.
  - Adding Vite + full SPA dev server: unnecessary runtime surface and CSP friction; `esbuild` + Tailwind CSS v4 CLI keeps builds deterministic, fast, and aligned with OpenGranter's existing static-asset delivery model (`createManagementBrowserServer`).
  - Using Radix Popper/Floating primitives directly: those primitives inject runtime `style="transform: ..."` attributes which violate `style-src 'self'` CSP; native/CSP-safe shadcn/ui components avoid all inline styles.
- Open decisions and dependencies:
  - Future cutover from the legacy imperative entry (`scripts/start-management.ts`) to the shadcn/ui bundle as the default production entry remains an explicit follow-up decision after review.
  - Dark-mode toggle persistence (without `localStorage` or with explicit preference API) is deferred to a follow-up.
- Links to updated PRD, architecture, acceptance scenarios, contract cases, and ADRs where relevant:
  - ADR: [`docs/adr/0012-shadcn-react-tailwind-management-ui.md`](../adr/0012-shadcn-react-tailwind-management-ui.md)

## TDD plan

- First behavior-focused test or contract case and expected red result:
  - Write `test/management-shadcn-ui.test.ts` testing: (1) `createManagementBrowserHandler` serving custom compiled `stylesheet` under exact strict CSP, (2) `buildManagementShadcnAssets` compiling Tailwind CSS v4 + React 19 shadcn/ui assets containing authentic shadcn OKLCH tokens (`--background`, `--card`, `--primary`, `--ring`), zero external URLs, zero `localStorage`/`sessionStorage`, and zero `node:` imports, (3) `startShadcnManagementPreview` serving `200` with strict CSP + `405`/`Allow` on mutations/inference/CSV/approved-registry + `404` on unknown routes, and (4) CLI `parsePreviewCliOptions` & real child-process loopback/port validation.
  - Expected red failure: `stylesheet` option ignored by `browser-http.ts` and missing `scripts/build-management-shadcn.ts` / `scripts/preview-management-shadcn.ts`.
- Additional success, denial, failure, and edge cases:
  - Real headless Chrome verification across `360×800`, `390×844`, `1280×800`, and `1440×900` covering Overview, Models list/detail, Routing, Proxy tokens, History Usage/Audit, Account, Denied `403`, Loading, Empty, and Error `503` — asserting `0px` overflow, `>= 44px` mobile / `>= 36px` desktop touch targets, `0` CSP violations, `0` inline `style=""` attributes, `0` `<style>` tags, `0` console errors, `0` secret leaks, and Overview CTA focus preservation across async updates.
- Smallest implementation expected to make the tests pass:
  - Optional `stylesheet` in `browser-http.ts`, Tailwind CSS v4 + React 19 + shadcn/ui setup, `src/management/shadcn/**` components and views, `scripts/build-management-shadcn.ts`, and `scripts/preview-management-shadcn.ts`.
- Refactoring and full-check commands:
  - `TMPDIR=/private/tmp npm run check` under Node 22 (`tsc --noEmit`, `biome check`, all tests, `python3 scripts/check.py`, `npm run compatibility:check`).

## Delivery

- Implementation steps:
  1. Open issue `#1049`, branch `feat/1049-shadcn-management-ui` from `origin/main`, record ADR `0012` and this plan.
  2. Install React 19, Tailwind CSS v4, `cva`, `clsx`, `tailwind-merge`, and `lucide-react`; configure `tsconfig.json`, `biome.json`, and `components.json`.
  3. Write failing TDD tests in `test/management-shadcn-ui.test.ts` and confirm red failure.
  4. Implement optional `stylesheet` in `src/management/browser-http.ts`, shadcn/ui primitives + all management views in `src/management/shadcn/`, build script, and preview CLI.
  5. Verify unit/CLI tests, run real headless Chrome verification across `360/390/1280/1440`, commit verification report + screenshots, run full Node 22 `TMPDIR=/private/tmp npm run check`, push, and open PR against `main`.
- Risks and rollback or recovery:
  - Risk: Tailwind v4 utility classes or React JSX could inadvertently emit inline `style=""` attributes and trigger strict CSP violations. Mitigation: real headless Chrome `securitypolicyviolation` listener + DOM `[style]` audit asserting `0` across all views.
  - Rollback: Purely additive (`src/management/shadcn/`, `scripts/*-shadcn.ts`, optional `stylesheet` param); reverting the PR restores the prior state with zero impact on existing modules.
- Verification evidence to include in the pull request:
  - Red/green TDD evidence, full Node 22 `npm run check` results, real headless Chrome `360/390/1280/1440` report & PNGs (`docs/verification/1049-shadcn-management-ui/README.md`), and built JS/CSS SHA-256 hashes.
