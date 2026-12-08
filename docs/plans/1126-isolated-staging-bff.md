# Opt-in isolated staging BFF

## Issue and problem

- Issue: #1126; owner design approval Orca item 932 e11347 after independent review item 934.
- Existing management transports require a trusted caller-owned token; they cannot perform browser login. Main baseline: a569c1a8afc2a9fbd6f1a3897c2506e83bede6d0.

## Scope and expected behavior

- Separate opt-in synthetic/private Fetch composition, verified access/ID tokens, one-use browser-bound OIDC callback, memory-only short sessions, CSRF and read-only principal/model bridge.
- Preserve existing public bundle, production trust, FreeLLMAPI, default processes, policy/audit and provider controls. No issuer installation or runtime activation.
- No credentials in browser state except opaque HttpOnly handles; approved transient code/state form-post and outbound public authorization parameters only. No refresh or issuer-wide revocation claim.

## Design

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

## Recorded offline verification

- RED: signed-token public-boundary test returned undefined for a valid pair and did not reject the raw x5c snapshot before the validator existed. GREEN: untouched pair succeeds; expected client/audience/freshness/nonce/hash/key denials pass.
- RED: missing BFF returned 404 rather than bootstrap/login flow; concrete SQL stub rejected a valid callback. GREEN: synthetic Code flow, migrated PGlite principal/model reads, exact binding revocation, canonical IAM-hidden 404 and required audit failure pass.
- RED: existing Node adapter returned 400 for the fixed external origin. GREEN: opt-in pinned-origin mode preserves multiple cookies, buffers and enforces the final BFF commit guard; default transport regressions remain green.
- RED: failed logout restored private DOM. GREEN: denial/late logout retains cleared identity and respects disposal.
- RED: browser rejected a verified fractional-millisecond NumericDate deadline. GREEN: finite deadlines work without extending expiry.
- Targeted command: `node --experimental-strip-types --test test/private-staging*.test.ts test/node-request*.test.ts` (52 passed, zero skips). Full `npm run check` and exact candidate evidence are recorded in the local delivery report before publication.
- Existing catalog bundle is unchanged: SHA256 `feb5cccf7e7ecbfb97cd739f7889e30696a18cff05ff79a65c16679de3c88de5`, 29,458 bytes. No actual issuer, browser TLS or provider acceptance is claimed.
