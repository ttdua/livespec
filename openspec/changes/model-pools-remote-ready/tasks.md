## 1. Event publishing in the pools service

Blocked by: none

- [ ] 1.1 Add `bus` and `ids` to `ModelPoolsDeps` and a shared `pool-events` helper that builds and publishes `pools.changed` after commit
- [ ] 1.2 Publish from the orchestrator pool, agent pool (add, edit, check) and model edits (edit, scoring, cache loss), only for effective successful changes
- [ ] 1.3 Update `model-pools.test.ts` and the e2e test setup, and add tests for every scenario of "Pool change events"

## 2. Composition root

Blocked by: 1

- [ ] 2.1 Pass the resolved `EventBus` and `IdGenerator` to `createModelPools` in `apps/web/src/lib/server/composition/wire.ts`
- [ ] 2.2 Run `bun run check`
