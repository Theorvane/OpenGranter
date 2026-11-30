# Authenticated owned function calls and streams

## Issue and problem

- GitHub #1029; Linear THE-41, child of THE-20; Orca item283.
- Fresh origin/main 7b9b59a includes authenticated owned text streaming. Tool histories and function streams still deny before contact.

## Scope and expected behavior

- Compose the existing validated function definition, tool choice and continuation profile into both authenticated chat bases.
- Require explicit nonstream-function-v1 or function-stream-v1 administrator runtime approval. Existing text capabilities grant no function authority; stream authority grants no nonstream authority.
- Retain full model/transport/final-provider IAM, DefaultDeny, real quota/budget reservations, mandatory durable audit and per-attempt usage, freshness, cancellation and terminal barriers. Reuse existing registered adapters, including singleton-bounded OpenRouter.
- No replay after response start or uncertain billing. Withhold final usage/DONE on mandatory failure. No Jev activation, prompts shared with Jev, live provider calls, deployment or merge.
- Rich controls, operational provisioning, distributed revocation and full external-client certification remain parent work.

## Design

- Extend only gateway-owned runtime approval and owned composition, with a separate owned function-stream port in the common HTTP boundary. Share existing function framing/identity validation with its existing coordinator rather than nest another accounting lifecycle.
- Reuse parser and adapter validation for function definitions, structural tool-call identifiers and continuation matching. Arguments remain opaque strings under the existing function-stream contract; this gateway does not execute tools or infer JSON/schema validity or tool-dispatch permission. Unauthorized function requests are denied by current destination IAM and separate runtime capability approval.
- Preserve conservative admission, usage and cleanup semantics and all immutable migrations. No dependencies or new domain terms are needed.
- Coordinator approved additive tool/function-specific documentation edits in PRD, architecture, acceptance and OpenRouter compatibility, in separate commits. PR1027/1028 production/test/UI/viewer-contract files remain excluded. Rebase on latest main and obtain new exact-head independent review after any rebase.
- No unresolved product decision is converted into a requirement.

## TDD plan

- First RED: real authenticated loopback HTTP with actual persisted publication and explicit function approval returns failure instead of a validated function completion/stream.
- Cover both bases, direct and OpenRouter, continuations, separate capability denial, model/transport/final IAM, malformed and unauthorized function output, mid-stream cancellation, mandatory audit/usage failure, expiry and safe pre-contact fallback versus no replay after response start.
- Extract existing function delivery checks only after RED, then compose it into the owned lifecycle. Preserve current text tests.
- Run focused Node22 tests, canonical TMPDIR=/private/tmp npm run check, installed PostgreSQL gateway validation and hosted CI. Attribute independent formal sjungwon03-ai exact-head review separately.

## Delivery

- Commit plan before production code on feat/1029-owned-functions; record RED/GREEN and real validation below.
- Open PR to main as sjungwon03 and retain ownership through checks/review. Owner approval is required to merge.
- Rollback disables opt-in admission; preserve history, unknown usage and held liability. Fixture tests do not certify live providers or operational deployment.

## Verification evidence

- Plan5079c67 preceded production code on fresh main7b9b59a. Initial actual authenticated HTTP RED: nonstream returned503 (missing function runtime capability) and stream returned400 (closed function-stream boundary), each instead of200 (0pass/2fail); shared composition makes both bases and continuation histories pass.
- Expanded fixture corrections retained: IAM denial tests initially used slash-separated resources rather than the established model:/provider: names; a thrown secret error correctly failed closed rather than establishing a retryable timeout. Corrected fixtures use the actual IAM grammar and a bounded never-resolving pre-contact secret timeout, without changing production security behavior. Initial strict type errors from extracting delivery were corrected without weakening strictness.
- Embedded gateway/dispatch/managed-function focused suite106/106 PASS; later complete function/SDK selection30/30 PASS. Installed PostgreSQL17 gateway suite96/96 PASS on the existing isolated Unix-socket fixture, then fixture stopped. No live provider calls or retained schema resets; fixture schemas are created/dropped by the existing helper.
- Node22 strict types and planning/link/contract/fixture-secret checks PASS. Canonical embedded TMPDIR=/private/tmp npm run check PASS:10896 total/10892pass/0fail/cancel/4 existing conditional skips, plus all remaining gates and six pinned compatibility checks.
- No dependencies, license or migration changes; existing MIT notices and CLAUDE.md symlink preserved. Jev remains default-disabled without prompt transmission, deployment, activation or paid experiments.

- Rebased onto current main5115c67 after PR1027 merged; retained its discovery wording verbatim and appended the separately committed tool section. Rebased source0c4d431 passes canonical Node22.23.2 full npm run check with generic, reservation and migration installed PostgreSQL17.12 opt-ins:10901total/10899pass/0fail/cancel/2 existing conditional skips; types/lint/docs and all6 pinned gates PASS. Raw logs: /tmp/1029-full.log and /tmp/1029-full-rebased-installed.log; installed fixture stopped. This following evidence-only commit does not change tested production or test bytes.
- PR1028 remains open at the last base refresh. All its production/test/UI/viewer-contract files and all PR1027 production/test files remain untouched by this diff. Fresh hosted CI and independent exact-head sjungwon03-ai formal review remain required; no merge authority is inferred.

- Independent sjungwon03-ai COMMENT review6106410261 at5724aea found no blocking implementation findings and independently passed111 focused,30 function/SDK,482 relevant and2 opaque-argument probes; its full Node26 embedded run passed10901total/10897pass/0fail/4skips, separately from author installed evidence. Corrected its nonblocking contract-schema nit to list all four approved capability literals; documentation-only validation passes, with new-head hosted CI and formal approval still required.

- PR1028 subsequently merged as mainb02efd4548237f8f2c29d50c31711e325745d577. Rebased again as required; range-diff confirms all6 feature commits replayed unchanged, with no excluded production/test/UI/viewer-contract files in the feature diff. Rebased source499141895b590f09acee160426823cea4b965733 passes the canonical Node22.23.2 full check with all three installed PostgreSQL17.12 opt-ins:10907total/10905pass/0fail/cancel/2 existing conditional skips, plus types/lint/docs and all6 pinned compatibility gates. Raw log: /tmp/1029-full-final-base.log; fixture stopped. This following evidence-only commit changes no tested production/test bytes; new exact-head hosted CI and formal review remain required, and earlier head approvals/results are not reused as final-head evidence.
