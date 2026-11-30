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
- Reuse parser and adapter validation for declared function names, tool-call identifiers, complete JSON arguments and continuation matching; provider output cannot introduce an undeclared function.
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

- Pending implementation and validation.
