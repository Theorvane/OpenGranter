# Owned configuration UI rendering verification

Orca item272 / THE-21 / GitHub #641. These are actual Orca embedded-browser captures of the exported panel, built from the repository with `test/owned-configuration-browser-fixture.ts`, on 2026-11-30. The page explicitly labels its synthetic data and lack of authentication or production mutation. No real credentials, prompts, model calls or runtime activation were used.

## Reproduce

Run `node --experimental-strip-types test/owned-configuration-browser-fixture.ts` with Node22, open its printed loopback URL in Orca, enter saved revision `1` and select **Read saved revision**. The fixture has two approved example destinations and a legacy import provenance record. It supplies synthetic responses through the same request-port interface; these screenshots establish rendering and interactions only. The separate automated handler/PGlite integration test establishes current IAM and denial audit behavior.

## Observations and captures

- [Saved revision](../../../test/fixtures/owned-configuration-visuals/saved-revision.png): published revision2/generation7 is distinguished from saved revision1. Direct and OpenRouter destinations, ordered priorities, disabled research-only Jev and import provenance render without credential references. Registration/listing/import-creation and runtime-readiness gaps remain explicit.
- [Publication confirmation](../../../test/fixtures/owned-configuration-visuals/publication-confirmation.png): focused **Review publication or rollback** button activated using Enter; the view displays target1 and expected revision2/generation7, with separate cancel and confirm controls. No publication request occurs merely by opening this review.
- [Denied](../../../test/fixtures/owned-configuration-visuals/denied.png): navigate to `?mode=denied`. The focused alert replaces private configuration and all controls. No editable credential or bypass control exists.
- [Publication conflict](../../../test/fixtures/owned-configuration-visuals/publication-conflict.png): use `?mode=conflict`, read1, review and confirm. A focused fixed alert requires a new publication read; publication controls and stale private data are removed.

The browser accessibility snapshot names the textbox **Saved revision number**, identifies native buttons and status/alert regions, and exposes no credential text. JavaScript inspection confirmed the completed status was the active element. Screenshots were visually inspected at the actual desktop viewport1919×822: native text, lists and controls are legible without overlap or truncation. This uses the existing unstyled management presentation; no design-system change is claimed. An attempted mobile viewport request did not change the embedded browser's actual `innerWidth`, so mobile verification is not claimed.

## Remaining acceptance

Authenticated deployment composition, registry discovery/first registration, revision listing, import creation and editing, current runtime readiness evidence and production Jev remain outside this slice. Browser fixture output is not installed/live product acceptance or an accessibility audit with assistive technology. THE-21 and #641 remain partially open.
