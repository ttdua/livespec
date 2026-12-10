# durable-docs-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Read every open delta of a project in one call and publish live docs signals after commit.

**Architecture:** `DocsTx.openOps(p)` returns the project's open operations in one query and the service groups them. The service publishes `doc.delta-changed`, `doc.locks-changed` and `doc.version-created` through `publishAfterCommit` once the transaction resolves. No port outside `durable-docs` changes except the event catalog.

**Tech Stack:** TypeScript, Bun test, Kysely on `bun:sqlite`, `@livespec/contracts` (`InMemoryEventBus`, `publishAfterCommit`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["doc.delta-changed"]` | new | `{ readonly changeId: ChangeId; readonly itemIds: readonly DocId[] }` | public |
| `EventPayloads["doc.locks-changed"]` | new | `{ readonly changeId: ChangeId }` | public |
| `EVENT_TYPES` | modified | 30 types; the two above appended after `message.routed` | public |
| `DocsTx.openOps` | new | `openOps(p: ProjectId): Promise<readonly DeltaOp[]>`; ops of every change of `p`, ordered by change id (code point) then `seq` | public |
| `OpenDelta` | new | `{ readonly changeId: ChangeId; readonly ops: readonly DeltaOp[]; readonly itemIds: readonly DocId[] }` | public |
| `DurableDocs.openDeltas` | new | `openDeltas(p: ProjectId): Promise<readonly OpenDelta[]>`; groups ordered by change id, empty deltas absent | public |
| `DurableDocsDeps.bus` | new | `readonly bus: EventBus` | public |
| `WriteOutcome` | modified | adds `readonly touched: readonly DocId[]` (items put or dropped, deduplicated, put item first then drops in order) and `readonly newLocks: boolean` (a wanted lock not yet held by this change per the fetched `tx.locks(p)`); a refusal returns `touched: []` and `newLocks: false` | no |

---

## Task 1: Event catalog — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none
**Files:** `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`

- [ ] **Step 1:** In `catalog.test.ts` add samples for both types to `samples`, update the "lists the 28 types" title, the explicit `EVENT_TYPES` list, the `toBe(28)` count and the every-type check to 30, and add a "Docs live signals" test; run `bun test packages/contracts/src/events/catalog.test.ts`, expect failure.
- [ ] **Step 2:** Add the two payloads to `EventPayloads` and `"doc.delta-changed": true, "doc.locks-changed": true` to `EVENT_TYPE_KEYS` after `message.routed`; rerun, expect pass.
- [ ] **Step 3:** `bun run typecheck`; fix exhaustive switches over `EventType` elsewhere; commit `feat(contracts): add docs live signal events`.

---

## Task 2: Open ops repository read — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none
**Files:** `packages/durable-docs/src/ports.ts`, `src/store/in-memory-repository.ts`, `src/store/docs-repository.ts`, `src/store/docs-repository.test.ts`, `test/repository-contract.ts`

- [ ] **Step 1:** In `repository-contract.ts` add tests: ops of three changes in two projects come back for one project ordered by change id then `seq`; a change cleared by `clearChange` is absent; other project's ops are excluded; returned ops equal `ops(c)` per change. Run both repository suites, expect failure.
- [ ] **Step 2:** Add `openOps` to `DocsTx`; in-memory: filter by `projectId`, sort with `compareCodePoints(changeId)` then `seq`, `structuredClone`.
- [ ] **Step 3:** SQLite: `selectFrom("docs_delta_ops").selectAll().where("project_id","=",p).orderBy("change_id").orderBy("seq")` mapped with `toOp`. Note `orderBy` on text uses binary collation, matching code point order for the ids used.
- [ ] **Step 4:** Add a SQLite test in `docs-repository.test.ts` that counts statements for `openOps` with a `KyselyPlugin` counter (pattern: `packages/references/src/server/test-support.ts`, built with `createDocsRepository(store.db.withPlugin(counter), …)`) and expects one. Run, expect pass; commit `feat(durable-docs): read a project's open ops in one query`.

---

## Task 3: openDeltas and publishing — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2
**Files:** `packages/durable-docs/src/services/durable-docs.ts`, `src/services/write-delta.ts`, `src/services/apply.ts` (only if the lock release flag is needed), new `src/services/open-deltas.ts`, `src/services/harness.ts`, new `src/services/publish.test.ts`, new `src/services/open-deltas.test.ts`, `src/index.ts`

- [ ] **Step 1 (red):** Extend `harness.ts`: add `bus: InMemoryEventBus` to the deps, subscribe with `"*"` and expose `events: DomainEvent[]` (cleared by `seed`, like `logs`). Write `open-deltas.test.ts` for the scenarios "Two open changes in one call", "Item ids listed", "Applied or discarded change absent", "Other project excluded" with `forEachRepository`. Expect failure.
- [ ] **Step 2:** Implement pure `groupOpenDeltas(ops): OpenDelta[]` in `open-deltas.ts` (group by `changeId`, keep `seq` order, `itemIds` = ops' `itemId`); add `openDeltas` to the service with `read("openDeltas", tx => groupOpenDeltas(await tx.openOps(p)))`; add `type OpenDelta` to the `durable-docs.ts` export block in `index.ts`. Make `bus` a required dep. Expect Step 1 green.
- [ ] **Step 3 (red):** In `publish.test.ts` write the tests for: "Accepted write publishes one event", "Refused write publishes nothing" (invalid-op and spec-locked), "Dropping an own addition publishes its item", "New lock publishes locks-changed", "Rewrite without a new lock publishes none", "Discard publishes delta-changed" (non-empty and empty), "Release publishes locks-changed", "Empty delta releases locks" (also asserts `doc.locks-changed`), "Apply publishes after commit", "Refused apply publishes nothing". Assert events arrive after commit by reading the repository inside the subscriber. Expect failure.
- [ ] **Step 4:** In `write-delta.ts` compute `touched` (cascade `put.itemId` and `drop`, plus a merged `drop`) and `newLocks` (any wanted lock not already in `tx.locks` for this change); return them in `WriteOutcome`. In the service, after the transaction, if `result.ok` build events with `d.ids.next("event")`, `d.clock.now()` and `publishAfterCommit(d.bus, events, d.logger)`.
- [ ] **Step 5:** `discard`: one transaction that reads `tx.ops(c)` and the change's locks (filter `tx.locks(p)` by `changeId`), then `clearChange`; publish `doc.delta-changed` (item ids of the ops) and `doc.locks-changed` when locks existed.
- [ ] **Step 6:** `applyOnMerge`: have the service read the change's locks inside the same transaction before applying (extra read in the service closure, apply stays unchanged); on success publish the returned `doc.version-created` events plus `doc.locks-changed` when locks existed; on refusal publish nothing.
- [ ] **Step 7:** Run `bun test packages/durable-docs`, then `bun run typecheck` and `bun run lint`; commit `feat(durable-docs): openDeltas and live signals`.

---

## Task 4: Composition root — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 3
**Files:** `apps/web/src/lib/server/composition/wire.ts`

- [ ] **Step 1:** In the `DurableDocsToken` binding add `bus: a.bus` (the factory uses `a.*`; `EventBusToken` is bound to `a.bus`, so no resolver is needed).
- [ ] **Step 2:** `bun run check`; fix fallout; commit `feat(web): wire the event bus into durable docs`.

---

## Scenario → test

- Two open changes in one call → `open-deltas.test.ts` "groups equal delta(c)"
- Item ids listed → `open-deltas.test.ts` "lists item ids in op order"
- Applied or discarded change absent → `open-deltas.test.ts` "omits applied and discarded"
- Other project excluded → `open-deltas.test.ts` "excludes other projects"
- Base version recorded → existing `write-delta.test.ts` (unchanged)
- Accepted write publishes one event → `publish.test.ts` "write publishes delta-changed"
- Discard publishes delta-changed → `publish.test.ts` "discard publishes, empty discard too"
- Refused write publishes nothing → `publish.test.ts` "refused write publishes nothing"
- Dropping an own addition publishes its item → `publish.test.ts` "drop publishes item"
- New lock publishes locks-changed → `publish.test.ts` "new lock"
- Rewrite without a new lock publishes none → `publish.test.ts` "rewrite takes no lock"
- Release publishes locks-changed → `publish.test.ts` "discard releases"
- Empty delta releases locks (modified) → `publish.test.ts` "empty delta apply publishes locks-changed" plus the existing `apply.test.ts` case
- Apply publishes after commit → `publish.test.ts` "apply publishes versions and locks"
- Refused apply publishes nothing → `publish.test.ts` "refused apply"
- Open ops read in one query → `repository-contract.ts` "open ops" and the SQLite one-query test
- Docs live signals → `catalog.test.ts` "Docs live signals"
