## 1. Version events in the merge transaction

Blocked by: none

- [x] 1.1 `recordEvent` on `DocsTx` in `packages/durable-docs/src/ports.ts`, in the SQLite and in-memory repositories, with a contract test
- [x] 1.2 `applyOnMerge` in `packages/durable-docs/src/services/apply.ts` records its `doc.version-created` events; tests with an attached projector and with a failing one

## 2. Durable docs item source

Blocked by: 1

- [x] 2.1 Entry `@livespec/durable-docs/references`: document types, document ids and the requirement of a scenario id
- [x] 2.2 `docItemTitle` in the domain of `packages/durable-docs`
- [x] 2.3 Pure mapping from an item version to its index operations in `packages/durable-docs/src/server/index-ops.ts`
- [x] 2.4 `docItemSource` in the new entry `@livespec/durable-docs/server`; a test per scenario of the reference item requirements
- [x] 2.5 Repository test for the entries and dependencies of the package

## 3. Wiring

Blocked by: 2

- [x] 3.1 Attach `docItemSource` to the references projector in `apps/web/src/lib/server/composition/wire.ts`
- [x] 3.2 Composition tests: a merged requirement is found, and it is accepted as request evidence

## 4. Chips and prefill in the web app

Blocked by: 2

- [x] 4.1 `dialogOf` and `referenceOf` use the shared id formats; a scenario reference opens its requirement
- [x] 4.2 `features/specs` uses `docItemTitle` instead of its own title function
- [x] 4.3 `ItemView.itemVersion`, set by the spec dialogs and used by the composer's prefilled chip

## 5. Journeys and the full check

Blocked by: 3, 4

- [x] 5.1 Journeys for the four user-facing scenarios, recorded
- [x] 5.2 Both browser test groups replay; recordings made stale by the resolved spec chips are recorded again
- [x] 5.3 `task check` passes

## 6. Scenario sources of a Shaping

Blocked by: 5

- [ ] 6.1 `readShapingSurroundings` names the living scenarios by reference id; the `Sources` group shows them and opens the requirement
- [ ] 6.2 The fixture `shaping-spec-source` has a scenario source; a journey for "Living scenario as a source", recorded
- [ ] 6.3 `task check` and both browser test groups pass on the merged code
