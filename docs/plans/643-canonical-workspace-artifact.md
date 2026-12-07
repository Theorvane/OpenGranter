# Canonical workspace artifact

## Issue and problem

Issue #643 and legacy PRs #868 and #799. The fixed product profile names a retired browser entry. The existing canonical listener already verifies a digest but its artifact integration test builds the catalog-only entry.

## Scope and expected behavior

Build a deterministic browser module for the canonical Operations session, publish to a new file, and report the digest and byte count. The public entry renders the existing signed-out boundary. The module exports the existing trusted mount and does not acquire a session or expose a global API. Use the existing pinned listener for offline integration.

## Design

Reuse the restricted browser builder and exclusive hard-link publication. The fixed profile selects only the canonical entry and supplies no caller-provided source grants. Verify exact bytes through the existing owned loopback read-only listener and test re-publication rejection.

## TDD plan

Make the owned artifact test consume the fixed profile, expecting failure on the missing command. Check deterministic outputs, receipt metadata, existing path preservation, and signed-out module execution. Run focused browser build and bootstrap tests and the full repository check.

## Delivery

Publish the source change for exact-head independent review and CI. Compare the remaining historical ancestry before disposing of #868 or #799. No deployed or installed acceptance is claimed.
