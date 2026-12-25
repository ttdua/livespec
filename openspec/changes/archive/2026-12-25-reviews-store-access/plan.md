# Reviews Store Access Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A review command commits with the requests it opens or withdraws, or not at all, and the handoff check finds an Input by its key.

**Architecture:** The `ReviewRequests` port opens the transaction (the composition adapter does it on the whole app database) and hands the work an opener bound to it. `runWrite`, the single write path of `reviews`, runs every command through that port. `@livespec/inputs` gets a keyed read.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, `bun:test`.

## Global Constraints

- No new dependency, schema or migration. `packages/reviews` never imports `@livespec/requests`.
- Inside a transaction, read and write only through the unit's `trx`: the store has one connection, so any other access deadlocks and shows up as a test timeout.
- No type assertion, lint suppression or explanatory comment in production code; doc comments state the contract only.
- Tests live in `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- Logs and spans carry ids and codes only.
- TDD: run each new test and see it fail for the stated reason before implementing. Tests marked "guard" describe behaviour that must stay and pass from the start.

## Review Focus

- The user answers the decision request just before the finding is closed `fixed` → the finding closes and the answer stays (Task 3, "Fixed after the user answered").
- Two reviewers open the same subject over the cap at once → one request, same id (Task 2, "Two openings over the cap").
- A change is abandoned before a decision is requested → `decision-unavailable`, nothing stored (Task 2, adapter and "a refused request" tests).
- A request orphaned by an earlier crash exists under the same key → the repeated command stores that request's id, no second request (Task 2, the two "Orphaned … is taken over" tests).
- One item of a `closeFindings` batch is refused while another withdraws a request → the refusal stays per item and the withdrawal commits (Task 2, "A refused item does not stop a withdrawal").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `InputRepository.findByKey` | new | `(key: string) => Promise<Input \| undefined>` | yes (`@livespec/inputs`) |
| `InputQueue.byKey` | new | `(key: string) => Promise<Input \| undefined>`; span `inputs.by-key`, attribute `input.id` when found | yes |
| `handoffInputsOf` | modified | `(queue: Pick<InputQueue, "enqueue" \| "byKey">) => HandoffInputs` | no |
| `ReviewsUnit` | modified (moved) | declared in `server/ports.ts`, re-exported from `server/deps.ts`; same shape | no |
| `ReviewRequestOpener` | new | `{ raiseStuck(req): Promise<RequestId>; openDecision(req): Async<RequestId, "invalid-request">; withdrawDecision(id: RequestId, reason: string): Promise<void> }`; the two `req` types are those of today's `ReviewRequests.raiseStuck` and `FindingDecisions.open` | yes (`@livespec/reviews`) |
| `ReviewRequests` | modified | `{ transact<T>(work: (unit: ReviewsUnit, open: ReviewRequestOpener) => Promise<T>): Promise<TransactResult<T, DomainEvent>>; stuckAnswer(…) unchanged }`; `raiseStuck` removed | yes |
| `FindingDecisions` | modified | `{ answered(…) unchanged }`; `open` and `withdraw` removed | yes |
| `Work` (`run-command.ts`) | modified | `(repo: ReviewRepository, open: ReviewRequestOpener) => Promise<Attempt<V, C>>` | no |
| `reviewRequestsOf` | modified | `(deps: { store: Store; clock: Clock; requests: InUnitDeps; answers: () => Pick<RequestsService, "stuckAnswer"> }) => ReviewRequests` | no |
| `findingDecisionsOf` | modified | `(requests: () => Pick<RequestsService, "get">) => FindingDecisions` | no |
| `FakeReviewRequests` | modified | `constructor(db: Kysely<ReviewsDb>, clock: Clock, decisions: FakeFindingDecisions)`; `transact` runs a real transaction | test entry |
| `FakeFindingDecisions` | modified | keeps `open`, `withdraw`, `setAnswer` and `setRefusal` as test helpers; gains `snapshot(): () => void`, which returns the restore function | test entry |
| `whileInsertFails` | moved | `<T>(storePath: string, table: string, work: () => Promise<T>) => Promise<T>` in `tests/web/composition/support/failing-insert.ts` | test only |

---

## Task 1: Read an Input by its key — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/store/input-repository.ts`, `packages/inputs/src/server/input-queue.ts`, `apps/web/src/lib/server/composition/reviews-adapters.ts`, `apps/web/src/lib/server/composition/wire-reviews.ts`, `tests/web/composition/reviews-adapters.test.ts`
- Create: `packages/inputs/tests/server/input-by-key.test.ts`

