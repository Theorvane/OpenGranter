# Keenable explicit search protocols

## Issue and problem

- Issue: #1070 / THE-93, parent THE-85, shared THE-70 under THE-55; sole existing adapter owner.
- Source `cd65d6485788dfc7828f06c1147cdea207b28322` MIT `services/search.ts` and `providers/keenable.ts` prove distinct anonymous and authenticated paths. Current runtime has no approved endpoint bridge; this is pure offline protocol work.

## Scope and expected behavior

- Preserve all57 evidence rows and source media52 `keenable-search` integer flags/NULL key/empty endpoint. Same-platform credential identity never assigns a key or proves anonymous mode, health, entitlement, retirement or readiness. All migration destinations inactive.
- Explicit versioned administrator PROPOSAL chooses anonymous `/v1/search/public` or authenticated `/v1/search` at fixed source origin, with `X-Keenable-Title: freellmapi` and header names only. No secret lookup, sentinel inference, network or routing grants.
- Exact alias, general topic, no answer; full serialized input/query/wire/response/field/raw-row/URL/projection bounds. Preserve source slice-before-map, fallback title/content, entity decoding and generated rank. URLs unfetched untrusted data; require explicit authority before parsing.
- Unknown usage/cost; no invoker, admission, IAM, accounting/cancellation or held Backend registry/bridge/importer/017 edits. No upstream calls, activation or deployment.

## Design

- One provider-local pure codec with immutable private capture and full profile/row/request fingerprints, which are data provenance ONLY, not HMAC/approval.
- Reuse SAME PATH `source-media-evidence.ts` verbatim from unmerged PR1061 historical4b; helper unchanged by JSON9c fix. Do not fork or modify dependencies.
- Parallel MCP/REST remains separate subsequent work; explicit source modes avoid secret-driven implicit routing. Current API validity and runtime authority remain unresolved.
- Contract `contracts/source-keenable-search-protocol.md`, acceptance and OpenRouter compatibility note must state pure codec limitations; no new PRD/runtime behavior or ADR/glossary decision.

## TDD plan

- First source-derived synthetic request/response test fails missing provider module, then exact anonymous/authenticated framing and fallback normalization pass.
- Deny unsupported topic/answer/alias/mode/extra fields, malformed authority/backslash/userinfo/control URLs, malformed native response, UTF8/serialized/projection bounds, forged captures and mutation; preserve unknown usage and source partial results.
- No recorded upstream fixtures. Run scoped Node tests, strict/lint and exact-tree Node22 `npm run check`; no broad rerun absent new source/failure.

## Delivery

- Issue and plan before code; tests RED, smallest implementation GREEN, meaningful malformed-boundary regressions and fullcheck before PR.
- Freeze independent PR/head, retain CI/fix ownership and coordinator-exclusive review. Removing this unintegrated codec rolls back code only; production/staged secrets unchanged.
- Verification: missing-module RED retained at `/tmp/the55-1070-red.log`; initial fixture setup corrected to required captured-evidence/byte-response API, not a weakened contract. Eleven focused tests GREEN, strict/Biome and planning PASS. Exact-tree Node22 fullcheck PASS (11032 PASS, 0 FAIL, 6 SKIP; 11038 total; baseline53 warnings/215 infos; six pinned schemas PASS); source/tests/helper/license unchanged during run, baseline warnings retained. Full THE-55 parity remains active, Backend integration safety-held.
