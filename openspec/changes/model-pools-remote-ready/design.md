## Context

`createModelPools` composes three modules (orchestrator pool, agent pool, model edits) that write through a serial chain. `@livespec/contracts` already has the app event `pools.changed` and `publishAfterCommit`; `projects` publishes `app.settings-changed` the same way. The pools repository is not transactional with the outbox, so "after commit" means after the awaited repository write.

## Goals / Non-Goals

**Goals:**
- One `pools.changed` per successful, effective mutation, with the narrowest payload.
- A bus failure never changes a mutation result.

**Non-Goals:**
- The pools screen, a new event type, a repository change, outbox delivery.

## Decisions

- **Publish in each pool module** (not a decorator, not repository notifications): the module knows whether anything changed (no-op removal, vanished agent) and which ids. A small `pool-events.ts` helper builds the event (`ids.next("event")`, `clock.now()`) and calls `publishAfterCommit`; modules share it.
- **Publish after the serial chain returns**, so handlers never run while the chain is held and a handler that calls the pools service cannot deadlock.
- **`ModelPoolsDeps` gains required `bus: EventBus` and `ids: IdGenerator`** (internal package API, `public` flag no). Required, not optional, so no mutation silently stays unpublished.
- **"Effective" means stored**: only a mutation that stores nothing (no-op removal, vanished agent) publishes nothing; an edit with unchanged values is stored and publishes.
- **Publishing sits inside `traced` but outside `serial`**, the same in every module; `removeOrchestratorModel` returns the boolean from the repository out of `serial` so it can decide.
- **`checkAgent` publishes only when a result was stored**; the payload is the agent scope, since it stores `lastCheck` and may rediscover models.
- Tests use `InMemoryEventBus` and `SequentialIdGenerator` from `@livespec/contracts`.

## Risks / Trade-offs

- Event published although a later subscriber read finds newer data → subscribers re-read via `listModels()`; the event carries ids, not state.
- Crash between write and publish loses the event → accepted; same guarantee as other app events, and the screen re-reads on load.
