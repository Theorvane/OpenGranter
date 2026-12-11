# Unified built-in management dashboard

## Issue and problem

- Issue: `#1135` (Linear `THE-183`). Builds on #1128, #1130, #1131, #1132 and #1133.
- Problem and affected users: operators who sign in to the built-in `/management` screen see only their principal and a model list. `main` already has real PostgreSQL services for model metadata, usage history, gateway audit history, owned routing configuration and proxy-token issue/revoke, but they are mounted only behind the separate Bearer API launcher.
- Current behavior and evidence: `src/gateway/builtin-management-http.ts` routes only `/management/auth/*`, `/management/v1/me` and `/management/v1/models`, and strips `openRouterMetadata` from the catalog. The socket bridge rejects every query string.

## Scope and expected behavior

- In scope:
  - Replace the minimal post-login card with a six-section admin dashboard (Overview, Models, Providers & Routing, Proxy Tokens, Usage & Audit, Account). It extends the existing Juice `/management.css` tokens and components. No new design generation is used (owner decision, credits exhausted).
  - Serve it from the three existing static paths only: `/management`, `/management.css` and `/management.js`. Each asset must stay below the 1 MiB socket response cap.
  - Add four Tier 1 read routes behind the existing built-in session:
    - `GET /management/v1/models/<encoded-alias>`
    - `GET /management/v1/usage?…`
    - `GET /management/v1/audit?…`
    - `POST /management/v1/routing-configurations/read`
  - Add four opt-in write routes behind the same session, active only when a trusted bootstrap supplies a separate writer port:
    - `POST /management/v1/proxy-tokens`
    - `POST /management/v1/proxy-tokens/revoke`
    - `POST /management/v1/routing-configurations/create`
    - `POST /management/v1/routing-configurations/publish`
  - Enrich `GET /management/v1/models` with the published metadata projection the Bearer catalog already uses.
- Out of scope: quota/plan/spend-limit APIs, live provider health, a proxy-token inventory listing, provider secret entry, IAM policy CRUD, operator account management, session inventory, gateway activation of owned routing, and multi-instance sessions. The dashboard shows each of these as explicitly **not available** and fabricates no data or controls. No live deployment, LXC 125, `freellmapi` or #1134 work is touched.
- User-visible behavior and API or data contract:
  - Every new route requires an authenticated built-in session (standard or SSO). It also requires exact Host, same-origin Fetch Metadata, `X-OpenGranter-Management: 1` and `Accept: application/json`, with no `Authorization` header. Every request re-verifies the credential or SSO binding and loads fresh IAM.
  - New `POST` routes also require exact `Origin`, `Content-Type: application/json` and the session CSRF token in `X-CSRF-Token`. The JSON bodies keep the existing Bearer API schemas unchanged.
  - Query strings are accepted only on `/management/v1/usage` and `/management/v1/audit`, bounded to 2048 bytes and restricted to printable ASCII. The usage and audit parsers keep their existing parameter allowlists. Every other route still rejects any query string.
  - `GET /management/auth/session` additively returns `capabilities` (`usage`, `audit`, `routingConfiguration`, `approvedRegistry`, `tokenWrites`, `routingWrites`), so the browser shows "not available" for routes the runtime has not wired. It never discloses configuration values.
  - The routing read response removes every `credentialRef` server-side before it reaches the browser.
  - A `401` from any route wipes private browser state and returns to sign-in. A `403` or `503` is shown only inside the affected card.
- Permission, secret, usage, and audit effects:
  - IAM is unchanged and evaluated per request:
    - `usage:ReadSelf` / `usage:ReadAll`
    - `audit:Read`
    - per-model and final-provider candidate authorization for model detail
    - `routing:{Read,Write,Publish}Configuration`
    - `iam:Manage` on the target principal for token issue/revoke
  - Explicit Deny wins. Administrators get no bypass.
  - Every domain request first appends a durable `management_auth_audit` admission row (`operation='session'`, policy versions included). The domain decision then goes to its existing dedicated table, keyed by the same request ID (`sso_usage_audit_events`, `sso_audit_history_access_events`, `owned_configuration_audit`, `token_management_decisions`). Model detail is audited as `operation='models'`. Migration 018 is unchanged and no migration is added.
  - Dedicated-table appends run inside a transaction that first verifies `synchronous_commit <> 'off'` and that the audit relation is a logged ordinary table. They fail closed otherwise.
  - Write ports use a separate operator-provisioned writer database role. The default runtime role stays read-only. An issued proxy token is returned once, kept only in page memory and cleared on view change, sign-out, `401` and `pagehide`.

