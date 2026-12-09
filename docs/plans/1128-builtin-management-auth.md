# Built-in private management authentication

## Issue and problem

- Issue: [#1128](https://github.com/Theorvane/OpenGranter/issues/1128), tracking [THE-170](https://linear.app/theorvane/issue/THE-170/default-to-built-in-management-authentication-with-optional-keycloak).
- The owner requires private management sign-in without a running issuer or Keycloak. There must be no default credential, public enrollment, authentication fallback, or change to existing public/default deployments.
- Verified base: `a569c1a8afc2a9fbd6f1a3897c2506e83bede6d0`, fetched from origin/main on 2026-12-09. GitHub API actor: `sjungwon03`.
- Draft #1127 is separate optional OIDC work. Reviewed exact head `62bccaa1f989aec962a47f2bf31a21c6810f3d59` and the earlier `59d25cb33d3e7730a6c1aa909824ea2ac9d19bdb` are comparison evidence, not imported implementation or deployment approval.

## Scope and expected behavior

- Add a separate targeted management launcher with explicit `builtin` and `oidc` modes; omission selects `builtin` only in this launcher. Unknown modes fail closed. Existing SSO and public launchers retain their existing behavior.
- Built-in mode does not read issuer/JWKS configuration, contact an issuer, or require OIDC runtime configuration. Explicit OIDC errors never trigger built-in fallback.
- Operator-only account enrollment binds a credential to an existing active human principal. No HTTP signup, default credentials, automatic administrative policy, or actual account provisioning in this task.
- Password hashing uses an established implementation with bounded input and work. Login throttling bounds memory, concurrency, attempts, and duration. Opaque sessions have bounded capacity and deadlines, rotate at login, and are invalid after logout, expiry, account disablement or credential change.
- Each private operation resolves fresh identity and IAM; explicit Deny and mandatory durable decision audit remain effective. Audit failure denies access without releasing a session or private response. Events contain no passwords, raw session handles or bodies.
- Origin and HTTPS authority come from trusted operator configuration, never request forwarding headers or a hardcoded deployment hostname.
- Out of scope: actual enrollment, secrets, external exposure, held work, providers, cutover, deployment, merge and PR publication before separate authorization.

## Design

- Compare #1127's reviewed identity/session/IAM/audit/launcher contracts and relevant review findings; selectively implement boundaries against main. Do not merge/cherry-pick the draft or assume its unreviewed head is accepted.
- Reuse main's fresh principal/policy snapshots and existing IAM/audit readers where their contracts apply; built-in credentials must not masquerade as issuer tokens.
- Enrollment and credential store: explicit operator command, PostgreSQL records tied to existing human principals, versioned salted Node scrypt hashes; no password in argv, logs, or environment. No command creates an actual account during this task. Migration 018 explicitly revokes inherited PUBLIC grants from credential/audit tables and the audit sequence.
- Session store: bounded process-local opaque sessions, digest-only lookup, absolute and idle deadlines; restart/rollback invalidates sessions. Credential identity, revision and password-record fingerprint must still match on every read. Credentials and required audit remain durable in PostgreSQL. Every append requires synchronous commit and a logged ordinary audit table on the actual append connection; this is not a certification of host storage durability. The owned production pool supplies autocommit statements.
- Browser contract: same-origin Fetch Metadata plus a private request marker for reads; exact configured Origin plus session CSRF for mutations. The document uses strict-origin referrer policy, APIs use no-referrer, and login remains on the management origin under self-only CSP. The private socket requires a synchronous response commit guard after body buffering; logout/expiry prevents release of previously prepared private data/cookies. Already committed network bytes cannot be recalled.
- OIDC placement: explicit mode delegates to main's existing `runManagementService`, accurately labeled Bearer API, preserving standalone SSO/public launchers and draft #1127 separately.
- Confirmed by coordinator message `msg_ac5fb0251c78`: separate targeted launcher, PostgreSQL operator enrollment, salted versioned scrypt, bounded private stdin, process-local sessions, durable credentials/audit and fresh IAM. Explicit `oidc` delegates to the existing supported bearer SSO launcher and is labeled **Bearer API**; interactive OIDC remains separate draft #1127. No draft implementation is imported.
- The initial authenticated browser surface is identity/session status and an IAM-filtered read-only model catalog. It does not add credential mutation, policy administration or inference endpoints.
- Bounds: scrypt N=32768, r=8, p=3, 64-byte key, 32-byte random salt, 64 MiB maximum memory; 15–1024 UTF-8 password bytes without trimming/normalization. Maximum two concurrent hashes, no queued hashes. Login limit 20 attempts/minute globally and five/account/minute with at most 1024 account buckets. At most 1024 sessions; 15-minute idle and eight-hour absolute expiry. Control bootstrap uses the same session capacity and expires after five minutes. Monotonic elapsed time and wall time both bound sessions; clock rollback fails closed.
- Hash parameters follow the [OWASP scrypt profile](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Node crypto owns scrypt and timing-safe comparison; no custom password cryptography.
- Updated [PRD](../PRD.md), [architecture](../architecture.md), [acceptance](../acceptance.md), [compatibility scope](../openrouter-compatibility.md), [contract](../../contracts/builtin-management-auth.md), [operator guide](../guides/builtin-management.md) and CONTEXT terms. No new costly unresolved trade-off requires an ADR.

### Reviewed boundary comparison

Read the pinned reviewed BFF session/bridge source at 59d25cb3 and the pinned reviewed PostgreSQL composition and launcher source at 62bccaa1 through read-only GitHub contents APIs. Reviewed OIDC identity binding stays issuer-specific; built-in instead resolves its operator-bound human and complete current IAM directly from main. Both require immutable principal agreement, digest-indexed opaque sessions, dual clocks and fail-closed data release; this slice additionally binds sessions to credential revision/password fingerprint. Main's existing catalog parser and candidate authorization are reused without creating bearer tokens or synthetic issuer identities. Required audit remains an awaited committed SQL boundary, with this slice's own logged-table/synchronous-commit guard and mandatory socket commit guard. The new launcher follows main's owned-process lifetime and trusted configuration; draft-specific issuer endpoints, pinned staging hosts, artifact/ingress recipes and token exchange are not copied. No readiness claim or authorization transfers from that draft.

## TDD plan

- First red: launch built-in with no issuer/Keycloak configuration and assert no issuer dependency; explicit unknown/OIDC configuration must not fall back.
- Test synthetic isolated accounts only: correct/wrong/unknown password, duplicate enrollment, inactive/service principal, malformed hash, bounded expensive hashing concurrency, throttle saturation and recovery, no user enumeration, no secret disclosure.
- Through actual HTTP boundaries: configured authority, browser login, CSRF, logout, idle/absolute expiry, session rotation, concurrent logout/login, capacity, IAM change and Deny, account change, required audit failure, malformed requests, safe errors and no provider calls.
- PostgreSQL/PGlite integration: credential constraints, durable nonsecret audit, transactional enrollment/change failure, rollback and schema absence failure; no automatic runtime DDL.
- Preserve legacy/public startup and OpenRouter compatibility checks. No inference API/model/provider behavior change is intended.
- Record each expected red command and result, smallest green implementation and regression evidence. Run `npm run check` and `git diff --check` before a local candidate is reported.

## Delivery

- Resolve the design frontier under the repository planning skills before production changes, then update contract/acceptance cases, write failing tests, implement, and validate.
- Prepare a local commit as `sjungwon03 <sjungwon03@gmail.com>` with `Assisted-by: Codex` and authorized DCO trailer. Report exact candidate, base, red/green evidence, checks and remaining risks before requesting PR publication.
- Mode-level rollback stops the new launcher and revokes its process-local sessions, selecting an existing public/bearer executable from this same build with its 018-capable migration manifest. Credential/audit tables must not be destructively removed. Older artifacts with a 017-only manifest reject an upgraded 018 history under the existing migration engine; old-artifact rollback requires a separately reviewed database compatibility/recovery plan and must not erase history or audit to force startup.
- No actual provisioning, private HTTPS acceptance, external exposure or deployment is performed. Independent exact-candidate review and separately authorized PR publication remain required.

## Verification evidence

- Initial red: `node --experimental-strip-types --test test/builtin-management-auth.test.ts`, `test/builtin-management-store.test.ts`, `test/builtin-management-http.test.ts` and `test/builtin-management-launcher.test.ts` each failed on their missing implementation modules before the corresponding slice was written.
- Behavioral red/green: enrollment denial audit expected five events but found one; policy-version audit column was absent; password material change without revision returned 200 instead of 401; inherited PUBLIC grants exposed three new objects; synchronous_commit=off returned login 200 instead of 503; socket commit guard returned 200 instead of 503; missing explicit guard failed to throw. Each failure was observed, then its smallest implementation made the focused test green.
- Focused migration/auth/IAM/HTTP suite passed 57 tests before the final commit-guard requirement was added. Real loopback HTTP exercises synthetic bootstrap/login/read/logout, and a paused required-audit test verifies concurrent logout withholds private data. No issuer/provider calls or actual operator account enrollment were used.
- First full `npm run check` reached 11,710 tests: 11,670 passed, seven failed and 33 existing environment-dependent skips. All seven failures were stale assumptions that migration 017 was latest. Updated the complete bundle expectations to 018 and explicitly scoped historical 017-only cases to their original migration set; production migration history/checksums remain unchanged. Final full-check evidence follows after rerun.
- Final `npm run check` exited 0: 11,717 tests, 11,684 passed, zero failed, 33 existing environment-dependent skips. Both TypeScript configurations passed; lint completed on 921 files with 63 warnings and 217 informational diagnostics; planning/contracts/fixture secret scan and all six pinned OpenRouter schema checks passed. The 24 new auth tests include synthetic migrated PGlite stores, actual loopback HTTP, no-issuer startup, lifecycle/denial/audit/IAM/resource guards and rollback session invalidation. Node runtime was v22.23.2.
- `git diff --check` passed and `CLAUDE.md` remains a symbolic link to `AGENTS.md`. Existing public, bearer management and standalone SSO executable sources are unchanged; only migration manifest expectations were updated in existing tests. Production code did not change after the final full check; this evidence update is documentation only.
- Remaining acceptance gates: independent exact-candidate review and authorized private HTTPS/native-browser/real PostgreSQL storage/role/ingress acceptance. Test headers are synthetic and do not establish native-browser readiness; no actual enrollment, issuer/provider call, secrets, exposure, cutover or deployment was performed.
