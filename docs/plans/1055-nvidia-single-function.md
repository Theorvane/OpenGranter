# NVIDIA single-function protocol contracts

## Issue and problem

Issue #1055, parent THE-55/family THE-68. PR1054 remains frozen at277483b462c8ae77db3e07bab9b6f47542736e7b; new branch starts from canonical main bfe14a84991b1abf4b66b0549c6d3550eb7523a6 and does not duplicate its transport/authority code. This slice supplies reusable production request/response protocol capture, runnable offline tests and a proposed versioned capability boundary; actual endpoint/Backend integration remains dependent on coordinated mapping.

## Scope and expected behavior

New provider-local module src/providers/nvidia-single-function.ts and tests only; no shared registry/bootstrap/schema/ports/migration files. Capture exact bounded normalized request/tools/history/choice/parallel flag and preserve strict schema restrictions. Emit source-derived nonstream single-function wire framing; caller parallel=true and richer unsupported modes deny before any downstream work. Validate one exact correlated function response, missing vszero usage and safe failures. Never execute tools or call network. Codec construction/validation grants no authority.

## Design

Proposed capability nonstream-function-single-v1/profile freellmapi-openai-single-function-v1 is separate from v1 plaintext. Pure protocol input carries explicit bounds, exact client alias/upstream model and source profile; trusted future admission includes all of it in approval fingerprint/HMAC after durable start. Output captures immutable entire normalized body plus wire and digest for later binding; digest never verifies HMAC. Response errors identify protocol phase only, not raw provider content; the real invoker must mark postcontact parser failures uncertain and never replay, then persist mandatory accounting/audit before acknowledgment.

Use existing PUBLIC snapshotBoundedJsonObject/snapshotFunctionTools/snapshotToolChoice/snapshotParallelToolCalls and snapshotChatMessages validators, adding narrower single-call/text-only/source facet restrictions without weakening them. Entire original body must be retained; no source schema-key stripping, zero usage default, rescue/retry, host probing or180second timeout override. Each tool-result continuation is a new admitted attempt.

Source cd65d648 openai-compat.ts ff4f8cd985d7ebae66fda504efd1600f544af81f2eac8aecbf736ad9d9946b60 and sanitized providers/index.ts export92ab4936d69b8ff4ec29f786a53dc85cf66f2bc349963090537ecc63ec4c574f prove NVIDIA forceSingleToolCall=true at integrate.api.nvidia.com/v1. MIT copyright2026 Tashfeen Ahmed must be retained. Row10/models100 nvidia/nemotron-3-super-120b-a12b sourceTools=true/profile96 is an administrator binding proposal only: model keyRow=NULL, endpointScope exact empty string, alias absent. Source flags/rank are not permission, health, region, pricing or live evidence. All68 migration destinations stay inactive and credential health UNKNOWN; original source-enabled flags are unchanged; other family/modality work remains open.

## TDD plan

Write public-boundary RED for absent codec and exact synthetic function roundtrip; then semantic tests for parallel=true, unknown options, byte/token/message/tool/schema/argument caps, immutable fullbody capture, named/required/none choice, unchanged nested schema, history correlation, duplicate/multiple/undeclared calls, malformed JSON/response model, absent/partial/zero usage and safe errors. Follow meaningful failing tests for each production change; run focused Node22 tests/typecheck/Biome then full npm run check and six pins. No upstream/metadata/inference calls.

## Delivery

Incremental PR links this plan and red/green evidence. Independent sjungwon03-ai review only through coordinator; retain CI/fix ownership. No shared integration without Backend agreement; no merge/deployment/activation/live authority. Rollback removes unused codec; no source secrets/import/published routes are touched. Open dependencies: actual v2 admission/profile schema/runtime bridge and wider generic/function/protocol coverage. Complete THE-55 parity is not claimed by this slice.

## Evidence and resolved boundary

- Auto-synced issue THE-86 reused and parented to THE-55/OpenGranter, no duplicate task. Source/profile literals and public validator mapping supplied to Backend as design-record status, not a held integration task.
- Backend safety hold explicitly blocks actual bridge/integration/017/importer recovery. This independently authorized provider-local codec does not replace that scope. Numeric parser maxima are not authority or operational defaults; all tight profile bounds remain mandatory future admission inputs.
- Narrow supported schemas require strict:true closed primitive objects (string/number/integer/boolean, optional matching enum). All unsupported keywords/restrictions reject instead of stripping; full source tool parity is not claimed. Exact public response type is exported; request/wire/body/profile captures are immutable data, not grants.
- Meaningful RED evidence: absent module0PASS/1FAIL; malformed function-name/call-ID cases7PASS/2FAIL, then9PASS; raw history normalization regression9PASS/1FAIL followed by distinct duplicate-argument-key regression9PASS/1FAIL. GREEN latest11/11 synthetic cases, strict TypeScript and focused Biome PASS. Supported Node22.23.5 full npm run check completed exit0:11,038 tests/11,032PASS/0FAIL/6SKIP, planning/link/fixture-secret scan and all six pinned schemas PASS. Canonical macOS TMPDIR avoids the preexisting symlink-sensitive CLI fixture environment; no warning suppression or assertions weakened. Focused two files have zero Biome diagnostics; baseline repository lint warnings remain unchanged. Exact published-head CI and independent review remain required.
- [Contract](../../contracts/nvidia-single-function.md), [acceptance](../acceptance.md#isolated-nvidia-single-function-codec-1055), [compatibility boundary](../openrouter-compatibility.md#isolated-nvidia-function-protocol-1055). Rollback removes unused codec only; no source key/production state was touched. No upstream calls, live/economic claims or full THE-55 completion.