**Interfaces:** Produces `InputQueue.byKey`.

- [ ] **Step 1:** Write `input-by-key.test.ts` on `setupInputs()`:
  - "Known key in one query": enqueue 20 Inputs for `p-1`, one with key `change:c-1:context`; mark it delivered through the repository; `s.queries.reset()`; `byKey` returns that id with state `delivered`; `s.queries.count` is 1; the last span is `inputs.by-key` with `input.id`.
  - "Unknown key": `byKey("nope")` is `undefined`.
- [ ] **Step 2:** Run `bun test packages/inputs/tests/server/input-by-key.test.ts` → FAIL, `byKey` is not a function.
- [ ] **Step 3:** Expose the repository's private `findByKey` row query as `InputRepository.findByKey`, mapped with `rowToInput`; `insertOrGet` uses the same query. Add `byKey` to the queue.
- [ ] **Step 4:** Add `describe("handoffInputsOf")` to `reviews-adapters.test.ts`, with `createInputQueue` on a `createTestStore` with `inputsMigrations` and the query-counting plugin used in `orchestrator-adapters.test.ts`. "Context Input is found in one query": 20 other Inputs of the project → `false` with 1 query; with `change:c-1:context` enqueued → `true` with 1 query. Run → FAIL: today it needs the changes repository and lists.
- [ ] **Step 5:** `contextDelivered` becomes `(await queue.byKey(contextKey(changeId))) !== undefined`. Drop the `changes` parameter here and in `wire-reviews.ts`.
- [ ] **Step 6:** Run `bun test packages/inputs tests/web/composition/reviews-adapters.test.ts tests/web/composition/reviews.test.ts` and `task lint:types` → PASS. Commit `perf(inputs): look up an Input by its key for the reviews handoff (#303)`.

---

## Task 2: Review commands and their requests in one transaction — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/reviews/src/server/ports.ts`, `packages/reviews/src/server/deps.ts`, `packages/reviews/src/server/run-command.ts`, `packages/reviews/src/server/rounds.ts`, `packages/reviews/src/server/decisions.ts`, `packages/reviews/src/server/closing.ts`, `packages/reviews/src/domain/decision.ts` (doc comment), `packages/reviews/src/index.ts`
- Modify: `packages/reviews/tests/fakes/ports.ts`, `packages/reviews/tests/fakes/ports.test.ts`, `packages/reviews/tests/server/test-support.ts`, `packages/reviews/tests/server/rounds.test.ts`, `packages/reviews/tests/server/decisions.test.ts`, `packages/reviews/tests/server/closing.test.ts`
- Modify: `apps/web/src/lib/server/composition/review-requests.ts`, `apps/web/src/lib/server/composition/wire-reviews.ts`, `tests/web/composition/reviews-adapters.test.ts`
- Create: `tests/web/composition/review-requests-adapter.test.ts`

**Interfaces:** Consumes `openInUnit`, `withdrawInUnit` and `InUnitDeps` of `@livespec/requests`, `requestUnitDepsOf(r)`, `changeIn(uow, id)` and `AppUnit`. Produces the new `ReviewRequests`, `ReviewRequestOpener` and `FindingDecisions`.

In package tests, a write is made to fail with a trigger, as in `packages/units/tests/server/evidence-commands.test.ts`: ``sql`create trigger fail_write before insert on <table> begin select raise(abort, 'boom'); end`.execute(h.store.db)``, dropped before the retry.

