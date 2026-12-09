# Opt-in isolated staging BFF

## Issue and problem

- Issue: #1126; owner design approval Orca item 932 e11347 after independent review item 934.
- Existing management transports require a trusted caller-owned token; they cannot perform browser login. Main baseline: a569c1a8afc2a9fbd6f1a3897c2506e83bede6d0.

## Scope and expected behavior

- Separate opt-in synthetic/private Fetch composition, verified access/ID tokens, one-use browser-bound OIDC callback, memory-only short sessions, CSRF and read-only principal/model bridge.
- Preserve existing public bundle, production trust, FreeLLMAPI, default processes, policy/audit and provider controls. No issuer installation or runtime activation.
- No credentials in browser state except opaque HttpOnly handles; approved transient code/state form-post and outbound public authorization parameters only. No refresh or issuer-wide revocation claim.

## Design

Launcher continuation authorized after packaging review and PM reply msg_106a0e4d2eec: implement a generic out-of-band hash-pinned operator contract, never infer a DB/runtime/trust default. Future non-test use requires independently reviewed dedicated BFF DB/least-privilege identity, ordered read-only schema/audit manifest and exact runtime/config/artifact pins. The CLI is a separate explicit entry, with no module loader or default gateway change. It validates immutable artifacts and runtime before secret/DB access, then verifies DB identity/role and ordered schema/privilege descriptors read-only, with no migrations or startup audit writes. Use the exact paired BFF, fixed issuer transport with reviewed isolated peer/address and normal TLS, bounded secret reads, and owned startup/shutdown cleanup. First RED tests cover hash/config rejection, schema/audit/identity refusal before listen and synthetic start/stop; add transport and process negatives. A path-independent package recipe consumes an authorized source export without Git ownership overrides and records reproducible manifest/archive bytes. Real credentials, existing DB/issuer, actual linking, publication and deployment remain prohibited; exact final executable/recipe/config and merged artifact need later independent review.

Owner approval in room c0781dfd authorizes the independently reviewed CSP follow-up: only successful staging HTML may extend form-action from self to self plus the exact preconfigured dedicated issuer HTTPS origin (default port). Derive this public source from the same issuer configuration in the concrete composition, never request data; reject invalid or same-host origin configuration before serving. The permission is origin-wide, not an authorization-path sandbox. Keep the native same-origin form, fixed server-generated authorization endpoint/parameters, every other directive/response and public UI unchanged. First add failing document-only CSP/configuration tests; extend the inert native probe to prove allowed cross-origin 303 GET without form-body forwarding and unrelated-origin redirect denial. Then run targeted/full checks, verify unchanged remote main/head and sole writer, and perform one guarded non-force draft update if green. Actual issuer linking/deployment and all prior acceptance holds remain out of scope.

CSP follow-up evidence: `/tmp/1126-csp-red.log` reproduces the missing document issuer source; `/tmp/1126-csp-green.log` passes all 64 targeted cases. Chrome 158 inert probe `/tmp/1126-csp-native.log` obtains the production policy with deliberate loopback source substitution, follows the allowed 303 as an empty-body GET without Referer, and blocks the unrelated origin with zero deliveries. Self-only baseline remains blocked. This is not HTTPS/issuer/session acceptance. Full `npm run check` passes with 11,726 tests total, 11,693 passed, 33 skipped and zero failures, including typecheck/lint, document/contract/fixture-secret checks and six pinned OpenRouter schemas. Public/private JS artifact hashes are unchanged. Exact local candidate/publication identifiers and remaining actual acceptance gates are recorded in the local delivery report.

Package A continuation approved on Orca item 932 e11618, from tested local remap fix b7fc6e2c. Apply the independently specified exact GET provenance AND guard (Host/HTTPS/canonical route; no query/body/bearer; single same-origin Site/Mode, empty Dest, marker 1, JSON Accept, no Sec-Fetch-User; Origin absent or exact only). Preserve cookie/generation/fresh identity/IAM/audit. Native login, callback and cancel/logout retain their distinct exact Origin, metadata and CSRF/state requirements. Only the successful GET `/management/staging` HTML receives strict-origin; errors, module, redirects and APIs retain no-referrer. Static navigation/module rules remain separate and never grant API authority.

