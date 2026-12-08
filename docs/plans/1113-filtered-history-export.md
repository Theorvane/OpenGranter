# Bounded whole filtered history CSV export

## Issue and problem
[#1113](https://github.com/Theorvane/OpenGranter/issues/1113) carries the scoped functionality of #873 and its #871/#872 predecessors to the canonical clients. Current main has authorized page exports but no bounded aggregation.

## Scope
A caller-owned action uses the existing Usage or Audit CSV transport, starts at page one of captured filters, and applies one monotonic timeout plus byte and page limits. The action emits one complete CSV only. Existing server checks, UI behavior and activation remain unchanged.

## Design
Use a dedicated canonical export client for the action. Keep one verified single-line header, preserve each page's row bytes, and let the existing transport validate continuation headers. Abort the client on deadline or caller cancellation. See the [contract](../../contracts/filtered-history-csv.md), [PRD](../PRD.md), [architecture](../architecture.md) and [acceptance](../acceptance.md).

## TDD plan
Verify both transports, fixed query scope, matching header, byte/page limits, deadline, caller cancellation and denial. Check that late or malformed pages cannot emit a partial file. Run focused transport and repository checks.

## Delivery
Merge only with exact-head CI and independent approval. The helper adds no data, endpoint, public UI, or install-time state.