- [ ] **Step 1 (port and fake):** Change the port types. The doc comment of `ReviewRequests.transact` says: the work reads and writes only through `unit`, opens or withdraws only after every check has passed because a returned refusal still commits, a throw rolls back both sides, and the caller publishes the returned events. `withdrawDecision` does nothing for a closed or unknown request. `FakeReviewRequests.transact` passes an opener that calls `this.raiseStuck`, `decisions.open` and `decisions.withdraw`, so that tests can replace them; it takes the snapshots inside the transaction, so that concurrent calls do not mix, and on a throw restores `stuck` and `decisions`. `FakeFindingDecisions.withdraw` leaves an answered request as it is. In `setupReviews`, create the clock before the fakes. Update `ports.test.ts` for the constructor and add "a rolled back transaction drops the requests and withdrawals".
- [ ] **Step 2 (write path):** `runWrite` calls `deps.reviewRequests.transact(async (uow, open) => …)` and passes `open` to the work; nothing else in it changes. Leave `lifecycle.ts` on `transact` from the store.
- [ ] **Step 3 (over the cap):** In `rounds.test.ts`:
  - Replace "a failing Stuck raise fails the call and the next open converges on one request" with "Failed Stuck request leaves the budget": `raiseStuck` records and then throws `down` → `open` rejects with `down`; `h.reviewRequests.stuck` is `[]`; `h.repo().budget(key)` equals its value before; restored, the next open answers `review-rounds-exhausted` with the only request.
  - "Failed budget leaves no Stuck request": trigger on `review_budget` → rejects with `boom`; `stuck` is `[]`; no event is published; after the drop, the open answers with `lastStuck()` and `stuck` has length 1.
  - "Two openings over the cap" (guard): `Promise.all([h.open(), h.open()])` after three rounds → the same `requestId` twice, one request.
  - "Orphaned Stuck request is taken over" (guard): call `h.reviewRequests.raiseStuck` with key `${CHANGE}/review/-/-:3:1` first → the open answers with that id and `stuck` has length 1.

  Run `bun test packages/reviews/tests/server/rounds.test.ts` → the two failure tests FAIL. Implement: in `openWork`, on `raise-stuck`, await `open.raiseStuck({ projectId, changeId, subject: state.key, rounds, key })`, save `{ ...decision.budget, stuckRequestId }`, and return the value `{ kind: "exhausted"; requestId }` with `touched: []`. `openRound` maps it to the error. Delete `raiseStuck`, `Raise` and the `facts` it carried.
- [ ] **Step 4 (decision):** In `decisions.test.ts`:
  - "Failed decision leaves no request": trigger on `review_version` → rejects with `boom`; `h.decisions.opened` is `[]`; the finding has no decisions; no event; after the drop the call succeeds and `opened` has length 1.
  - "Failed request leaves no decision" (guard): `h.decisions.open` throws `down` → rejects; the finding has no decisions.
  - "Refused decision opens nothing": rename the existing `finding-closed` test.
  - Extend "a refused request is decision-unavailable and stores nothing" (guard) with `h.versions()` unchanged.
  - "Orphaned decision request is taken over" (guard): open key `finding:<id>:decision:1` on the fake first → the stored decision has that request id and `opened` has length 1.

  Run → the first test FAILS. Implement `requestFindingDecision` as parse, then one `runWrite` whose work loads finding and round through `repo`, returns `finding-not-found` or `decisionRefusal`, computes `n`, calls `open.openDecision`, maps a refusal to `decision-unavailable` and updates the finding. The span gets `change.id` as soon as the finding is read. Delete `located`, `storeDecision` and the stale check.
