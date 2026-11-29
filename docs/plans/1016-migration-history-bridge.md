# Preserve published migration015 histories

## Issue and problem

- Issue: [#1016](https://github.com/Theorvane/OpenGranter/issues/1016), [THE-32](https://linear.app/theorvane/issue/THE-32), under THE-20 / Orca item238. This is prerequisite integration work in PR #1017.
- Independently published configuration #1013 and reservations #1017 both assigned version015. The current runner requires a contiguous complete bundle with exact SQL checksums. Renumbering an already applied source would strand its database or tempt destructive history edits.
- Inventory before changes: actual main `0208e8f4127095bc258e00594a85386520baa1d5` ends014. Configuration015 at `2698a3740325a301ffbde66e51e2e58d3571b292` has SHA256 `0fc59dcc29ef42edfdb8965931c881084f32e4ac26a703d8545015d84c1eabed`; reservation015 at `7b49b6cb439647e3f0d3090225bd303dbce2fc12` has SHA256 `7426bc4403dde6b164e0adde7611ac1982b05aac509e07d2c431e9d59670531c`.
- The retained local THE-18 PostgreSQL17.12 cluster was reopened at its original Unix socket and port55438, inspected read-only, then stopped. It contains only the postgres database and no user tables or schema_migrations. Existing tests use disposable schemas. No retained deployed history is available, no production database was accessed, and no deployed015 absence is inferred. Support both published histories regardless.

## Scope and expected behavior

- Preserve both original015 SQL bodies byte-for-byte. Canonical fresh installations apply configuration015, then an additive016 bridge. An already applied reservation015 keeps its original version, checksum and timestamp and applies the same016 bridge to add configuration storage.
- Bridge only the two known exact histories. Unknown/tampered checksums, partial or conflicting table families, missing bundle files and SQL/commit failures deny upgrade. Never reset a database, rewrite history or erase retained rows to make migration pass.
- Retain configuration revisions/publication/audit, IAM/catalog/usage/audit and reservation policy/intent/hold/accounting data. No provider contact, policy provisioning, inference activation or release of money occurs during migration.
- Out of scope: production inventory/access, deployment, activation, live probes, new reservation policy and full authenticated gateway implementation.

## Design

- Ship both original015 files in the trusted complete bundle; the source loader explicitly identifies the canonical015 and its single historical alternative. The migration runner accepts the exact alternative only as already-applied history, never as caller-selected execution authority. All other versions retain strict checksum validation.
- Append one016 SQL bridge which verifies the historical lineage and expected complete table family, creates only the missing family in the same transaction, and records016 without updating prior history. Empty/fresh/014 and configuration015 use the canonical path; reservation015 uses its preserved path. A reopened016 database validates both old and new checksums and performs no SQL migration.
- Prefer the explicit bridge to renumbering: retained installations may have applied either published body even though no such deployment is accessible here. Do not infer non-use from an unmerged PR or a clean local fixture. Avoid broad checksum bypasses and CREATE TABLE IF NOT EXISTS masking conflicting state.
- Dependencies: final integration, CI and review of #1017 use the actual merged base after independently approved core #1007, configuration #1013 and audit #1015. Bounded bridge preparation may proceed locally using the exact published SQL fixtures; do not update remote #1017 before the preservation contract/tests are coherent. No decision on production activation is implied.
- Update the durable reservation contract, acceptance scenarios and deployment/architecture migration guidance. Keep discovery, adapters and IAM behavior unchanged.

## TDD plan

- First RED: apply the complete integrated bundle to populated historical configuration015 and reservation015 databases through loadPostgresMigrationSources/applyPostgresMigrations; expect the existing duplicate manifest/history rejection before the bridge exists.
- Cover fresh and014 upgrade, original SQL checksums, exact retained schema_migrations rows/timestamps, configuration publication/audit, unknown started reservation holds/intents and existing usage/audit; verify both table families after upgrade.
- Cover unknown/tampered015, unsupported partial schema, extra/missing bundle files, failed bridge/ambiguous acknowledgment and short old bundles; deny without history/data changes or any provider calls. Reopen disk-backed databases, rerun migration and compare history/data exactly. Add a separate installed PostgreSQL case and distinguish it from embedded evidence.
- Implement the smallest strict historical-alternative metadata and additive bridge, then refactor with focused migration suites green. Run Node22 `npm run check`, installed PostgreSQL focused cases, document/secret/schema checks and independent exact-head review.

## Delivery

- Commit the English plan before production changes; retain initial/incremental RED logs and GREEN evidence. Keep this slice in existing #1016 / PR #1017, with THE-32 tracking and a link to this plan.
- Freeze the final integrated head, require fresh independent formal approval, current-base CI and all current rules/thread gates. An older review cannot authorize this integration head.
- Rollback disables owned admission while retaining the complete migration bundle, all data/history and reconciliation capability. A shorter pre016 binary must fail history validation; never down-migrate or release uncertain holds to roll back.
- Remaining risks: accessible local inventory is not a production attestation; installed tests do not prove operational deployment acceptance. Unknown historical variants require a separately reviewed bridge, not a permissive checksum exception.

## Preparation evidence before actual-base integration

- Plan commit8483544 preceded test/production changes. Initial public RED at33f012f: five cases, one immutable-fixture check passed and four failed for absent016/unsupported configuration015 history. Additional RED atc3c4895: nine cases, two passed and seven failed, including partial schema and uncertain bridge acknowledgment. Logs are retained outside the repository.
- Minimal bridge implementation259727b made all nine cases green without modifying either original015 body. Expanded shared suite atb9b2293 and follow-up workspace passed15/15 on disk-backed PGlite and installed PostgreSQL17.12, using only uniquely created schemas in the inventoried local fixture; connection reopen is separate from embedded disk reopen. Types pass. Final integrated full checks/review remain outstanding.
- The existing four-file migration/runtime/SSO selection initially reported30pass/4fail: one outdated runtime version list, two SSO fixtures bypassing schema_migrations and directly executing bridge SQL, and an obsolete latest-version expectation. Fixtures now use the real runner and preserve explicit latest016/historical014 assertions. An intermediate selection reported33pass/1fail for the remaining obsolete source count; it is corrected to16, without changing production or weakening checksum/history assertions.
- The complete bundle ships17 immutable SQL files but yields16 contiguous migrations: the explicitly identified second015 is historical evidence, never a second migration to execute. [ADR0010](../adr/0010-preserve-published-migration015-histories.md) records why that exception is retained.
- Broader fixture verification exposed setup shortcuts: twelve selected files initially reported194pass/96fail out of290 because raw SQL execution omitted tracked history; the same290 cases pass using a common production-runner fixture helper. Thirty existing setup call sites now use that helper without changing their business/security assertions.
- The preintegration full check then reported10,681 total /10,650pass /28fail /3existingconditional skips, retained as failure evidence. Twelve older fixtures independently enumerated both015 SQL files and therefore correctly hit InvalidMigrationSet; two source-loader assertions assumed every shipped file was a separate migration. They now use the canonical loader and explicitly assert preservation of both015 SQL bodies plus one historical alternative. A targeted36-case selection passed35 initially, with a removed test-local readFile dependency restored; its4-case gateway selection and strict types pass afterward. This is not final aggregate success. Re-run the full gate after actual-base integration and include all raw failure/GREEN evidence in PR #1017.
- Preliminary integration imports actual main `d5417aac96871efd40c397e7871d0edde72240aa` after approved1007/1013 merges. Documentation conflicts retain both sections; manifest/version fixtures retain canonical016 plus the one pinned historical015 alternative and existing historical014 coverage. Both original015 hashes are unchanged after resolution. Audit1015 is still independently under review; final #1017 validation/review must include its eventual actual merged base, not an unmerged audit head.
