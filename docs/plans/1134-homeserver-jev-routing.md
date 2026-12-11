# Homeserver Jev Choice Routing for Owned Provider Routing

## Issue and problem

- Issue: [#1134](https://github.com/Theorvane/OpenGranter/issues/1134), Linear `THE-181`.
- OpenGranter's ADR 0009 owned-routing core already contains a Sanhouse homeserver Jev transport (`src/routing/sanhouse-choice.ts`) and research strategy (`src/routing/owned-strategy.ts`) targeting `https://jev.sanhouse.kr/v1/decisions`, but end-to-end owned routing cannot use it:
  1. `src/gateway/postgres-owned-chat-handler.ts` never constructs or passes `createJevStrategy` to `invokeOwnedRoute`.
  2. `src/configuration/owned-configuration.ts` hard-locks `strategy: 'administrator-priority'` and `research.enabled: false` under `schemaVersion: 1`, with no attested Jev credential reference, configurable concentration/margin thresholds, or per-candidate descriptions.
  3. Key safety and craft gaps remain compared with production open-source Jev routers (`BillionsBobby/JevRouter`, `gargpratyush/jev-router`, `prismhq/jev-router`, `0xNatoshi/jev-codex-router`, `yusukebe/hono-jev-router`, `dominicrico/jev-router`, `robertn702/reasoning-router`): no bounded/credential-redacted request state shaping, no tool-continuation bypass, no candidate descriptions in `state`, no single-candidate short-circuit, and no response-body byte cap in `createSanhouseTransport`.

## Scope and expected behavior

- **In scope:**
  - Owned Routing track only (ADR 0009): wire `createJevStrategy` + `createSanhouseTransport` into `src/gateway/postgres-owned-chat-handler.ts`, `src/gateway/postgres-gateway-runtime.ts`, and `src/gateway/gateway-service.ts`.
  - Backward-compatible `schemaVersion: 1` extension in `src/configuration/owned-configuration.ts` (and display client/panel compatibility in `src/management/owned-configuration-client.ts` / `src/management/owned-configuration-panel.ts`):
    - Route `strategy`: `'administrator-priority' | 'jev-research'`.
    - Route `research`: `{ enabled: boolean, environment: 'research', sharePrompt: boolean, credentialRef?: string, minProbability?: number, minMargin?: number }`. `administrator-priority` continues to require `enabled: false` and no `credentialRef`; `jev-research` with `enabled: true` requires a deployment-attested `credentialRef` in `registry.jev` (`origin: 'https://jev.sanhouse.kr'`).
    - Optional bounded per-candidate `description` (trimmed, 1..256 chars, no control characters).
  - Pure request-state shaping and sanitization module (`src/routing/jev-request-state.ts`):
    - Bounded recent messages (`maxMessages: 8`, `maxCharsPerMessage: 2000`, `maxTotalChars: 8000`), image parts collapsed to `"[image]"`, harness noise tags (`<system-reminder>`, `<current_datetime>`, `<environment_context>`) stripped, credential/secret redaction (PEM private keys, JWTs, `sk-/pk-/rk-`, `gh[pousr]_`, `AKIA/ASIA`, `Bearer`/`Basic` tokens, named secret assignments, URL credentials).
    - Structured non-prompt signals (`hasTools`, `hasImage`, `messageCount`, `estimatedContextTokens`, `isToolContinuation`, `requestedMaxOutput`).
    - Explicit tool-continuation detection (`lastMessage.role === 'tool'`).
  - Strategy & transport hardening (`src/routing/owned-strategy.ts`, `src/routing/sanhouse-choice.ts`, `src/routing/owned-route.ts`):
    - HTTPS-only origin assertion for `https://jev.sanhouse.kr/v1/decisions`, `redirect: 'error'`, zero automatic retries, bounded timeout (`1..3000ms`), bounded response body cap (`<= 64 KiB` before `JSON.parse`).
    - Single-candidate short-circuit (`candidates.length === 1` skips Jev HTTP call and credential resolution).
    - Tool-continuation short-circuit (skips Jev HTTP call on `role === 'tool'` continuations to avoid mid-turn model flips and prompt-cache churn).
    - Configurable concentration/margin thresholds (`minProbability` default `0.7`, `minMargin` default `0.2`) while keeping `license: 'CC-BY-NC-4.0'`, `commercial_use_authorized: false`, `action_authorization: false`, `probabilities_calibrated: false`, `truncated: false`, and exact `choice === options[index]` checks without re-normalizing probabilities.
    - Explicit deployment `environment: 'research'` gate (`jevEnvironment` defaults to `'production'`, making zero Jev calls unless explicitly enabled in `'research'` mode).
    - `sharePrompt: false` safe default; deterministic fallback to `administratorOrder(eligible)[0]` on any failure, timeout, invalid schema, unknown option, or threshold miss; nonsecret audit attribution preserved.
- **Out of scope:**
  - Modifying legacy `catalog_routes` or `src/routing/jev-managed-routing.ts` (hosted TypeSafe path).
  - Database schema migrations (remains `schema_version = 1` in `owned_configuration_revisions`).
  - Hardcoded virtual model aliases (works on any administrator-published owned route alias).
  - Live service mutations (`freellmapi`, `https://llm.sanhouse.kr/management`, LXC 125) or live secret-bearing Jev tests.
- **Permission, secret, usage, and audit effects:**
  - Model (`llm:InvokeModel`), transport-provider (`llm:UseProvider`), and final-provider (`llm:UseProvider`) IAM, automatic health, capability bounds, and atomic durable reservations remain strictly enforced before Jev is called.
  - Jev credentials are attested references resolved at runtime only and never enter logs, audit events, errors, or management UI display projections.
  - Existing `owned-selection-started` and `owned-selection` audit events record nonsecret provenance (`strategy: 'jev-research'`, `selection: 'strategy' | 'deterministic-fallback'`, selected `candidateId`), never raw prompts or Jev response bodies.

## Design

- **Flow:**
  1. `postgres-owned-chat-handler.ts` authenticates the principal, loads the published `OwnedConfiguration` + `RuntimeApproval`, runs `attestOwnedConfiguration` (including `registry.jev` attestation when Jev is configured), filters IAM + health + capability/size bounds (`boundedRequest`), and acquires atomic durable reservation.
  2. For routes with `strategy: 'jev-research'`, the handler builds sanitized `JevRequestState` via `buildJevRequestState`, wraps `createSanhouseTransport` with request-cancellation propagation and exact `credentialRef` verification, and passes `createJevStrategy` into `invokeOwnedRoute`.
  3. `invokeOwnedRoute` projects frozen eligible `StrategyCandidate` metadata (including optional `description`), emits `owned-selection-started`, runs the strategy (which short-circuits when disabled, production-gated, single-candidate, or tool-continuation), validates membership in the eligible set, falls back to `administratorOrder(eligible)[0]` on any failure/miss, emits `owned-selection`, and invokes the selected provider with existing replay/usage/settlement barriers.
- **Alternatives considered:**
  - *Bumping to `schema_version = 2` with migration 019:* rejected because all new route/candidate/registry fields are optional and backward-compatible with existing `schema_version = 1` revisions and strict existing tests.
  - *Post-call IAM filtering (as in `BillionsBobby/JevRouter`):* rejected because OpenGranter's security invariants require filtering unauthorized destinations before any external decision call so unapproved destinations are never disclosed or offered.
  - *Multi-question `/v1/systemone` payload:* rejected because the homeserver gateway (`https://jev.sanhouse.kr/v1/decisions`, `dhtocks/malkuth-2b`) accepts only the single-Choice `{"state", "instruction", "options"}` schema.
- **Open decisions / future follow-ups:**
  - Optional per-route fail-closed mode on Jev outage, circuit breaker, shadow mode, and warm-cache stickiness remain future follow-ups after homelab observation.
  - Management registration UI controls for editing `jev-research` settings remain read-only/separate from this slice.
- **Updated documentation:**
  - [docs/architecture.md](../architecture.md)
  - [docs/contracts/owned-provider-routing.md](../contracts/owned-provider-routing.md)
  - [docs/contracts/owned-route-configuration.md](../contracts/owned-route-configuration.md)

## TDD plan

- **First failing tests (RED):**
  1. `test/jev-request-state.test.ts` — fails with missing module before implementing `src/routing/jev-request-state.ts`; verifies bounded recent messages, image placeholder collapsing, harness tag stripping, secret/JWT/PEM/Bearer/API-key redaction, `sharePrompt: false` omission, structured signals, and `role === 'tool'` continuation detection.
  2. Expanded `test/sanhouse-strategy.test.ts` — fails before hardening `sanhouse-choice.ts` and `owned-strategy.ts`; verifies bounded 64 KiB response cap, HTTPS-only endpoint validation, configurable `minProbability`/`minMargin`, single-candidate short-circuit (0 HTTP/secret calls), tool-continuation short-circuit, candidate `description` inclusion, and sanitized request state delivery.
  3. Expanded `test/owned-configuration.test.ts` — fails before schema extension; verifies valid `strategy: 'jev-research'` with attested `registry.jev` credential ref, optional `minProbability`/`minMargin`, bounded candidate `description`, and rejection of unattested/missing Jev credential refs, invalid thresholds, control-char/oversized descriptions, and `administrator-priority` with `enabled: true`.
  4. New `test/owned-jev-gateway.test.ts` — fails before wiring `postgres-owned-chat-handler.ts`, `postgres-gateway-runtime.ts`, and `gateway-service.ts`; verifies end-to-end mocked Sanhouse Jev selection across direct + OpenRouter candidates, IAM pre-filtering before Jev, `sharePrompt: false` vs `sharePrompt: true` redaction, single-candidate bypass, tool-continuation bypass, production-gate zero calls, timeout/oversized/malformed deterministic fallback, nonsecret audit receipts, and `OPENGRANTER_JEV_ENVIRONMENT` validation in `gateway-service.ts`.
- **Implementation & refactoring (GREEN):**
  - Implement minimal clean TypeScript modules passing strict `tsc`, Biome, and all focused tests.
  - Refactor for clarity while keeping all tests green.
- **Full verification:**
  - Run `npm run check` (`typecheck`, `lint`, full `test` suite, `scripts/check.py`, `compatibility:check`) on Node 22 and confirm 0 failures.

## Delivery

- **Implementation steps:**
  1. Create branch `feat/1134-homeserver-jev-routing` off `origin/main` and commit/prepare plan.
  2. Write red tests and record expected failures.
  3. Implement `jev-request-state.ts`, harden `sanhouse-choice.ts` & `owned-strategy.ts` & `owned-route.ts`, extend `owned-configuration.ts` & management display client/panel, and wire `postgres-owned-chat-handler.ts`, `postgres-gateway-runtime.ts`, and `gateway-service.ts`.
  4. Update architecture and contract docs.
  5. Run full `npm run check`, verify clean formatting, push branch, and open ready-for-review PR referencing `Closes #1134` and `THE-181`.
- **Risks and rollback:**
  - Risk: `dhtocks/malkuth-2b` reports `probabilities_calibrated=false` and `CC-BY-NC-4.0`; mitigated by keeping `jevEnvironment` defaulted to `'production'` (closed), requiring explicit opt-in `'research'` mode + attested credential ref, and falling back deterministically on any error or threshold miss.
  - Rollback: set route `strategy` back to `'administrator-priority'` / `enabled: false` or omit `jevEnvironment: 'research'`; no database schema migration to revert.
- **Verification evidence:**
  - **RED:** Ran `node --experimental-strip-types --test test/jev-request-state.test.ts test/sanhouse-strategy.test.ts test/owned-configuration.test.ts test/owned-jev-gateway.test.ts` before production edits:
    - `test/jev-request-state.test.ts` failed with `ERR_MODULE_NOT_FOUND` (`src/routing/jev-request-state.ts` missing).
    - `test/sanhouse-strategy.test.ts` failed with `SyntaxError` (`DEFAULT_SANHOUSE_MAX_RESPONSE_BYTES` not exported from `src/routing/sanhouse-choice.ts`).
    - `test/owned-configuration.test.ts` failed on the new `jev-research` / attested `credentialRef` / candidate `description` case while all 22 existing cases passed.
    - `test/owned-jev-gateway.test.ts` failed on all 5 new gateway & `OPENGRANTER_JEV_ENVIRONMENT` cases.
  - **GREEN (focused):** `npm run typecheck` passed; `node --experimental-strip-types --test test/jev-request-state.test.ts test/sanhouse-strategy.test.ts test/owned-routing.test.ts test/owned-configuration.test.ts test/owned-configuration-panel.test.ts test/owned-configuration-registration.test.ts test/owned-jev-gateway.test.ts test/gateway-service.test.ts` passed **162/162** (0 failures).
  - **Changed-file Biome:** `npx biome check` across all 15 changed/added source and test files passed with 0 errors and 0 warnings.
  - **Full `npm run check`** (`TMPDIR=$(realpath /tmp) npm run check` on Node `v22.23.2`): exited 0 — `typecheck` passed, `lint` passed, `npm test` passed **11,740/11,773** (0 failures, 0 cancellations, 33 environment-gated skips), `python3 scripts/check.py` passed, and all 6 pinned OpenRouter schema compatibility checks passed. No live Jev or provider calls were made.

## Review remediation (`#6300862511` on `6467ec69`)

- Addressed all 8 findings (2 High, 2 Medium, 4 Low) from `sjungwon03-ai` independent review `#6300862511` via strict RED -> GREEN regression tests:
  1. **High 1 (ReDoS & lazy state):** Replaced backtracking regexes in `src/routing/jev-request-state.ts` with linear $O(N)$ tag/PEM scanners and disjoint non-overlapping boundaries; switched `src/gateway/postgres-owned-chat-handler.ts` + `src/routing/owned-strategy.ts` to lazy `resolveRequestState` evaluated only after enablement, `research`, multi-candidate, and continuation gates. RED reproduced `812.2 ms` on `"password-".repeat(600)`; GREEN completed all 5 adversarial stress payloads (including `"password-".repeat(2000)` and `"a-".repeat(20000)`) in `10.1 ms` total.
  2. **High 2 (Approved-registry UI parity):** Kept `registry.jev` validation in `parseApprovedRegistry` and attestation in `attestOwnedConfiguration` while omitting `jev` from `discoverApprovedConfigurationRegistry` so `readRegistrationRegistry` and `mountConfigurationRegistration` ("Create new revision" / "Copy revision to draft") stay intact and Jev credential refs never enter the browser. RED failed (`'unavailable' !== 'ready'`); GREEN passed.
  3. **Medium 1 (Abort & UTF-8 stream cleanup):** Checked `signal.aborted` before `resolveSecret`, attached `{ once: true }` `abort` listener cancelling `reader` on stalled mid-body streams, and cancelled `reader` on invalid UTF-8 / read errors before releasing lock. RED failed (`1 !== 0` on pre-abort); GREEN passed all 3 subcases.
  4. **Medium 2 (Redaction coverage & `tool_calls`):** Added `og1_`, `AIza`, `github_pat_`, quoted multi-word assignments, multi-pair `Cookie`/`Set-Cookie`, unclosed PEM blocks, nested harness tags, `content === ''` tool-call summary fallback, and `isRecord` guard on malformed `tool_calls` entries. RED failed both suites; GREEN passed.
  5. **Low 1 (Unicode format/separator controls & client parity):** Rejected `\p{Cf}` and `\u2028`/`\u2029` in `candidateDescription` (server & client) and mirrored `administrator-priority` `credentialRef` rejection in `owned-configuration-client.ts`. RED failed (`201 !== 400`, `'ready' !== 'unavailable'`); GREEN passed.
  6. **Low 2 (Legacy `promptText` cap):** Bounded standalone legacy `promptText` redaction in `src/routing/owned-strategy.ts` to 8,000 chars (64 KiB pre-scan cap). RED failed; GREEN passed.
  7. **Low 3 (Strict canonical endpoint):** Required `endpoint === SANHOUSE_DECISIONS_URL` in `validateSanhouseEndpoint` so `:443`, `/v1/../v1/decisions`, and `https://@jev.sanhouse.kr/v1/decisions` throw. RED failed; GREEN passed.
  8. **Low 4 (IEEE-754 margin boundary):** Kept conservative fail-closed behavior at `[0.6, 0.4]` with `minMargin: 0.2`, explicitly documented in code and `docs/contracts/owned-provider-routing.md`, and covered by unit test.
- **Focused GREEN:** `npm run typecheck` passed; 8 focused suites passed **170/170** (0 failures); `npx biome check` on all changed TS files reported 0 errors and 0 new warnings.
- **Full `npm run check`** (`TMPDIR=$(realpath /tmp) npm run check` on Node `v22.23.2`): exited 0 — `typecheck` passed, `lint` passed, `npm test` passed **11,748/11,781** (0 failures, 0 cancellations, 33 environment-gated skips), `python3 scripts/check.py` passed, and all 6 pinned OpenRouter schema compatibility checks passed. No live Jev or provider calls were made.

## Incremental re-review remediation (`#6301328127` on `8bb3dfc3`)

- Addressed all 3 remaining findings (2 Medium, 1 Low) in `src/routing/jev-request-state.ts` via strict RED -> GREEN regression tests in `test/jev-request-state.test.ts`:
  1. **Medium 1 (Nested quoted secret assignment regression & quoted edge cases):** Replaced `ASSIGNMENT_PATTERN` with `redactSecretAssignments` matching only key + separator (`ASSIGNMENT_KEY_PATTERN`) so non-secret quoted values are never consumed; linearly scans quoted, escaped-quoted (`\"...\"`), unclosed-quote (to EOL/EOF), arbitrary-length (`>512` chars), and bare secret values in strict $O(N)$ time. RED reproduced leak on `{"content": "please check password=supersecret123 now"}`; GREEN passed all 8 cases.
  2. **Medium 2 (Residual $O(N^2)$ in `stripHarnessTags` / `redactPemBlocks`):** Bounded tag closing search in `stripHarnessTags` to `MAX_HARNESS_TAG_INNER_LEN` (`20` chars, breaking early on `<`) and bounded PEM header inspection in `redactPemBlocks` to `MAX_PEM_LABEL_LEN + keySuffix.length` (`56` chars) using zero-allocation chunk slicing. RED reproduced `904.8 ms` on `"<".repeat(60000) + ">"`; GREEN ran all 7 adversarial inputs plus 4x 60 KB `buildJevRequestState` in `11.1 ms` combined.
  3. **Low 1 (Whitespace-only assistant content):** Trimmed string `content` before checking length in `extractMessageText` so `content: '   \t\n  '` with `tool_calls` falls through to `[tool_calls: ...]`, matching array content. RED failed (`''` vs `'[tool_calls: write_patch]'`); GREEN passed.
- **Verification:** `npx biome check src/routing/jev-request-state.ts test/jev-request-state.test.ts` (0 errors, 0 warnings); `npm run typecheck` PASS; focused Jev suites **28/28** PASS; full `TMPDIR=$(realpath /tmp) npm run check` exited 0 — `typecheck` PASS, `lint` PASS, `npm test` **11,749/11,782** PASS (0 failures, 0 cancellations, 33 environment-gated skips), `python3 scripts/check.py` PASS, `compatibility:check` 6/6 PASS.

## Incremental re-review remediation (`#6304763559` on `3290df11`)

- **Medium (bare-value delimiter regression):** `isBareValueDelimiter` no longer treats `&`, `)`, or `]` as bare-value terminators, restoring the parent head's coverage (`[^\s"',;}]`). Secrets that start with, contain, or end with these characters are now fully redacted. In query-string input such as `a=1&password=hunter2Secret&b=2`, neighbours before the secret are preserved and trailing neighbours after the secret are redacted with it; this over-redaction is the deliberate fail-closed trade-off.
- **RED:** the new `test/jev-request-state.test.ts` case failed with `password=)secret999` returned unchanged (9 pass, 1 fail). **GREEN:** 10/10 pass, including the unchanged linear-time adversarial probes, quoted-secret cases, and whitespace-only `tool_calls` case.
- **Verification:** `npx biome check` on both files clean; full `TMPDIR=$(realpath /tmp) npm run check` exited 0 — `npm test` **11,750/11,783** pass (0 failures, 33 environment-gated skips), `python3 scripts/check.py` and `compatibility:check` pass.
- **Residual (pre-existing, unchanged):** a quoted value starting with a newline, and continuation lines after an unterminated quote, remain unredacted; tracked as a separate tightening.
- **CI follow-up:** hosted `check` on `9971fbcb` failed once on wall-clock flakiness in the linear-time test (`22.1ms` against a `20ms` budget for `'<'.repeat(60000) + '>'`; the twin `check` run passed). Budgets are now `250ms` per case and `500ms` for the 4x60 KB state build, with a warm-up call. A `480 KB` `'<…>'` case and a `480 KB` bare `)&]` secret case were added. The quadratic `8bb3dfc3` implementation still fails the 60 KB case (`918ms`); the current code finishes the 480 KB cases in under `7ms`.
