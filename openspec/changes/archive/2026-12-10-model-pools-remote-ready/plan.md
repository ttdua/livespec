# Pool change events Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Publish `pools.changed` after every successful pool mutation.

**Architecture:** A shared `pool-events` helper builds the app event and publishes it with `publishAfterCommit` after the serial chain returns. The three pool modules call it only for effective successful changes. `createModelPools` receives `bus` and `ids`.

**Tech Stack:** TypeScript, Bun test, `@livespec/contracts` (`EventBus`, `IdGenerator`, `publishAfterCommit`, `InMemoryEventBus`, `SequentialIdGenerator`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ModelPoolsDeps` | modified | existing fields plus `bus: EventBus; ids: IdGenerator` (both required) | no |
| `PoolEvents` | new | `{ changed(payload: AppEventPayloads["pools.changed"]): Promise<void> }`; `createPoolEvents({ bus, ids, clock, logger })` | no |
| `pools.changed` | unchanged | existing catalog event `{ scope: "orchestrator" \| "worker"; agentId?; modelId? }` | yes |

---

## Task 1: Event publishing in the pools service — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

Files: create `packages/model-pools/src/server/pools/pool-events.ts`; modify `packages/model-pools/src/server/model-pools.ts`, `pools/orchestrator-pool.ts`, `pools/agent-pool.ts`, `pools/model-edits.ts`, `model-pools.test.ts`, `model-pools.e2e.test.ts`.

- [ ] **Step 1:** In `model-pools.test.ts` add `InMemoryEventBus` and `SequentialIdGenerator` to `setup()` (return `bus`) and write failing tests for each scenario of "Pool change events" (assert `bus.published`).
- [ ] **Step 2:** Run `bun test packages/model-pools`; confirm the new tests fail.
- [ ] **Step 3:** Write `pool-events.ts`: `createPoolEvents` builds `{ id: ids.next("event"), type: "pools.changed", occurredAt: clock.now(), payload }` and calls `publishAfterCommit(bus, [event], logger)`.
- [ ] **Step 4:** Add `bus`, `ids` to `ModelPoolsDeps`; create the helper in `createModelPools` and pass it to the three modules.
- [ ] **Step 5:** Orchestrator pool: publish after a successful add; after remove only when `removeOrchestrator` returned true (make the `serial` callback return that boolean, publish outside `serial` and inside the span).
- [ ] **Step 6:** Agent pool: publish after successful add and edit; in `check`, publish after the serial write only when the agent still existed (have the serial callback return whether it saved).
- [ ] **Step 7:** Model edits: in `modify`, publish after the serial call when the result is ok, with `agentId` and `modelId` of `ref`.
- [ ] **Step 8:** Update the e2e test to pass an `InMemoryEventBus` and `SequentialIdGenerator`; run `bun test packages/model-pools` until green.
- [ ] **Step 9:** Commit `feat(model-pools): publish pools.changed after pool mutations`.

---

## Task 2: Composition root — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** Task 1

Files: modify `apps/web/src/lib/server/composition/wire.ts`.

- [ ] **Step 1:** Add `bus: r.resolve(EventBusToken)` and `ids: r.resolve(IdGeneratorToken)` to the `createModelPools` call.
- [ ] **Step 2:** Run `bun test packages/model-pools apps/web`, then `bun run check`; fix failures.
- [ ] **Step 3:** Commit `feat(web): wire event bus into model pools`.

---

## Scenario → test

- Adding an agent publishes → `model-pools.test.ts` "addAgent publishes pools.changed"
- Editing a model publishes → "editModel publishes pools.changed"
- Scoring by the decider publishes → "applyScoring publishes pools.changed"
- Cache loss report publishes → "reportCacheLoss publishes pools.changed"
- Orchestrator add and remove publish → "orchestrator add and remove publish"
- Refused mutation publishes nothing → "refused mutations publish nothing"
- No-op publishes nothing → "removing an absent orchestrator model publishes nothing"
- Agent check publishes whatever its outcome → "checkAgent publishes on success and on failed probe"
- Refused orchestrator add publishes nothing → "refused orchestrator add publishes nothing"
- Unchanged values still publish → "editModel with unchanged values publishes"
- Failing bus does not fail the mutation → "a rejecting bus does not fail applyScoring"
