## 1. Event catalog

Blocked by: none

- [x] 1.1 Add `doc.delta-changed { changeId, itemIds }` and `doc.locks-changed { changeId }` to `EventPayloads` and the type-key table in `packages/contracts/src/events/catalog.ts`
- [x] 1.2 Update `catalog.test.ts` samples and the type count (28 to 30), including the "Docs live signals" sample test

## 2. Open ops repository read

Blocked by: none

- [x] 2.1 Add `DocsTx.openOps(p)` to `packages/durable-docs/src/ports.ts` and implement it in the in-memory and SQLite repositories (one query, change id then `seq` order)
- [x] 2.2 Add repository contract tests in `test/repository-contract.ts` (grouping order, project isolation, cleared changes absent, one query on SQLite)

## 3. openDeltas and publishing

Blocked by: 1, 2

- [ ] 3.1 Add `bus: EventBus` to `DurableDocsDeps`; update the test harness to build with `InMemoryEventBus` and expose the published events
- [ ] 3.2 Implement `openDeltas(projectId)` with the `OpenDelta` type, grouping in a pure function, span `durable-docs.openDeltas`; export from `src/index.ts`
- [ ] 3.3 Report dropped or put item ids and newly taken locks from `writeDelta`; publish `doc.delta-changed` and `doc.locks-changed` after commit for accepted writes only
- [ ] 3.4 Read ops and locks before clearing in `discard`; publish `doc.delta-changed` and, when locks existed, `doc.locks-changed`
- [ ] 3.5 Publish `applyOnMerge`'s `doc.version-created` events and `doc.locks-changed` (when locks were released) after commit; nothing on a refusal
- [ ] 3.6 Write the service tests for every scenario of the `durable-docs` delta spec, on both repositories

## 4. Composition root

Blocked by: 3

- [ ] 4.1 Pass the existing event bus to `createDurableDocs` in `apps/web/src/lib/server/composition/wire.ts`
- [ ] 4.2 Run `bun run check` and fix fallout
