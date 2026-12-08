# Inactive Gemini 3.5 Flash-Lite candidate

## Issue and problem

- Issue: #1046; Linear THE-63, child of THE-55; coordinator item362.
- Public documentation retrieved 2026-12-01 announces that requests for `gemini-2.5-flash` route to 3.5 Flash-Lite from December 1. This is documentation evidence, not observed account behavior. `gemini-2.5-flash-lite` remains separate.
- Fresh personal-actor GitHub read: main `bfe14a84991b1abf4b66b0549c6d3550eb7523a6`; historical PR1042 OPEN/APPROVED at `decd7a14cc69e350bfac36023d7a9a8808d3a254`, seven successful checks. This branch starts from main; no historical PR or inventory bytes are changed.

## Scope and expected behavior

- A separate versioned inert manifest and pure offline request preview, with synthetic source-document-derived regressions. No transport, credentials, registration, activation or imported-source alias.
- Explicit stable requested model `gemini-3.5-flash-lite`, fixed Google origin, nonstream plain text only. Reject unsupported caller intent, final assistant turns and unrecognized controls. Allowed thinking levels: minimal, low, medium, high; default minimal is near-off, not zero thinking.
- No changes to bootstrap/UI/Infra or shared adapter. No issuer trust, grants, live or metadata calls, merge or deployment. Full model/transport/final-provider IAM remains mandatory for any future integration.

## Design

- See [contract](../../contracts/gemini35-offline-candidate.md) for exact official links, API delta, evidence and unresolved accounting/authorization requirements.
- Existing fixed Google adapter forwards sampling controls and candidateCount, accepts final model turns and drops modelVersion from completion projection; URL substitution cannot establish compatibility. Its function path uses thinkingBudget=0 and is out of scope. Existing text normalization rejects thought/signature parts and unfamiliar finish reasons; no response compatibility certification is claimed.
- Chosen alternative: an offline-only preview that cannot invoke the existing adapter. Runtime integration requires separate authority, evidence retention and response adaptation; no shared-source coordination needed for this isolated module.
- Open decisions: exact effective version attestation, account entitlement/region/project quotas, comprehensive billable ceiling and authoritative settlement, response thought/signature handling and THE61 injected-transport cleanup. THE60 hold persists. Full parity/provenance gaps, including models-363 null/empty/withheld ambiguity, persist.

## TDD plan

- First test imports the absent pure module: expected module-not-found RED. Then verify documented request rejection and fixed request generation through its public boundary, without network fixtures.
- Test valid conversion, all allowed thinking levels, sampling/budget/tool/stream/alias rejection, final turn/empty input, unknown fields, byte/message/output boundaries and safe errors. Verify usage normalization retains absent usage separately using the existing public normalizer.
- Smallest implementation: isolated immutable manifest and strict pure preview, never wired into dispatch.
- Run focused tests, formatting, typecheck and `npm run check`; preserve failed results honestly.

## Delivery

- Separate issue-numbered branch/PR, English artifacts and synthetic evidence; independent review exclusively through coordinator.
- Rollback deletes only the isolated preview/manifest and documentation. No production behavior or inventory migration is introduced.
- Shared coordinator346 ledger remains zero calls/USD0. The four-call budget is not authorization; absent whole-cost ceiling or exact-model evidence blocks live work.

## Verification evidence

- Initial absent-module RED: `/tmp/item362-red.log`. Additional meaningful boundary RED: coerced role object was accepted, producing a missing-expected-exception assertion in `/tmp/item362-role-red.log`; strict string-role validation fixes it.
- Final focused GREEN: 24/24 synthetic tests, zero failures/skips. Strict TypeScript passes; focused Biome formatting/lint passes without new diagnostics. Planning/link/contract/fixture-secret scan passes. Full `npm run check` is in progress; no full-pass claim yet.
- Host Node26.8.2 differs from repository Node22 target; hosted CI is separately required. No recorded live fixtures, effective-version/account evidence, inference calls or authoritative billing evidence exists.
- Exact REST reference follow-up: uppercase native thinkingLevel enums differ from lowercase guide/caller spelling. Five existing wire assertions were strengthened and failed as expected (19 pass/5 fail, `/tmp/item362-native-enum-red.log`); strict validated caller values now map to MINIMAL/LOW/MEDIUM/HIGH. Previous HEAD review/CI cannot transfer automatically to this correction.
