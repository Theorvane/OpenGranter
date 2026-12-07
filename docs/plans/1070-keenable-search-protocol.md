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

## Local main reconciliation (2026-12-07)

Reconcile PR #1072 head `7e3be367b26828edc741279d360d3b04a4b0dd3d` with main `0e3eb24389758daa12ebca83ec9a74761f9f8cde` using a local non-force merge. Preserve both independent acceptance and compatibility additions. Canonical JSON PR #1061 is merged as `1570c98decc682373e23bcc0530a9412bac0c023`, and GET PR #1067 as `a0c9c75fce7bb7d87d691cf13a1fefc8ffe04741`; corrected search codecs and the unchanged evidence helper are inherited from main. Earlier unmerged-helper wording records historical provenance only. Historical review/full-check evidence does not transfer to this reconciled tree. No production behavior changes are planned, so no new red test is required. Run synthetic Keenable, canonical JSON/GET and Linkup regressions and applicable document checks; defer the full suite and publication until the PM assigns a slot. All destinations remain inactive, all provider/runtime authority holds persist, and no live/provider access is authorized.

Reconciliation verification: Node 22.23.2 focused synthetic Keenable (11), JSON (16), GET (14) and Linkup (13) tests PASS 54/54 with zero failures/skips. Both strict TypeScript projects, focused Biome, planning documents/links/contracts/fixture secret scan and diff whitespace checks PASS. Dependencies were installed from the offline npm cache with lifecycle scripts disabled. Keenable production/test bytes are unchanged from the PR head; helper, shared rows/receipt and license match main exactly, helper SHA256 `4dcca989f91b4da3d8a1bb04d131aed2438cbbc83b43c6c50596d7bbcc39e823`. Full suite, hosted CI and fresh exact-candidate review remain pending; no remote writes or provider contact occurred. Shared AppleDouble pack-index errors were left untouched; reconciliation uses an independent-object private scratch clone.
