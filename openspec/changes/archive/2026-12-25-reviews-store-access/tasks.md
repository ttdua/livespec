## 1. Read an Input by its key

Blocked by: none

- [x] 1.1 `byKey` in `packages/inputs/src/store/input-repository.ts` and `packages/inputs/src/server/input-queue.ts`, traced as `inputs.by-key`, with a test per scenario of "Read an Input by its key"
- [x] 1.2 `handoffInputsOf` in `apps/web/src/lib/server/composition/reviews-adapters.ts` finds the context Input through `byKey` and no longer takes the changes repository; test that it runs one query whatever the number of Inputs

## 2. Review commands and their requests in one transaction

Blocked by: 1

- [x] 2.1 `ReviewRequests` in `packages/reviews/src/server/ports.ts` becomes `transact` with a `ReviewRequestOpener`, plus `stuckAnswer`; `FindingDecisions` keeps `answered`; one fake runs a real transaction and forgets what it recorded on rollback
- [x] 2.2 `runWrite` runs its transaction through `deps.reviewRequests.transact` and hands the opener to the work
- [x] 2.3 `openRound` raises the Stuck request and saves its id in the deciding work; tests for the scenarios of "Review-round cap"
- [x] 2.4 `requestFindingDecision` reads, checks, opens and stores inside the transaction; tests for the scenarios of "Finding decision request"
- [x] 2.5 `closeFindings` withdraws pending requests inside the transaction, and the `withdraw-failed` log goes; tests for the withdrawal scenarios of "Closing findings"
- [x] 2.6 `reviewRequestsOf` in `apps/web/src/lib/server/composition/review-requests.ts` opens the transaction on the app store and writes through `openInUnit` and `withdrawInUnit`; its tests run on a real store

## 3. Atomicity on the real wiring, and docs

Blocked by: 2

- [x] 3.1 `tests/web/composition/review-requests-in-unit.test.ts`: for each of the three commands, a trigger that fails the write of either side leaves nothing behind, and the repeated command succeeds
- [x] 3.2 `docs/design/workbench/30-platform.md` §7: the R3 row names `ReviewRequests`, the two #303 rows become "follows", and a row covers the withdrawal

## 4. Test leftovers of #246

Blocked by: none

- [x] 4.1 "A refused finish publishes no attempt" in `packages/units/tests/server/evidence-commands.test.ts` also asserts the raised Stuck request and its stored id
- [x] 4.2 "No resolver call inside a transaction" in `packages/requests/tests/server/in-unit.test.ts` cites a change

## 5. Full gate

Blocked by: 1, 2, 3, 4

- [x] 5.1 `task check` passes (its steps passed on the final code: lint and the web build on their own, the tests in the pre-push hook)
