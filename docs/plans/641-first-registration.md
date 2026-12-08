# First registration from approved registry choices

## Issue and problem

- Issue: [#641](https://github.com/Theorvane/OpenGranter/issues/641), [THE-21](https://linear.app/theorvane/issue/THE-21), Orca item289.
- The approved-registry read is merged, but the administration panel cannot create the first immutable configuration revision.

## Scope and expected behavior

- Create a complete new saved revision using only authenticated approved provider references and model mappings. Saving is distinct from publication and runtime readiness remains unknown.
- Offer integer administrator priorities with visible stable candidate IDs, disabled research-only Jev and separate prompt-sharing consent. Never transmit prompts or resolve credentials.
- Reuse server-enforced SSO, current IAM, registry revalidation, mandatory audit and publication CAS. Creation appends an immutable revision; it does not overwrite an existing revision or publication.
- Exclude backend, gateway/streaming changes, revision listing, provisioning, live discovery, activation and readiness claims.

## Design

- Add bounded registry decoding and create acknowledgement handling to the management client, using the existing authorized request port.
- Load choices explicitly and keep references only in ephemeral memory. Clear drafts and choices on disposal, identity denial and uncertain mutations; ignore detached controls and stale responses.
- Assemble complete replacement configurations from approved mappings; disclose that omitted routes are absent from the new revision. Existing known-revision viewing and explicit publication confirmation remain available.
- The current server revalidates registry approvals on save and publish; no browser attestation or new concurrency contract is introduced. Revision navigation and provisioning decisions in THE-38 remain pending.
- Update the viewer contract and acceptance cases; existing PRD/architecture scope remains unchanged. No new domain terminology or ADR is needed.

## TDD plan

- First test: request approved-registry, select approved destinations and create a saved revision through the public panel. Expected RED: missing registration control.
- Cover exact create body, integer validation, stable ties, consent, empty/malformed registry, 201 acknowledgements, denied/revoked sessions, stale detached controls, audit/transport failure and publication CAS conflict.
- Run focused public-boundary tests, Node22 full `npm run check` and concrete fixture browser verification.

## Delivery

- Implement client and form, preserve existing publication review, document RED/GREEN and render evidence, open a PR with `Refs #641`, and watch hosted checks.
- Risks: fixture verification cannot establish deployed SSO/runtime acceptance; an uncertain create acknowledgement may still have committed an immutable revision and must not be blindly retried.
- No merge, deployment, provider calls or external prompt transmission.

## Verification

- RED: initial public-panel test failed for missing `Create new revision`; discovery-disposal regression failed because its signal was not aborted; six invalid-priority cases failed when consent changes silently reverted invalid drafts; candidate-omission test failed for missing removal control. Visual RED found 192px priority-label flex spacing.
- GREEN: 55 focused registration/panel cases pass, including exact approved-reference create bodies, independent private/research consent, stable candidate IDs, integer bounds, empty/malformed choices, denial/revocation, expiry before create, detached controls, late discovery, uncertain acknowledgement and fresh-read/explicit-publication CAS conflict.
- Final Node22 `PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp npm run check`: 10,902 tests, 10,898 passes, four existing conditional skips, zero failures/cancellations (174 seconds); typecheck, lint, planning/link/fixture-secret checker and all six pinned schemas passed. The earlier aggregate run also passed (10,895 passes/four skips) before the final three regressions were added.
- [Rendering report](../verification/641-first-registration/README.md): six inspected synthetic fixture captures, actual desktop/mobile viewport dimensions, keyboard activation, focus, wrapping, secret-free display and exact production CSP/assets. No live SSO, PostgreSQL or provider acceptance is claimed.
- Git reports pre-existing AppleDouble pack-index notices in shared NAS storage; commands succeed using command-local safe-directory configuration, without changing shared storage or global authentication.
- Remaining scope: revision listing, registry provisioning/live discovery, existing-revision editing/import creation, deployed session composition and runtime readiness remain pending; aliases exceeding this bounded editor's 128-candidate limit are explicitly rejected without truncation.