- [ ] **Step 5 (withdrawal):** In `closing.test.ts`:
  - "Failed withdrawal closes nothing": `f1` with a decision requested through the service, `f2` without; `h.decisions.withdraw` throws `down` → `closeFindings` of both as `fixed` rejects with `down`; both are open; no event; restored, the same call accepts both and `withdrawn` has length 1.
  - "Failed disposition keeps the request" (guard): trigger on `review_version` → rejects; the finding is open and `withdrawn` is `[]`.
  - "A refused item does not stop a withdrawal" (guard): `f1` as `fixed` and `f2` as `rejected` without a reason → one accepted, one refused with `invalid-disposition`, one withdrawal.

  Run → the first test FAILS. Implement: after updating the findings, the work withdraws each id of `closed.withdraw` through `open.withdrawDecision(id, "the finding was fixed")`. Delete `withdrawDecisions` with its log. `handOff` stays after commit; correct the doc comments of `closeFindings` and `Closed`.
- [ ] **Step 6 (adapter):** Write `review-requests-adapter.test.ts` on `createTestStore<AppDatabase>` with the `changes` and `requests` migrations and a started change, set up like `stuck-requests-adapter.test.ts`. Move the `reviewRequestsOf` and `findingDecisionsOf` tests there from `reviews-adapters.test.ts`, with their assertions read from the stored request:
  - "raiseStuck stores continue and stop with the change's phase as origin, idempotent by key";
  - "openDecision cites the finding and the change, asked by the main session" (finding version from `findingRef`, `skip` requires notes); "openDecision twice with one key stores one request" and returns its id both times; and "without a main session the request has no asker";
  - "a change that is not started refuses a decision and rejects a Stuck request";
  - "withdrawDecision withdraws an open request and leaves a closed or unknown one";
  - "work that throws leaves no request and no withdrawal";
  - "Stuck answers map to continue, not-continue and pending", and one test per result of `answered` (answered with notes, withdrawn, open).

  Run → FAIL. Implement `reviewRequestsOf` with an opener over `openInUnit` and `withdrawInUnit`, reading the change with `changeIn`; annotate the content builders as `NewRequest` so that no `kind` is widened, as `unit-requests.ts` does. `wire-reviews.ts` passes `store`, the clock, `requestUnitDepsOf(r)` and the lazy requests service for answers.
- [ ] **Step 7:** Run `bun test packages/reviews packages/fix-loop tests/web/composition tests/repo` and `task lint:types` → PASS, including "resolving … first does not loop". `rg -n "withdraw-failed|decisions\.(open|withdraw)" packages/reviews/src apps/web/src` finds nothing. Commit `fix(reviews): write requests in the review command's transaction (#303)`.

---

## Task 3: Atomicity on the real wiring, and docs — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `tests/web/composition/support/failing-insert.ts`, `tests/web/composition/review-requests-in-unit.test.ts`
- Modify: `tests/web/composition/requests-in-unit.test.ts`, `docs/design/workbench/30-platform.md`

- [ ] **Step 1:** Move `whileInsertFails` from `requests-in-unit.test.ts` to `failing-insert.ts`, taking the store path. Run `bun test tests/web/composition/requests-in-unit.test.ts` → PASS.
- [ ] **Step 2:** Write `review-requests-in-unit.test.ts` on `buildWorld({ loops: { review_rounds: 1 } })`. That world does not subscribe `reviews` to request events, so an answer stays unrecorded. One table-driven test per row:

  | Command | Trigger on | Nothing left behind |
  |---|---|---|
  | `openRound` after one completed round | `review_budget` | no waiting request |
  | same | `request` | no waiting request |
  | `requestFindingDecision` | `review_version` | no waiting request, no decision on the finding |
  | same | `request` | same |
  | `closeFindings` `fixed` with a pending decision | `review_version` | finding open, request waiting |
  | same | `request_round` | same |

  Each row asserts that the command rejects with `boom`, that findings and waiting requests equal their state before, and that no event was published. The repeated command then succeeds: `openRound` answers `review-rounds-exhausted` with the id of the only waiting request, the decision has one waiting request, and the close leaves none waiting. For the close rows, submit a finding at `src/other.ts`, request its decision, run `startAndCommit`, set `verify.outcome` to `green`, finish the unit, and cite the `sha` of its last receipt. A spike with these steps and triggers ran on the current code: every trigger fires.