Write positive absent-Origin read and exhaustive metadata/Origin denial tests first, then implement the smallest guard and client marker/cache change. Add static and native POST class negatives before their changes. Run the existing Chrome CDP fixture pattern in an isolated loopback-only probe where supported; no TLS bypass or issuer/account provisioning, and no claim of deployed acceptance. Record unsupported local browser capabilities explicitly. No publication or endpoint exposure is authorized.

- Normative owner-approved local v2 is recorded in contracts/private-staging-bff.md. Reuse unchanged RFC9068 verifier and trusted existing management request handlers; additional authenticated BFF claims validation narrows client/audience/lifetime and validates ID token.
- Dedicated TLS origins, minimal pinned public RSA snapshot, dual clocks, one process bounded memory, cancellation generations and bounded buffered reads.
- An opt-in composition is preferred to modifying public bearer semantics or the public bundle. Installed Keycloak configuration, private DNS/TLS, immutable artifacts and actual browser acceptance remain external gates.
- See docs/acceptance.md and docs/architecture.md additions. No new IAM grant, audit bypass, schema or routing contract.

## TDD plan

- First RED: import missing BFF claims validator and test signed synthetic access/ID pair; then expected-client/audience/nonce/hash/date denial cases.
- Next RED: browser bootstrap/login/callback/read/logout through public Fetch boundary; replay, missing Origin/CSRF/iss/cookies, denial, rollback clock and pending exchange cancellation.
- Implement smallest separate composition; reuse existing signature, human binding and protected API boundaries. Add bounded-body and stale-response security cases before their implementation.
- Run targeted Node tests, typecheck, lint and npm run check; record exact red/green evidence in local delivery report before push/PR.

## Delivery

- Issue and branch first; contract and failing tests; implementation; offline synthetic integration and security negatives; full checks; local candidate report.
- Rollback is removal of this unused opt-in composition. No deployment or production rollback is needed.
- Risks: actual issuer claims/PKCE policy, callback Origin/SameSite/CSP, trusted TLS and artifact pins are unverified; committed network bytes cannot be recalled. Independent review/CI required; report before push or opening PR.

## Review follow-up: live binding remap

Exact-head independent COMMENT 6244466833 on c31391ff identifies a stale login-time principal projection after a subject binding changes to another active human. Invalidate the old BFF session on any observed principal change and require a new login; never silently adopt another principal. First write a migrated-SQL regression covering session status, direct principal and model-first access after remap, fresh policy/audit attribution and old CSRF/commit guards. Add malformed principal-response and mid-read remap cases before implementing the smallest identity consistency check. Preserve existing fresh IAM/audit and the documented nontransactional concurrent-change window.

The P1 missing GET Origin and no-referrer/null POST Origin findings remain design blockers. Prepare evidence-based alternatives locally for PM; do not change the approved Origin/referrer contract or publish this follow-up without authorization. Actual browser/ingress evidence remains with Infra.

- RED: `/tmp/1126-remap-red.log` reproduces 200 after live A-to-B binding remap and ignored malformed identity. GREEN: old status/principal/model-first reads reject, old CSRF/commit guards fail, new login uses B's IAM and audit; malformed and mid-read identity changes suppress private output.
- RED: `/tmp/1126-remap-budget-red.log` demonstrates separate identity/model deadlines extending the ten-second read budget. GREEN: the whole operation and final commit share one deadline.
- Review follow-up targeted command: `node --experimental-strip-types --test test/private-staging*.test.ts test/node-request*.test.ts` (56 passed, zero skips). Strict absent GET Origin/null POST Origin and shell no-referrer tests remain denial-only server evidence, not browser compatibility proof.

## Original offline verification at c31391ff

