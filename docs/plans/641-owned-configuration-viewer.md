# Owned configuration viewer and publication controls

## Issue and problem

- Issue: [#641](https://github.com/Theorvane/OpenGranter/issues/641), [THE-21](https://linear.app/theorvane/issue/THE-21), Orca item272.
- Administrators cannot inspect immutable owned configuration revisions or review publication and rollback in the management UI.
- THE-17 exposes create/read/import/publish, but no approved-registry discovery or revision listing. Current main is `74a62bf1a89796e97be01c3cf9a68010b1c28525`.

## Scope and expected behavior

- Reusable management panel over an explicitly authorized request port: read publication, read a known numeric revision, display destinations, ordered priorities, strategy and legacy import provenance, confirm publication or rollback using expected revision/generation.
- Distinguish saved from published. Runtime readiness is unknown: publication is not activation, health or a budget guarantee. Describe deployment prerequisites rather than infer live state from ticket status.
- First registration, discovery, revision listing, configuration editing and import creation remain pending. Do not invent choices, enable Jev or offer manual configuration input.
- Server authentication, fresh IAM and mandatory audit remain authoritative for each request. Denial locks the panel; caller must dispose on logout, expiry or identity change. No credential fields, tokens, model content or raw diagnostics are displayed or logged.
- Excludes backend/gateway/streaming changes, activation, inference and paid experiments. This partially addresses THE-21 and #641.

## Design

- Follow the existing exported management-panel pattern using `CatalogRequest` and native DOM controls. The trusted caller supplies authentication and owns identity lifecycle; public entry receives no automatic authority.
- Validate bounded response data before projection. Render approved destinations as text while omitting all credential references. Cancel on teardown and suppress stale completions/detached controls.
- Explicit confirmation captures a successfully read target plus publication CAS metadata. Never retry publication automatically. After any uncertain mutation, require re-reading publication before another attempt; a lost response can still represent a committed change.
- Owner decision on discovery remains open in [THE-38](https://linear.app/theorvane/issue/THE-38) (parent THE-21; no backend implementation authorization). Coordinator authorized this independent viewer slice, with first registration pending. No new domain terms or costly architectural decision are introduced.
- Contracts: [owned configuration API](../contracts/owned-route-configuration.md), [viewer](../contracts/owned-configuration-viewer.md), [acceptance](../acceptance.md). Existing PRD/architecture scope stays unchanged.

## TDD plan

- First failing test: read publication/known revision, display deterministic candidate order and suppress credential references through the public panel. Expected RED: missing panel module.
- Cover invalid revisions without HTTP, current authorization denial and revocation, disposal and detached controls, validation/transport/audit failures, malformed responses, stale publication CAS conflicts, confirmation/cancel and explicit refresh after uncertain outcome.
- Test native labels/buttons, focus and alerts; inspect actual browser screenshots using local fixture data only.
- Run focused Node tests, strict typecheck/Biome, then `npm run check`; record exact evidence below and in the PR.

## Delivery

- Add client and panel; expose through the existing operations navigation without changing gateway files or public authentication wiring.
- Open a PR with `Refs #641`, this plan, RED/GREEN and rendering evidence. Obtain independent exact-head review through the coordinator; no merge.
- Rollback: remove/stop mounting the exported panel. Persistent publication remains server-owned; selecting an older saved revision is explicit rollback and is subject to current approvals.
- Remaining risks: no revision listing/discovery, no runtime readiness API, no automatic authentication/deployment composition. UI fixtures do not establish installed production acceptance.

## Verification

- RED: `node --experimental-strip-types --test test/owned-configuration-panel.test.ts` failed with missing panel module; navigation test failed for missing Routing configuration control; status-focus regression failed on its expected assertion. GREEN: 46 panel/operations cases pass on Node22, including confirmation/cancel/CAS, revoked authorization, session expiry, disposal, invalid/oversized responses, read-only strategy/consent/provenance and keyboard focus.
- Added reviewed HTTP handler/PGlite integration: changing current policy after review prevents publication, preserves the unpublished pointer and records a denied publication audit event.
- Final `PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp npm run check` passed: 10,846 tests, 10,842 passed, four conditional skips, zero failures/cancellations; typecheck, lint, planning/link/fixture-secret checks and all six pinned schemas passed (183.5 seconds). Initial noncanonical temporary-path run had five existing Codex-auth fixture failures (10,834 passes/four skips); canonical-path isolated auth verification passed13/skipped2 without auth changes. Final run includes all newly added cases.
- [Rendering report and four real browser screenshots](../verification/641-owned-configuration/README.md): saved destinations, Enter-activated confirmation, denied view and conflict. Actual desktop1919×822 inspected; failed viewport emulation is disclosed, with no mobile claim. Fixture responses confer no authentication/production readiness.
- Repository whitespace check passed. Git emitted existing AppleDouble `._pack-*.idx` non-monotonic-index notices from shared object storage; Git operations returned success and no shared storage was modified.
- Follow-up [THE-38](https://linear.app/theorvane/issue/THE-38) records the discovery/first-registration/listing decision without backend implementation authorization. THE-21 and #641 remain partial.
