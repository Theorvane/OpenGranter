# Installed owned gateway composition

## Issue and problem

Issue #1037, THE-53 under THE-20. Offline verification at c7b1ea8 found the documented installed executable selected only the legacy dual-route handler. The reviewed owned handler existed but could not be selected through that executable.

## Scope and expected behavior

Add explicit OPENGRANTER_ROUTING_MODE=owned selection at the existing entry point. Absent mode and explicit legacy retain the existing createGatewayPorts factory and legacy routing. Unknown modes fail before deployment-module import. Owned mode requires a separate createOwnedGatewayPorts factory implementing the existing reviewed owned-handler ports plus a connection factory. Missing factories/ports fail startup; invalid, missing or stale runtime evidence fails closed at the existing request boundary. Never fall back to legacy on owned failures.

No new trust source, credentials, default quota, health policy, schema, provider destination or production provisioning. Preserve all model/transport/final-provider IAM, Default Deny, real admission, audit/accounting, cancellation and no uncertain replay. No deployment, live calls, paid calls or merge. Broader release acceptance stays open.

## Design

Reuse the shared migrated connection/server ownership helper in postgres-gateway-runtime.ts, composing createPostgresOwnedChatHandler through createNodeRequestServer. Enumerate reviewed handler ports; the executable retains host/port/clock/request-ID authority. Select the existing process lifetime wrapper and owned factory only through validated environment mode. Deployment code remains trusted code; source/key/health/settlement resources remain deployment-owned, as today.

An automatic mode inferred from factory presence was rejected because it could change default routing silently. A new executable/image was unnecessary because the supported artifact already includes src and the existing entry point. No genuine new trust/provisioning decision is required by this interface-only composition; stop and ask the coordinator if one emerges.

Update service and owned-runtime contracts, service/container guides, PRD, architecture, acceptance and compatibility evidence. No glossary or ADR change: existing domain terms and decisions apply.

## TDD plan

First RED: process selection tests show explicit owned mode still invokes legacy bootstrap or accepts an unknown mode. Then compose the minimum selection/runtime wrapper. Verify missing factory/ports, executable-owned overrides, legacy default, real loopback authentication, current IAM/Default Deny, approval/health fail-closed, durable reservation/audit/usage and cleanup using the existing fixture profiles. Verify a copied production-only runtime with the real entry point and disposable installed PostgreSQL; synthetic provider fetches never transmit externally. Preserve API/library, installed artifact, hosted and independent-review evidence separately.

Run focused tests, Node22 npm run check and relevant installed probes. Record actual RED/GREEN, artifact hashes/platform, checks and remaining risks below and in the PR. Ask coordinator to arrange independent sjungwon03-ai review; do not formally approve or merge.

## Delivery

New issue-numbered branch from actor-verified main, plan before tests/implementation, one review-ready PR linked here. Rollback removes the opt-in mode while retaining complete migrations and durable history/uncertain holds; never reset the database or replay uncertain calls. Production approval/health/key/limits/invoice provisioning and container/live acceptance remain open.

## Verification evidence

- RED: two service selection regressions failed 2/2: unknown mode imported bootstrap and explicit owned mode invoked the legacy factory. An initial test harness left a legacy listener pending and was stopped; adding a shutdown signal made the expected assertion failures reproducible before implementation.
- GREEN: focused service/process/runtime suite 35/35; installed production-only artifact probe 1/1 with both compatible bases, exact completion bytes, durable usage/reservations/audit, missing/invalid/expired approval, missing/stale health, Default Deny/explicit Deny, mandatory audit failure, legacy default and clean shutdown. The first installed fixture returned429 because its copied fixed-epoch quota expiry was already expired under the real executable clock; correcting only the fixture timestamp made it pass.
- Canonical full gate: PATH=/opt/homebrew/opt/node@22/bin:$PATH TMPDIR=/private/tmp OPENGRANTER_MIGRATION_TEST_SOCKET=/tmp/the53-pg.6rf0Si npm run check exited0: 11014 total, 11010 pass, zero fail/cancel, four existing conditional skips (two macOS descendant cases and two separate database-URL opt-ins). Type checking, lint, planning/link/secret checks and six pinned compatibility gates passed. The first default macOS /var temporary-directory full attempt produced five existing Codex-auth canonical-path failures and was stopped; the canonical-path focused auth run passed13 with2 platform skips before the successful full gate. No test was weakened.
- Installed artifact source: this branch based on actor-verified main c7b1ea8c1a0b91868c4aaedc6f29bc9cf29f20f3. Darwin25.5.0 arm64, Node22.23.2, npm11.19.1, disposable PostgreSQL17.12. Canonical full-run runtime.tar.gz SHA256110022dace40af4b598ae79db62e436c9d8c63f367d705386305719550d9d26a; lock SHA256327fd53249778d5f6649a0dc5023ea68599c936e4ad33f71d75f43d42a13869d. The test copies runtime allowlisted paths, runs npm ci --omit=dev --ignore-scripts --offline --no-audit --no-fund, archives/extracts the result, then launches scripts/start-gateway.ts from that extraction with sanitized environment. Only loopback synthetic provider HTTP and a disposable local PostgreSQL socket are used; all schemas/processes/temp artifacts are cleaned. Archive timestamps mean different builds have distinct hashes; no reproducible-image or signed-supply-chain claim.
- Hosted and independent-review evidence remain separate and will be linked from the PR; broader container/base-digest, production provisioning, distributed/client and live acceptance remain open.

## Current-main integration (THE-54)

The readiness follow-up integrates actual main b60778322b32f6275e92680b7057b4ab3d862272 into the existing reviewed head 4838d8be1467958bcde8f23270c19f2ca4aae411 with a two-parent merge, without rewriting history. The sole conflict is adjacent independent sections at the top of docs/architecture.md; preserve both the installed-owned composition and main's configuration revision navigation section. All unrelated main production, fixture and documentation changes remain intact. No production behavior, policy, schema or authority decision is changed, so no new production regression test is warranted; repeat existing canonical checks and extracted production-only installed PostgreSQL/synthetic-loopback artifact verification. The old review and old artifact/CI hashes remain evidence for their original head only. Record fresh exact-head local, hosted and independent COMMENT evidence in THE-54 and the PR; no approval, merge-to-main, deployment or live call is authorized.
