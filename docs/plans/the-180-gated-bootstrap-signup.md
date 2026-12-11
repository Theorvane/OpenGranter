# Gated reversible 0-account first-owner web bootstrap signup on `/management`

## Issue and problem

- Issue: Tracks Linear `THE-180` (Orca item 932, Option A approved), building on merged PR `#1130` (`THE-178` Phase 1) and issue [#1128](https://github.com/Theorvane/OpenGranter/issues/1128).
- Problem and affected users: Fresh deployments using the built-in `/management` launcher start with zero rows in `management_credentials`. Operators deploying in containerized environments may need a strictly gated, one-time, reversible browser bootstrap path to enroll the very first owner account without weakening default-closed runtime privileges or adding public self-signup.
- Current behavior and evidence: After `#1130`, `/management` renders the unified Standard + SSO login screen, `GET /management/auth/bootstrap` returns `{ csrf, methods: { standard: { enabled: true }, sso: { enabled: false } } }`, and the runtime role `og_builtin_runtime` is strictly read-only on identity/credential tables. There is no gated bootstrap signup endpoint or conditional 0-account setup flow.

## Scope and expected behavior

- In scope:
  - Disabled-by-default behavior when `OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP` is unset or empty: `GET /management/auth/bootstrap` reports `signup: { enabled: false }`, `POST /management/auth/signup` fails closed (`404` JSON, `cache-control: no-store`, `x-content-type-options: nosniff`, zero cookie/session mutation, zero DB write), and `/management` UI renders identically to `#1130`.
  - Fail-closed startup validation for any invalid or partial bootstrap configuration (`OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP` other than `'1'`, missing/weak/whitespace/world-readable/unreadable token or token file, mutually exclusive token env vars both set, or missing/invalid `OPENGRANTER_MANAGEMENT_BOOTSTRAP_PG*` writer config).
  - Strict operator opt-in gate (`OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP=1`), one-time high-entropy token (32–256 printable non-whitespace ASCII bytes, SHA-256 digest stored in memory only, compared via `crypto.timingSafeEqual`), and separate lazily opened bootstrap DB writer connection (`openBootstrapConnection`) so `og_builtin_runtime` never gains write privileges.
  - Live 0-account precondition checked via `SELECT EXISTS (SELECT 1 FROM management_credentials)` on the read-only client; if any credential exists, the in-process bootstrap gate permanently closes and `signup.enabled` becomes `false`.
  - Atomic single-transaction PostgreSQL enrollment (`bootstrapFirstOwner`) using `pg_advisory_xact_lock`, checking 0 existing credentials, no conflicting `iam_principals` row, `synchronous_commit <> 'off'`, and permanent logged ordinary `management_auth_audit`, then inserting `iam_principals`, `management_credentials`, and `'enroll'`/`'allowed'` audit atomically without schema changes (fully compatible with migration `018`).
  - Immediate permanent auto-disable of the in-process gate (zeroing token digest and discarding writer factory) after first-owner commit, clearing the control cookie and returning `201 { enrolled: true, principalId }` without bypassing Standard `login`.
  - Process-local signup throttling and bounded invalid-token lockout (5 invalid token attempts permanently lock the in-process bootstrap gate), auditing every denied/throttled attempt to `management_auth_audit` with `operation='enroll'`, `principal_id=NULL`.
  - Conditional Juice-styled 0-account setup toggle and form inside the Standard Authentication panel, completely hidden whenever `signup.enabled === false`, with zero `innerHTML`, zero inline `style=""`, and unchanged strict self-only CSP.
  - 10th allowlisted socket path `/management/auth/signup` documented in contract and operator guide.
- Out of scope:
  - New database schema migrations (must stay 100% compatible with migration `018`).
  - Public self-signup, multi-account web registration, automatic IAM policy attachment, or automatic post-signup session login.
  - Modifying draft PR `#1127`, public inference routes, live staging (LXC 125), or `freellmapi`.
- User-visible behavior and API or data contract:
  - `GET /management/auth/bootstrap` returns `{ csrf, methods: { standard: { enabled: true }, sso: { enabled: false } }, signup: { enabled: boolean } }`.
  - `POST /management/auth/signup` accepts strictly `{ account, password, bootstrapToken, csrf }` under the exact same origin/host/Fetch Metadata/marker/CSRF/size guards as `POST /management/auth/login`, returning `201 { enrolled: true, principalId }` on atomic 0-account enrollment and fixed non-secret JSON errors on denial/throttling/unavailability.
- Permission, secret, usage, and audit effects:
  - Normal runtime DB role remains strictly read-only on `iam_principals` and `management_credentials` with append-only `INSERT`/`SELECT(event_id)` on `management_auth_audit`.
  - Separate bootstrap writer role requires `SELECT, INSERT` on `iam_principals` and `management_credentials`, plus the narrow `management_auth_audit` insert/event_id-select/sequence grants; never `UPDATE`/`DELETE`/`TRUNCATE`/DDL.
  - Raw bootstrap token and passwords never enter logs, responses, errors, DOM attributes, or audit records.

## Design

- Proposed flow and affected components:
  - `src/gateway/builtin-management-bootstrap-config.ts`: parses and validates `OPENGRANTER_MANAGEMENT_BOOTSTRAP_*` env variables, reads/validates token file permissions (`(mode & 0o007) === 0`, regular file, bounded size) or inline token (mutually exclusive), hashes to SHA-256 `Buffer`, and constructs the lazy `openBootstrapConnection` factory.
  - `src/identity/postgres-builtin-management.ts`: adds `hasCredentials()` on the read-only store and exports `bootstrapFirstOwner(writer, account, passwordRecord, requestId)` executing the advisory-locked durable atomic transaction.
  - `src/gateway/builtin-management-server.ts`: adds `/management/auth/signup` as the 10th allowlisted path.
  - `src/gateway/builtin-management-http.ts`: extends `GET /management/auth/bootstrap` with live `signup.enabled`, handles `POST /management/auth/signup` with full provenance/CSRF/schema/throttle/lockout/constant-time-token/atomic-enroll/auto-disable semantics, and fails closed (`404`, zero DB writes) when unconfigured.
  - `src/gateway/builtin-management-runtime.ts`, `src/gateway/private-management-service.ts`, and `scripts/builtin-management-bootstrap.ts`: validate and wire optional `bootstrapSignup` ports cleanly.
  - `src/management/builtin-management-browser.ts` and `src/management/builtin-management-css.ts`: add hidden-by-default Juice-styled 0-account banner + setup form using safe DOM APIs (`createElement`/`createElementNS`/`textContent`).
- Alternatives considered and reason for the choice:
  - Granting write access to the normal runtime DB pool was rejected because it widens post-bootstrap blast radius; using a separate lazily opened `openBootstrapConnection` preserves least privilege for `og_builtin_runtime`.
  - Auto-logging in after signup was rejected to preserve single-path authentication, session rotation, and credential verification through Standard `login`.
- Open decisions and dependencies:
  - Automatic owner IAM policy attachment remains separate from credential enrollment; the enrolled human principal starts with default-deny until policy attachments are granted through existing operator tooling.
- Links to updated contracts and operator guide:
  - [contracts/builtin-management-auth.md](../../contracts/builtin-management-auth.md)
  - [docs/guides/builtin-management.md](../guides/builtin-management.md)

## TDD plan

- First behavior-focused tests and expected red results:
  - Bootstrap config parser fails closed on invalid flag, missing/weak/multiline/world-readable token, both token sources set, or missing bootstrap writer DB credentials.
  - `bootstrapFirstOwner` atomically enrolls 0-account first owner with durable `'enroll'`/`'allowed'` audit, rejects second enrollment or concurrent race cleanly with rollback, and fails closed under `synchronous_commit=off` or missing audit table.
  - HTTP `GET /management/auth/bootstrap` returns `signup: { enabled: false }` by default and `POST /management/auth/signup` fails closed (`404`, zero DB writes); when enabled with 0 accounts, `signup.enabled` is `true`, rejects bad provenance/CSRF/extra keys/bad token/weak password, locks out after 5 bad tokens, enrolls atomically, flips `signup.enabled` to `false`, and supports immediate Standard login -> `/me` -> `/models` -> logout.
  - Browser HTML/CSS/JS maintains strict CSP, zero `innerHTML`, zero inline `style=`, hidden-by-default bootstrap UI, and 10-path socket allowlist.
- Smallest implementation expected to make tests pass:
  - Implement config parser, store transaction, HTTP/server/runtime wiring, and conditional browser UI in focused edits.
- Refactoring and full-check commands:
  - Focused tests: `node --experimental-strip-types --test test/builtin-management-auth.test.ts test/builtin-management-store.test.ts test/builtin-management-http.test.ts test/builtin-management-launcher.test.ts`
  - Full gate: `npm run check`
  - Native headless Chrome: `CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" SCREENSHOT_DIR="/tmp/the180-bootstrap-signup-screenshots" node --experimental-strip-types scripts/check-builtin-management-browser.ts`

## Delivery

- Implementation steps:
  1. Write plan and update `contracts/builtin-management-auth.md` and `docs/guides/builtin-management.md`.
  2. Add red tests and record expected failures.
  3. Implement backend bootstrap config, store, HTTP/server/runtime, and browser UI.
  4. Run focused tests, native PostgreSQL role test, full `npm run check`, and real headless Chrome verification for both default disabled and enabled 0-account modes.
  5. Save screenshots and `REPORT.md` under `/tmp/the180-bootstrap-signup-screenshots/`, commit with authorized trailers, push branch, and open ready-for-review PR.
- Risks and rollback or recovery:
  - Operators enabling the temporary bootstrap window must unset `OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP` and remove the temporary bootstrap token/writer credentials after first-owner setup; even before restart, the in-process gate permanently auto-disables upon first enrollment or whenever any credential row exists.
  - Reverse proxies with explicit allowlists must include `/management/auth/signup` as the 10th path only when exposing the temporary bootstrap window (omitting it in steady state provides an additional outer block).
  - Rollback is instant and reversible: unset `OPENGRANTER_MANAGEMENT_BOOTSTRAP_SIGNUP` (or redeploy `#1130`) with zero schema changes.
- Verification evidence to include in the pull request:
  - Red/green test command outputs, full `npm run check` counts, native Chrome E2E pass output for both disabled and enabled modes, and screenshot/report inventory.
