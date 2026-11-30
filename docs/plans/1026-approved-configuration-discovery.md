# Approved configuration discovery

## Issue and problem

- Issue: #1026; backend child THE-40 of THE-38, supporting THE-21.
- Owner decision: Orca item 272 event e3501 approved a separate read-only backend ticket; item 276 implements it.
- Current main 7b9b59a includes PR #1024 and #1025. Empty installations cannot obtain approved registration choices through revision reads.

## Scope and expected behavior

- Extend `POST /management/v1/routing-configurations/read` with the strict body `{ view: 'approved-registry' }`. Return `{ registry: { version, providers, mappings } }` from the trusted transaction-aware registry loader only.
- Require current active SSO human identity and explicit `routing:ReadConfiguration` on `routing-configuration:organization`; no administrator bypass. Preserve mandatory durable read and denial audit and no-store HTTP responses.
- Return approved provider IDs/kinds/origins/credential reference IDs and verified alias/transport/final-provider/model/slug mappings. Never resolve secret references or return raw secrets/content. Reject malformed registries with fixed unavailable errors.
- Deterministically sort provider IDs and mapping tuples using code-unit order. Support an empty registry before the first draft.
- Exclude provisioning, live provider/network discovery, revision listing, UI wiring and gateway/streaming changes. Discovery conveys no runtime readiness or durable authorization; current write/publication attestation rejects revoked choices.

## Design

- Reuse the existing read permission, authentication, bounded JSON input and atomic audit transaction rather than creating a parallel management boundary or new permission/migration.
- Validate the complete registry before returning an explicit allowlisted projection. Reject duplicate IDs/mapping destinations, unknown fields, missing transports and inconsistent direct/OpenRouter destinations.
- Audit operation remains `read`, with null revision/generation and the approved registry version; no registry payload/reference/model values enter audit.
- Version identifies the observed registry, not an HTTP write precondition. Existing exact current-registry attestation remains the stale-choice rejection boundary. Deployment must replace registry data coherently; no freshness timestamp is invented.
- Contract: [owned-route configuration](../contracts/owned-route-configuration.md); update PRD, architecture and acceptance. No new domain term or irreversible architectural decision is needed.

## TDD plan

- First add HTTP/PGlite discovery tests; expect 400 from the current revision-only read schema.
- Cover direct/OpenRouter choices, empty state, ordering, read-only behavior, malformed data/secret-field rejection, sanitized failures, default/explicit Deny, wrong permission/resource, revoked bindings/policies and expired signed sessions, required audit failure, and fresh write revalidation.
- Implement the smallest read variant and validated registry projection; preserve existing write behavior.
- Run focused Node22 tests, formatting, `npm run check` and diff whitespace checks.

## Delivery

- Record plan/progress and verification in THE-40; link PR to #1026, THE-40 and THE-38.
- No merge or deployment. Rollback disables the new read variant without changing stored revisions or publication.
- Record actual red/green and full-check evidence below before opening the PR; independent formal review remains separate.

## Verification evidence

- Setup: initial focused invocation could not import PGlite because this new workspace had no dependencies; `npm ci` restored the locked toolchain. All test runs below use Node 22.23.2.
- RED: `node --experimental-strip-types --test --test-name-pattern='approved registry discovery' test/owned-configuration.test.ts` ran four discovery tests: two passed existing denial/strict-body behavior and two failed as expected because the revision-only schema returned 400 instead of discovery 200 or registry-failure 503.
- GREEN: the same command passed all four initial cases after implementation. Added real signed-session expiry/binding coverage; its first run used expiry inside the verifier's existing 60-second tolerance and correctly returned 200. Corrected the fixture to expire beyond that documented verifier tolerance, without changing authentication behavior.
- Additional cases verify mandatory audit failure withholds successful, denied and unauthenticated responses, and registry withdrawal rejects later first-registration writes.
- GREEN final: `node --experimental-strip-types --test test/owned-configuration.test.ts` passed all 20 API/UI-integration regression cases, including five new discovery cases.
- `PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp npm run check` passed type checking, lint (existing nonblocking warnings), 10,871 tests (10,867 passed, four conditional skips, zero failures/cancellations), planning/link/fixture-secret checks and all six offline pinned compatibility schemas. The four skips remain existing macOS process-termination/opt-in installed-PostgreSQL cases.
- Formatting and `git diff --check` passed. Hosted CI will be reported against the final PR head in Linear/PR records. Fixture tests establish this API boundary only; deployed authentication, installed PostgreSQL, UI registration and live providers are not certified.