- [ ] **Step 3:** Add "Fixed after the user answered" (guard): the same close setup, the user answers the decision request with `fix-here` through `UserAnswersToken`, then the close accepts the finding and the request state is still `answered` with `fix-here`.
- [ ] **Step 4:** Run `bun test tests/web/composition/review-requests-in-unit.test.ts` → PASS. To prove the table can fail, move the withdrawal after `runWrite` locally, see the `request_round` row fail, and revert.
- [ ] **Step 5:** Edit §7 of `30-platform.md`: the R3 row lists `ReviewRequests` with the request openers. The rows "Review-round Stuck request (`reviews`)" and "Finding decision request (`reviews`)" become "follows" and move to the followed rows, with a new row "Withdrawing the decision request of a finding closed `fixed` (`reviews`)", R3, "follows".
- [ ] **Step 6:** Commit `test(composition): prove review request atomicity on the real wiring (#303)`, with the docs in the same commit.

---

## Task 4: Test leftovers of #246 — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/units/tests/server/evidence-commands.test.ts`, `packages/requests/tests/server/in-unit.test.ts`

- [ ] **Step 1:** In "A refused finish publishes no attempt", after the existing assertions: `h.requests.stuck` has length 1 and `storedStuckId(form!)` equals its id.
- [ ] **Step 2:** In "No resolver call inside a transaction", open a Stuck request whose `content.evidence` is `[{ kind: "change", id: C1, version: 1 }]`, and assert that the stored request has that evidence.
- [ ] **Step 3:** Run both files → PASS; the code already behaves this way. Prove each assertion can fail by changing its expected value once, then revert. Commit `test: assert the raised Stuck request and the change evidence (#303)`.

---

## Task 5: Full gate — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4

**Files:** none expected; a failure is fixed in the files of the task that caused it.

- [ ] **Step 1:** Run `task check` → PASS.

---

## Scenario → test

`review-findings`, "Closing findings"
- Refusals per rule, Bad link targets are refused, Fixed needs a green Verify after the commit, Revised spec item fixes a spec finding, Advisory reviewer findings must be closed, Linked to an open change without approval → existing tests in `packages/reviews/tests/`
- Failed withdrawal closes nothing → `closing.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 6
- Failed disposition keeps the request → `closing.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 5
- Fixed after the user answered → `review-requests-in-unit.test.ts`, same name

`review-findings`, "Finding decision request"
- Unhandled finding goes to the user, Pending decision is not repeated → `decisions.test.ts`, same names (existing)
- Failed decision leaves no request → `decisions.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 3
- Failed request leaves no decision → `decisions.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 4
- Refused decision opens nothing, Orphaned decision request is taken over → `decisions.test.ts`, same names

`review-findings`, "Applying a finding decision"
- Fixed while the decision is pending → `closing.test.ts`, same name (existing), and "withdrawDecision withdraws an open request…" in `review-requests-adapter.test.ts`
- every other scenario → existing tests in `lifecycle.test.ts` and `effect-handlers.test.ts`

`review-findings`, "Review-round cap"
- Fourth round raises Stuck, Continue restarts the budget, Another answer keeps the cap, Cancelled round is not counted → existing tests in `packages/reviews/tests/`
- Failed budget leaves no Stuck request → `rounds.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 1
- Failed Stuck request leaves the budget → `rounds.test.ts`, same name, and `review-requests-in-unit.test.ts`, row 2
- Two openings over the cap, Orphaned Stuck request is taken over → `rounds.test.ts`, same names

`review-findings`, "Incoming findings"
- Context Input is found in one query → `reviews-adapters.test.ts`, same name
- every other scenario → existing tests in `closing.test.ts`, `effect-handlers.test.ts`, `reads.test.ts` and `tests/web/composition/reviews.test.ts`

`inputs`
- Known key in one query, Unknown key → `input-by-key.test.ts`, same names

`composition-root`
- every scenario is unchanged → existing tests in `tests/web/composition/`; the corrected wiring is exercised by `review-requests-in-unit.test.ts` and `requests-in-unit.test.ts`