## Design

- Proposed flow and affected components:
  - `src/gateway/builtin-management-server.ts`: per-route query policy, single-segment model-detail pattern, larger body bound only for `create`.
  - `src/gateway/builtin-management-http.ts`: route table, header CSRF, admission audit, dispatch to `builtin-management-operations.ts`, and capabilities on the session response.
  - `src/gateway/builtin-management-operations.ts` (new): session-authorized adapters over the existing services.
  - Existing services gain actor-based entry points, so the cookie session can supply the policy context instead of a Bearer token. The Bearer wrappers keep their behavior: `postgres-sso-usage-history.ts`, `postgres-sso-audit-history.ts`, `postgres-sso-model-catalog.ts` and `owned-configuration-service.ts`.
  - `src/storage/durable-audit-connection.ts` (new): the durability-checked append wrapper.
  - Runtime, bootstrap and `private-management-service.ts`: optional `tokenWrites` and `routingWrites` writer ports. The environment bootstrap supports token writes with separate writer credentials. Routing writes need a trusted `loadRegistry` and are available only through a custom bootstrap module.
  - Browser: `src/management/builtin-management-dashboard.ts` (new) is typed TypeScript. It takes every browser global through parameters, is unit-tested with a fake DOM, and is embedded in `/management.js` via `Function.prototype.toString()`. Node type stripping produces plain JavaScript, so no build step or new static path is needed. The CSS extends the existing tokens.
- Alternatives considered and reason for the choice:
  - A React/shadcn bundle needs a build artifact and new static paths. The Juice design system is plain CSS.
  - A new migration `019` for extra audit operation names was rejected in favor of the existing dedicated audit tables, as the issue allows.
  - An untyped string script, like the login screen, was rejected because the dashboard is large and must be tested.
- Open decisions and dependencies:
  - The environment bootstrap has no trusted loader for the approved routing registry. Routing create/publish and the approved-registry view stay unavailable unless a custom bootstrap supplies `routingWrites.loadRegistry`. A registry file loader needs a product decision.
  - Proxy-token inventory, quota/limits, provider health and session inventory have no backend. They need separate issues.
  - Deployment grant changes and the nginx allowlist additions for LXC 125 are operator actions after review.
- Links: [contract](../../contracts/builtin-management-auth.md), [operator guide](../guides/builtin-management.md), [acceptance](../acceptance.md), [architecture](../architecture.md), [PRD](../PRD.md).

## TDD plan

- First test and expected red result: `GET /management/v1/usage?limit=1` with a valid session returns the caller's usage page instead of `404`.
- Additional success, denial, failure, and edge cases:
  - Missing or incorrect CSRF header on new POSTs.
  - Cross-site Fetch Metadata.
  - Query strings on non-query routes, oversize queries, and `?` on model detail.
  - `ReadAll` without permission returns `403`.
  - An explicit Deny on a model hides its detail (`404`).
  - An unauthenticated request returns `401` with no domain read.
  - Audit insert failure or asynchronous commit returns `503` and releases no data.
  - Write routes return `404` when no writer is configured. They issue/revoke and create/publish when configured, with `409` on CAS conflict.
  - Logout during a request suppresses the response.
  - `credentialRef` never appears in routing responses.
  - The socket bridge accepts only the new exact paths and bounds.
  - Static assets stay under 1 MiB and contain no `innerHTML`, inline styles or external URLs.
  - In the dashboard with a fake DOM: per-card `403`/`503`, global `401` reset, "not available" states, token reveal clearing, and the stacked provider bar built with SVG geometry only.
- Smallest implementation expected to make the tests pass: route the new paths to adapters over the existing services; no new domain logic.
- Refactoring and full-check commands: `npm test -- test/builtin-management-*.test.ts`, `npx biome check`, `npm run check`.

## Delivery

- Implementation steps:
  1. Write this plan.
  2. Add red tests for the routes.
  3. Add the socket and handler routes.
  4. Add the writer ports.
  5. Add red dashboard tests, then build the dashboard and CSS.
  6. Update the docs.
  7. Run the native browser check with screenshots.
  8. Open the pull request.
- Risks and rollback or recovery:
  - New reads need new runtime grants. Without them, the affected card shows `Unavailable` (503) while login keeps working.
  - Rollback means redeploying the previous build. No schema change is involved.
  - The nginx allowlist must add the eight API paths before the sections work behind LXC 125. The static delta is zero.
- Verification evidence to include in the pull request: red and green commands, `npm run check`, native Chrome screenshots, and the nginx allowlist delta.