- RED: signed-token public-boundary test returned undefined for a valid pair and did not reject the raw x5c snapshot before the validator existed. GREEN: untouched pair succeeds; expected client/audience/freshness/nonce/hash/key denials pass.
- RED: missing BFF returned 404 rather than bootstrap/login flow; concrete SQL stub rejected a valid callback. GREEN: synthetic Code flow, migrated PGlite principal/model reads, exact binding revocation, canonical IAM-hidden 404 and required audit failure pass.
- RED: existing Node adapter returned 400 for the fixed external origin. GREEN: opt-in pinned-origin mode preserves multiple cookies, buffers and enforces the final BFF commit guard; default transport regressions remain green.
- RED: failed logout restored private DOM. GREEN: denial/late logout retains cleared identity and respects disposal.
- RED: browser rejected a verified fractional-millisecond NumericDate deadline. GREEN: finite deadlines work without extending expiry.
- Targeted command: `node --experimental-strip-types --test test/private-staging*.test.ts test/node-request*.test.ts` (52 passed, zero skips). Full `npm run check` and exact candidate evidence are recorded in the local delivery report before publication.
- Existing catalog bundle is unchanged: SHA256 `feb5cccf7e7ecbfb97cd739f7889e30696a18cff05ff79a65c16679de3c88de5`, 29,458 bytes. No actual issuer, browser TLS or provider acceptance is claimed.

## Package A verification (e11618)

The earlier P1 design hold is superseded only by Package A's reviewed narrow GET guard and HTML-only strict-origin exception. Login/cancel/logout and callback retain exact Origin and all existing CSRF/transaction checks. No CSP change is approved.

- RED: /tmp/1126-package-a-red.log reproduces absent-Origin read denial, missing-metadata read acceptance and old HTML referrer policy. /tmp/1126-package-a-post-red.log reproduces native login accepted with wrong metadata.
- GREEN: 63 targeted boundary tests pass, including every read route, missing/wrong/duplicate metadata and Origin, canonical target/body/Host/bearer denials, POST class separation, stale remap and existing cryptographic/session/IAM/audit cases. Type checking passes.
- Opt-in native command: CHROMIUM_PATH=<local Chromium executable> node --experimental-strip-types scripts/check-private-staging-provenance-browser.ts. It creates and removes an isolated profile and two inert loopback servers, with no credentials, tokens or issuer. Chrome 158 emits absent Origin on the exact GET; strict-origin gives exact Origin and origin-only Referer for native POST. The no-referrer native form baseline emits null; same-origin fetch POST unexpectedly retains exact Origin, recorded without generalizing to other browsers.
- The unchanged form-action 'self' blocks an inert cross-origin 303 after native form POST. Escalated to PM; no CSP relaxation, endpoint exposure or login acceptance claim. TLS, issuer token profile, callback Origin/cookies, ingress, schema and final browser login remain actual acceptance gates.
- Final full `npm run check`: 11,725 tests, 11,692 passed, 33 skipped, zero failures; type checking, lint, planning/links/contracts/fixture secret scan and six pinned OpenRouter schemas pass. Native inert probe also passes its provenance assertions while recording the blocked redirect as an unresolved acceptance gate.

## Generic pinned launcher verification

The owner clarified generic out-of-band hash-pinned configuration in msg_106a0e4d2eec; concrete DB/role/schema/runtime/trust inputs remain unprovided and require later review. RED evidence: /tmp/1126-launcher-red.log and /tmp/1126-launcher-package-red.log for missing entry/recipe, /tmp/1126-launcher-memory-red.log for retained maximum read buffers, and /tmp/1126-launcher-cancel-red.log for post-cancel schema work. GREEN: 77 focused staging/adapter tests; real embedded PostgreSQL schema and least-privilege checks, actual audit INSERT revocation, target/role mismatch and failure/cancel cleanup, fixed transport denials, generic diagnostics and reproducible native-tar-readable package bytes pass. Linux amd64 Node22.23.5 non-root/network-none smoke verifies real file/runtime/dependency pins and tamper denial using synthetic identity/schema/secret ports. Final full check in an independent owned clone: 11,739 tests, 11,706 passed, 33 skipped, zero failures, plus type/lint/document/fixture-secret and six OpenRouter schema checks. Shared Git normal ownership checks failed, so the final candidate/export uses an independently owned clone with normal Git and no safe.directory exception; the original working copy is retained as a mirror. No production source changed after final full validation. Exact candidate, archive/source manifests and required non-test approval gates are recorded in the local launcher report; no publication, issuer, existing DB, credentials or deployment.
