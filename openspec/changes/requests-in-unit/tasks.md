## 1. Open requests inside a caller's transaction

Blocked by: none

- [ ] 1.1 Move the key and gate checks and the insert of `packages/requests/src/server/commands.ts` into `packages/requests/src/server/insert.ts`, shared by `open` and the in-unit operations; behaviour of `open` unchanged
- [ ] 1.2 `openInUnit` in `packages/requests/src/server/in-unit.ts`, throwing for gate kinds, with a test per scenario of "Request writes inside a caller's transaction", "Gates are not opened inside a caller's transaction" and "No resolver call inside a transaction"
- [ ] 1.3 `raiseIterationStuckInUnit` in the same file, with the content the service's `raiseIterationStuck` stores today, and tests for the content and the refusal
- [ ] 1.4 Export both, `InUnitDeps` and `RequestUnit` from the package root; `requestUnitDepsOf(r)` in `apps/web/src/lib/server/composition/wire-requests.ts`

## 2. Return past the iterations cap in one transaction

Blocked by: 1

- [ ] 2.1 `StuckRequests` in `packages/changes/src/server/ports.ts` becomes `transact` and `answer`, with the `StuckRaiser` handed to the work; `FakeStuckRequests` runs a real transaction and drops requests on rollback
- [ ] 2.2 `runCommand` runs its unit through `deps.stuck.transact`; `returnToPhase` raises inside the decision and `afterReturn` goes; tests for "Failed Stuck request leaves no row" and "Row without a request gets its request"
- [ ] 2.3 `stuckRequestsOf` in `requests-adapters.ts` opens the transaction on the app store and raises through `raiseIterationStuckInUnit`, reading the change through the same transaction
- [ ] 2.4 Remove `raiseIterationStuck` from `RequestsService`, `RequestQueries` and `queries.ts`; move its tests to the in-unit operation

## 3. Finish, missing Stuck request and amendment in one transaction

Blocked by: 1

- [ ] 3.1 Domain: `UnitsDecision.stuck` replaces the `raise-stuck` follow-up, the unused `open-amendment` follow-up goes, `decideMissingStuck` replaces `decideStuckStored`
- [ ] 3.2 `UnitRequests` in `packages/units/src/server/ports.ts` becomes `transact` with a `UnitRequestOpener`; `FakeUnitRequests` runs a real transaction and drops requests on rollback
- [ ] 3.3 `commit` runs through `deps.requests.transact`, opens the Stuck request a decision asks for and stores its id in the same write; tests for the finish scenarios of "Fix-loop budget"
- [ ] 3.4 `raiseMissingStuck` replaces `raiseStuck` and `reraiseStuck`; tests for the late finding, the failed raise and "Missing Stuck request publishes once"
- [ ] 3.5 `requestAmendment` checks, opens and stores inside the transaction; the orphan warning goes; tests for the amendment scenarios
- [ ] 3.6 `unitRequestsOf` opens the transaction on the app store and opens requests through `openInUnit`; its tests run on a real store

## 4. Atomicity on the real wiring, and docs

Blocked by: 2, 3

- [ ] 4.1 Extract the world of `tests/web/composition/units.test.ts` into `tests/web/composition/support/units-world.ts` with the pack's `loops` as an option
- [ ] 4.2 `tests/web/composition/requests-in-unit.test.ts`: for each of the three commands, a trigger that fails the write of either side leaves nothing behind, and the repeated command succeeds
- [ ] 4.3 `docs/design/workbench/30-platform.md` §7: the R3 row, the R5 examples, the #246 row and the two `reviews` rows (#303)
- [ ] 4.4 `task check` passes
