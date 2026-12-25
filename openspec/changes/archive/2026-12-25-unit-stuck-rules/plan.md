# Unit Stuck Rules Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A unit that needs the user has one open Stuck request about its current stuck episode, and starts, finishes and recovery act on current facts.

**Architecture:** `@livespec/units` detaches a Stuck request when its episode ends, and its shared commit withdraws whatever a decision detached. Effect commands read port facts again before they record. `@livespec/store` gains an outbox operation that rearms an effect, so recovery keeps one effect. The app adapter and the fix loop message follow.

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely on SQLite, go-task.

## Global Constraints

- Production code has no comments except JSDoc that describes the contract for callers.
- Files under `packages/units/src/domain/` do no I/O and read no clock.
- No new dependency, no migration, no new entry in `lint/exceptions.json`.
- Nothing inside `requests.transact` reads through the outer store or a port.
- Logs carry ids, codes and error names only.
- Tests live under `packages/<name>/tests/` and `tests/web/`, never under `src/`. No retries or raised timeouts.
- If `node_modules` is missing in the worktree, run `bun install --frozen-lockfile` first.
- Commit messages are English conventional commits. Never bypass the git hooks.

## Review Focus

- A finding closes while its Stuck request is being raised: the request does not stay open (Task 3, step 7).
- A start or finish of the same unit holds the unit mutex while the episode check runs in its event: no deadlock (Task 3, step 4, `Applied amendment ends the stuck episode`, whose units get stuck by a red last finish with the lifecycle attached).
- The implementer's finish has no commit and `Verify` could not run, and a finding opened meanwhile: `verify-cannot-run`, not `no-commits` (Task 2, step 5).
- An effect is rearmed while its handler runs and then fails: it runs again, with no failure counted (Task 1, step 3).
- The finish was refused for another reason and the reviews cannot be read: the caller gets the refusal, not the read error (Task 2, step 5).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `rearmEffect` (`packages/store/src/outbox/enqueue.ts`) | new | `(trx: Transaction<OutboxTables>, clock: Clock, effect: NewEffect) => Promise<EnqueueResult>`; `added: false` when the key is already pending. Not exported from the package root | no |
| `UnitOfWork.rearmEffect` (`packages/store/src/transaction.ts`) | modified | gains `rearmEffect(effect: NewEffect): Promise<EnqueueResult>` | yes |
| `TransactResult.enqueuedEffects` (same file) | modified | same type; also holds rearmed effects | yes |
| `EffectCommand<P, E, F, V>` (`packages/units/src/server/run-command.ts`) | modified | gains `recordFacts(p: P, e: E): Promise<F>`; `record(state: EffectState, p: P, e: E, facts: F): Decision<V>` | no |
| `UnitRequestOpener.withdrawStuck` (`packages/units/src/server/ports.ts`) | modified | gains `withdrawStuck(requestId: RequestId, reason: string): Promise<void>`; does nothing for a closed or unknown request | yes |
| `RequestAnswers.outcomes` (same file) | modified | `(ids: readonly RequestId[]) => Promise<RequestOutcomes>` | yes |
| `RequestOutcomes` (same file) | new | `{ readonly ended: ReadonlyMap<RequestId, RequestOutcome>; readonly unread: readonly { readonly requestId: RequestId; readonly error: unknown }[] }` | yes |
| `stuckKey` (`packages/units/src/domain/stuck.ts`) | modified | `(unitId: UnitId, planVersion: number) => string`, value `stuck:<unit id>:v<plan version>` | no |
| `decideEpisodeEnd` (same file) | new | `(plan: UnitPlan \| undefined, unit: Unit \| undefined, status: UnitStatusView \| undefined) => Decided` | no |
| `detachedRequests` (same file) | new | `(before: readonly Unit[], after: readonly Unit[]) => readonly { readonly requestId: RequestId; readonly reason: string }[]` | no |
| `endStuckEpisodes` (`packages/units/src/server/stuck-episodes.ts`) | new | `(deps: UnitsServiceDeps, changeId: ChangeId) => Promise<number>`; the number of failures, each already logged; never rejects | no |
| `checkEpisodesOrDefer` (`packages/units/src/server/resume-answers.ts`) | new | `(deps: UnitsServiceDeps, changeId: ChangeId) => Promise<void>` | no |
| `BuildEnd` (`packages/fix-loop/src/server/message-text.ts`) | modified | the `green` case loses `stuckRaised` | no |

`UnitsErrorCode` is unchanged: `unit-changed` and `no-commits` exist.

---

## Task 1: Store rearms an effect — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/store/src/outbox/enqueue.ts`
- Modify: `packages/store/src/outbox/effect-queue.ts`
- Modify: `packages/store/src/transaction.ts`
- Test: `packages/store/tests/outbox/enqueue.test.ts`
- Test: `packages/store/tests/outbox/effect-runner.test.ts`
- Test: `packages/store/tests/transaction.test.ts`
- Test: `packages/store/tests/commit-listeners.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `UnitOfWork.rearmEffect`, used by Task 4.

- [ ] **Step 1: Write the failing outbox tests** in `enqueue.test.ts`, calling `rearmEffect` inside `db.transaction()`:

| Test name | Stored before | Expected after |
|---|---|---|
| `Unknown key is stored` | nothing | `added: true`; one `pending` row, due at the clock's time |
| `Pending effect keeps its schedule` | `pending`, `consecutive_failures: 1`, `next_attempt_at: 5_000_000`, payload `{ n: 1 }` | `added: false`; the row is unchanged |
| `rearms a done, failed or running effect` (`test.each`) | that state, `consecutive_failures: 3`, `last_error: "x"` | `added: true` with the stored id; `pending`, due now, 0 failures, `last_error: null`, the new kind and payload; still one row |

- [ ] **Step 2: Implement `rearmEffect`.** Share the row values and the payload check with `enqueueEffect`. The insert uses `onConflict(idempotency_key).doUpdateSet(...)` with a `where` on the stored state being other than `pending`, so a pending row returns nothing. `id`, `idempotency_key` and `created_at` are kept. Run `bun test packages/store/tests/outbox/enqueue.test.ts`. Expected: PASS.

- [ ] **Step 3: Write the failing runner tests** in `effect-runner.test.ts`. The handler rearms its own key through `transact(db, clock, (uow) => uow.rearmEffect(notify("k1")))` on its first call only:
  - `Effect rearmed while it runs`: the handler succeeds. `runDue()` returns 2, the handler was called twice, the state is `done`.
  - `Running effect fails after it was rearmed`: the first call rearms, then throws. Read the row at the start of the second call, when it is claimed again: `running`, 0 failures, `next_attempt_at` equal to `clock.nowMs()`. The second call succeeds and `failed` is empty.
  - `Finished effect runs again`: a `done` and a `failed` effect are rearmed with payload `{ again: true }`; `runDue()` calls each handler once with it, and two rows exist. A second case lets the handler throw and expects `consecutive_failures: 1`.

- [ ] **Step 4: Write the failing transaction tests.**
  - `transaction.test.ts`: `Committed work lists its rearmed effects` (a `done` and a pending effect are rearmed; `enqueuedEffects` holds only the first) and `Rolled-back rearm changes nothing` (the unit throws; the state is still `done`).
  - `commit-listeners.test.ts`: `Listener receives a rearmed effect` (called once with that effect).

- [ ] **Step 5: Run** `bun test packages/store`. Expected: the tests of steps 3 and 4 fail because `uow.rearmEffect` does not exist.

- [ ] **Step 6: Implement.**
  - `transaction.ts`: `enqueueEffect` and `rearmEffect` of the unit go through one local function that takes the outbox write (`typeof enqueueEffect`) and the effect. The cast line `trx as unknown as Transaction<OutboxTables>,` and its lint directive stay exactly as they are and appear once, so the entry in `lint/exceptions.json` still matches.
  - `effect-queue.ts`: `markDone` updates only a row in state `running`. `recordFailure` returns `{ failed: false, consecutiveFailures: 0 }` and writes nothing when the row is no longer `running`.
  - Update the JSDoc of `EnqueueResult`, `UnitOfWork`, `TransactResult` and `transact` to name rearmed effects.

- [ ] **Step 7: Run** `bun test packages/store && task lint:ts`. Expected: PASS, with no stale exception.

- [ ] **Step 8: Commit:** `feat(store): rearm an effect by its idempotency key (#306)`.

---

## Task 2: Starts and finishes follow the current facts — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/units/src/domain/evidence.ts`
- Modify: `packages/units/src/server/run-command.ts`
- Modify: `packages/units/src/server/evidence-commands.ts`
- Test: `packages/units/tests/domain/evidence.test.ts`
- Test: `packages/units/tests/server/evidence-commands.test.ts`
- Test: `packages/units/tests/server/run-command.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `finish` raises Stuck only after a red receipt. Tasks 3, 5 and 6 rely on it.

In `evidence-commands.test.ts`, first move `during` and `approveNewVerify` to file level and add:

```ts
const openFinding = (id: UnitId) =>
  h.reviews.set(CHANGE, new Map([[id, { latestClean: false, openFindings: 1 }]]));
const budgetOf = (fixRounds: number) =>
  h.limits.set(CHANGE, { fixRounds, maxUnits: 8, maxCapabilities: 3 });
```

- [ ] **Step 1: Write the failing start test**, `test.each` over a red and a green run, `Amendment approved during a start (%s)`: plan and lock `form`, script the run, `during("unit", approveNewVerify)`, call `start`. Expect `unit-changed` and no receipts. Then `startAt(form, "s1")` records a receipt and the last unit run used `bun test form-v2.test.ts`.

- [ ] **Step 2: Run** `bun test packages/units/tests/server/evidence-commands.test.ts -t "during a start"`. Expected: the red case records a receipt, the green case answers `green-at-start`.

- [ ] **Step 3: Implement D10** in the `record` of `startCommand`: after the `e.ok` check, refuse with `changed()` when the reloaded unit's digest differs from `p.unit.digest`. Run the test. Expected: PASS.

- [ ] **Step 4: Write the failing finish tests** in `evidence-commands.test.ts`:

| Test name | Arrange | Expected |
|---|---|---|
| `Round without a commit` | `fixStarted`, `closeFinding`, ancestor `h1`, `Verify` green, `during("change", () => openFinding(form))` | `no-commits`; one finish receipt, one attempt event; status `running` |
| `a red round without a commit` | the same with `Verify` red and `during("unit", …)` | the same |
| `Round with a commit` | the same as the first with `commitAt("h2")` | green receipt of round 2; status `reopened` |
| `Last round with a commit` | `budgetOf(2)`, then as the row above, then `start` twice | green receipt; `h.requests.stuck` is empty after the finish and has length 1 after both starts, which answer `unit-stuck` |
| `Earlier commit merged without a new one` | as `Commit of an earlier red round`, with `during("change", () => openFinding(form))` | receipt of round 3 with `commits: []` and `merge: { sha: "merge-sha" }`; status `reopened` |
| `Green last round with its finding still open` | `budgetOf(2)`, `fixStarted`, `commitAt("h2")`, green finish | status `stuck`, `h.requests.stuck` empty; after `closeFinding` the status is `done` |
| `Contract changed after a green last round` | `budgetOf(1)`, `mergedAtH1`, `approveNewVerify`, `start` twice | both `unit-stuck`; one request, its id stored |

- [ ] **Step 5: Write the failing unit tests.**
  - `evidence.test.ts`, in `describe("decideFinish")`, from receipts `[start seq 1 at "s0", merged(form, 2, { sha: "h1" }), start seq 3 at "h1"]`, head `"h1"`, `commits: []`, one open finding: `no-commits` with `merge: { sha: "h1", skipped: true }`; `no-commits` with a red unit run and no merge; `verify-cannot-run` with a `cannot-run` unit run; ok with `merge: { sha: "m" }`; ok with no open finding.
  - `run-command.test.ts`: `stubStart` gets `recordFacts: async () => undefined`. New test `facts for the record are read again after a lost version`: a command whose `recordFacts` counts its calls and whose first call runs `bumpBehind(h.store.db)`. The call count is 2, the effects ran once, and `record` received the facts of the second call.
  - `evidence-commands.test.ts`: `an unreadable review keeps the refusal of a finish`: the unit worktree is dirty, and a wrapped `h.workspace.status` makes `h.reviews.ofChange` throw from its first call on, which is after the pre-decide. The result is `dirty-worktree`.

- [ ] **Step 6: Run** `bun test packages/units`. Expected: the new tests fail, except `Round with a commit`, `Last round with a commit`, `Earlier commit merged without a new one`, `Contract changed after a green last round` and `an unreadable review keeps the refusal of a finish`, which describe behaviour that must not be lost.

- [ ] **Step 7: Implement D8.** Add `recordFacts` to `EffectCommand`. `runEffectLocked` reads the plan version first and then the facts, for every attempt, and passes them to `record`. `startCommand` returns `undefined`. `finishCommand` returns `p.facts.reviews` when `e` is a refusal, else `deps.reviews.ofChange(p.unit.changeId)`, and its `record` builds the unit state from `{ ...p.facts, reviews: facts }`.

- [ ] **Step 8: Implement D9 and D7** in `evidence.ts`. Extract the condition of `checkFinish` into `addsNothing(f: UnitState, unit: Unit, head: string): boolean` and use it in both places. `decideFinish` refuses with `no-commits` and the message `the unit has no new commit and a finding of it is open`, after the `cannot-run` check, when it holds and `f.merge` is not a merge made by this finish (a `sha` without `skipped`). `stuckAfter` asks for a request only when the receipt is red.

- [ ] **Step 9: Run** `bun test packages/units packages/fix-loop && task lint:ts lint:types`. Expected: PASS.

- [ ] **Step 10: Commit:** `fix(units): record starts and finishes from the current facts (#306)`.

---

## Task 3: A Stuck request ends with its episode — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/units/src/server/stuck-episodes.ts`
- Create: `packages/units/tests/server/stuck-episodes.test.ts`
- Modify: `packages/units/src/domain/stuck.ts`
- Modify: `packages/units/src/domain/plan.ts`
- Modify: `packages/units/src/domain/amend.ts`
- Modify: `packages/units/src/server/ports.ts`
- Modify: `packages/units/src/server/run-command.ts`
- Modify: `packages/units/src/server/with-stuck-request.ts`
- Modify: `packages/units/src/server/stuck-requests.ts`
- Modify: `packages/units/src/server/resume-answers.ts`
- Modify: `packages/units/src/server/lifecycle.ts`
- Modify: `apps/web/src/lib/server/composition/unit-requests.ts`
- Test: `packages/units/tests/fakes/ports.ts`
- Test: `packages/units/tests/server/test-support.ts`
- Test: `packages/units/tests/server/lifecycle.test.ts`
- Test: `packages/units/tests/server/with-stuck-request.test.ts`
- Test: `packages/units/tests/domain/stuck.test.ts`
- Test: `packages/units/tests/domain/plan.test.ts`
- Test: `packages/units/tests/domain/amend.test.ts`
- Test: `tests/web/composition/units-adapters.test.ts`

**Interfaces:**
- Consumes: from Task 2, a green last round raises no request.
- Produces: `endStuckEpisodes`, `checkEpisodesOrDefer` and `withdrawStuck`, used by Tasks 4 and 6.

- [ ] **Step 1: Extend the port and its fake.** Add `withdrawStuck` to `UnitRequestOpener` and say in the JSDoc of `transact` that a withdrawal also belongs after every check. `FakeUnitRequests` gets `readonly withdrawn: { id: RequestId; reason: string }[]`, which logs every call and drops what a throwing work added. Add the method to the opener in `with-stuck-request.test.ts`. In `test-support.ts` add `reviewsChanged(): DomainEvent`, a `reviews.changed` event of `CHANGE`, built like `answered`.

- [ ] **Step 2: Write the failing domain tests.**
  - `stuck.test.ts`: replace `the key is per unit and budget` and the `stuck: false` case of `changes nothing for a unit not stuck or another request`, which this task changes. `stuckKey(form.id, 7)` is `stuck:u-form:v7`. `decideEpisodeEnd` returns the unit without its id and a plan bumped by 1 for a unit that is `done`, and for a dropped unit whose status is `stuck`; it changes nothing for a `stuck` unit, a unit without an id, or without a plan. `decideContinue` with `stuck: false` and the matching request returns the unit without its id and with the same `budgetFrom`; another request still changes nothing. `detachedRequests` gives `the unit is no longer stuck` for a kept unit that lost its id, `the unit was dropped` for a dropped one, and nothing for a unit that kept its id or is not in `after`.
  - `plan.test.ts`: `a stuck unit left out gives up its request id`.
  - `amend.test.ts`: `approved drop of a stuck unit gives up its request id`.

- [ ] **Step 3: Implement the domain part** in `stuck.ts`, `plan.ts` (`matchUnits`, the dropped units) and `amend.ts` (`applied`, the drop). `withStuckRequest` passes `stuckKey(unit.id, plan.version)`. Run `bun test packages/units/tests/domain`. Expected: PASS.

- [ ] **Step 4: Write the failing service tests** in `stuck-episodes.test.ts`, with the lifecycle attached as in `lifecycle.test.ts`. A helper sets the budget to 1 round, merges `form` green in it, sets one open finding and calls `start` once, so that request R1 exists. `closeFinding` and `openFinding` set the reviews fake and publish `reviewsChanged()`.

| Test name | Steps | Expected |
|---|---|---|
| `Unit stuck again gets a new request` | close, open, `start`; publish `answered(R2, "continue")` | `withdrawn` is `[{ id: R1, reason: "the unit is no longer stuck" }]` before the answer; `stuck` has 2 entries and the unit holds R2; after the answer the unit is not stuck and its next round is 1 |
| `Stuck again after stop` | publish `answered(R1, "stop")`, close, open, `start` | `unit-stuck`; a second request |
| `Unit that stays stuck is not asked again` | two units from `stuckUnits`, one answered `stop`, one withdrawn; publish `reviewsChanged()`; `start` on both | both `unit-stuck`; still 2 requests, the same ids, nothing in `withdrawn` |
| `Another open finding keeps the request` | reviews from 2 open findings to 1, publish | R1 still held, nothing withdrawn |
| `Continue for a unit that is not stuck` | close in the fake without publishing; publish `answered(R1, "continue")` | no id, same `budgetFrom` |
| `Stuck unit left out of a rewritten plan` | plan with `form` and `api`, `form` stuck with R1; `setPhase("plan")`, publish the return, write the plan with `api` only | `form` dropped without an id; `withdrawn` has R1 with `the unit was dropped` |
| `Applied amendment ends the stuck episode` | two stuck units, one amended by an edit, one by a drop, both approved | both requests in `withdrawn`, no ids, and the next finish of the edited unit is round 1 |
| `End of an episode publishes once` | close, then publish `reviewsChanged()` again | one more `units.changed` after the first, none after the second |
| `a change that is not started is left alone` | close in the fake, `setChange(changeInfo({ stage: "closed" }))`, publish | R1 still held |
| `a unit whose request cannot be withdrawn does not hold back another` | two units not stuck any more, `withdrawStuck` throws for the first | the second has no id; every warning has the first unit's id and code `episode-check-failed` (the write for the second unit starts another check, so there are two); at least one `units.resume` effect |

- [ ] **Step 5: Run** the file. Expected: every test fails except `Continue for a unit that is not stuck` (step 3 already covers it), `Unit that stays stuck is not asked again`, `Another open finding keeps the request` and `a change that is not started is left alone`.

- [ ] **Step 6: Implement the service part.**
  - `run-command.ts`, `commit`: after `withStuckRequest`, call `open.withdrawStuck` for every entry of `detachedRequests(state.units, change.units)`, before the write.
  - `stuck-episodes.ts`: `endStuckEpisodes` reads the units of the change and returns 0 when none holds an id, or when the change is not `started`. Otherwise it runs, for each unit with an id, a plain command `endStuckEpisode` that gathers the status facts and decides with `decideEpisodeEnd` on the reloaded state. It logs `units stuck episode not checked` with `changeId`, `unitId` when known, the code `episode-check-failed` and the error name. Export `statusFacts` and `statusIn` from `stuck-requests.ts` for it.
  - `resume-answers.ts`: `checkEpisodesOrDefer` stores the resume effect when `endStuckEpisodes` returns more than 0.
  - `lifecycle.ts`: subscribe `reviews.changed` and `units.changed` to `checkEpisodesOrDefer(deps, event.payload.changeId)` and extend the JSDoc.
  - `unit-requests.ts`: `withdrawStuck` calls `withdrawInUnit` of `@livespec/requests`.

- [ ] **Step 7: Write the race test** `Finding closed while the request is raised` in `stuck-episodes.test.ts`: the unit is stuck without a request; wrap `h.requests.raiseStuck` so that it closes the finding in the fake (without publishing) before it returns. After `start` the unit holds no id and the request is in `withdrawn`. Expected: PASS, because the raise publishes `units.changed`. Remove the `units.changed` subscription once, watch the test fail, and restore it.

- [ ] **Step 8: Update two existing tests.** In `lifecycle.test.ts`, `a continue answer for a unit no longer stuck does not restart the budget` keeps `budgetFrom` 77 and now expects one more version and no request id. In `units-adapters.test.ts` add `withdrawStuck withdraws an open request and leaves a closed one`: raise, withdraw with `the unit is no longer stuck`, expect state `withdrawn` with that reason and one `request.withdrawn` event; a second withdrawal and one of an unknown id write nothing and return no event.

- [ ] **Step 9: Run** `bun test packages/units tests/web/composition && task lint:ts lint:types`. Expected: PASS.

- [ ] **Step 10: Commit:** `fix(units): end a Stuck request with its stuck episode (#306)`.

---

## Task 4: Recovery per request with one outstanding effect — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 3

**Files:**
- Modify: `packages/units/src/server/ports.ts`
- Modify: `packages/units/src/server/resume-answers.ts`
- Modify: `packages/units/src/server/units-service.ts` (JSDoc of `resumeAnswers`)
- Test: `packages/units/tests/server/stuck-episodes.test.ts`
- Modify: `apps/web/src/lib/server/composition/unit-requests.ts`
- Test: `packages/units/tests/fakes/ports.ts`
- Test: `packages/units/tests/server/resume-answers.test.ts`
- Test: `tests/web/composition/answer-recovery.test.ts` (new shape of `outcomes`)

**Interfaces:**
- Consumes: `UnitOfWork.rearmEffect` (Task 1); `endStuckEpisodes`, `checkEpisodesOrDefer` (Task 3).
- Produces: the behaviour Task 6 checks through the app.

- [ ] **Step 1: Change the port shape.** Add `RequestOutcomes`. `FakeRequestAnswers` gets `readonly unreadable = new Set<RequestId>()`; it returns those ids in `unread` with `new Error("unreadable")`. In `requestAnswersOf`, one `try` per request puts a failure into `unread`. Update the two expectations of `Request outcomes are read from the store` to `{ ended: …, unread: [] }`.

- [ ] **Step 2: Write the failing tests** in `resume-answers.test.ts`:
  - `One unreadable request does not stop the others`: `missedContinues("form", "api")`, the first request is unreadable. `api` is not stuck, `form` is; the one warning has `{ requestId: stuckRequest(0), code: "answer-unread", errorName: "Error" }`; one pending effect. After clearing `unreadable` and `runEffects()`, `form` is not stuck.
  - `Repeated starts add no effect`: one unreadable request, `resumeAnswers` three times gives `[pendingResume]`. Then set the effect's state to `failed` in the store and run `resumeAnswers` again: still `[pendingResume]`.
  - `Failure while the effect runs`: `stuckUnits(h, "form")`; make `outcomes` throw once and run `resumeAnswers`, so the effect is pending. Attach the lifecycle. Wrap `outcomes` for one call: take the real result, then `h.answers.answer(id, "continue")`, `failNextLimits()`, publish `answered(id, "continue")`, return the earlier result. `runEffects()` returns 2, `form` is not stuck, and `h.effects()` has exactly one row, `done`.
  - `Missed end of an episode`: a unit stuck by a finding after a green last round with its request raised; answer `continue` and close the finding, both only in the fakes. After `resumeAnswers` the unit holds no id and `budgetFrom` is unchanged.
  - `an open request of an ended episode is withdrawn at start`: the same unit with its request still open; close the finding only in the fake. After `resumeAnswers`, `h.requests.withdrawn` is `[{ id, reason: "the unit is no longer stuck" }]` and the unit holds no id.
  - `Answer of an earlier episode`: the same unit; answer `continue` only in the fake; with the lifecycle attached close the finding and publish `reviewsChanged()`; open a finding again; `resumeAnswers`. The unit is stuck, `budgetFrom` is unchanged, and the next `start` raises a second request.
  - `Failed check is retried`: with the lifecycle attached, `failNextLimits()`, close the finding, publish `reviewsChanged()`. One warning with code `episode-check-failed` and one pending effect; after `runEffects()` the request is in `h.requests.withdrawn` and the unit holds no id.

- [ ] **Step 3: Run** `bun test packages/units/tests/server/resume-answers.test.ts`. Expected: the new tests fail, except `Missed end of an episode` and `Answer of an earlier episode`, which Task 3 already covers and which must not be lost.

- [ ] **Step 4: Implement.**
  - `applyMissed`: after `ofStartedChanges`, which now also returns the distinct started change ids, run `endStuckEpisodes` for each of them; then read the outcomes, log one `answer-unread` warning per unread request, and apply the rest. The returned number adds unread changes, failed checks, unread requests and failed outcomes.
  - `storeResume` calls `uow.rearmEffect` with the fixed key `units-resume`.
  - The effect handler's error reads `units recovery failed: <count>`.

- [ ] **Step 5: Update three existing tests.** `a unit whose request cannot be withdrawn does not hold back another` in `stuck-episodes.test.ts` now expects exactly one `units.resume` effect. Two change because the check now runs first. `One failing answer does not stop the others` makes the third call of `limits.of` throw (calls 1 and 2 are the checks of `form` and `api`); give `failNextLimits` a parameter for the calls to let through, default 0. `the effect fails while an answer still fails` expects `units recovery failed: 2`, one for the check and one for the answer.

- [ ] **Step 6: Run** `bun test packages/units tests/web/composition/answer-recovery.test.ts && task lint:ts lint:types`. Expected: PASS.

- [ ] **Step 7: Commit:** `fix(units): recover readable answers and keep one resume effect (#319)`.

---

## Task 5: Fix loop message of a green last round — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/fix-loop/src/server/message-text.ts`
- Modify: `packages/fix-loop/src/server/build-end.ts`
- Test: `packages/fix-loop/tests/server/message-text.test.ts`
- Test: `packages/fix-loop/tests/server/finish-round.test.ts`
- Test: `packages/fix-loop/tests/fakes/units.ts`

**Interfaces:**
- Consumes: nothing; the units rule it follows is in Task 2.
- Produces: nothing for other tasks.

- [ ] **Step 1: Change the tests.** In `finish-round.test.ts`, `a green end of a stuck unit says that a Stuck request was raised` becomes `Green last round with an open finding`: a round with an open finding of `UNIT` is added, the unit is `stuck` after the finish, the build is `green@1`, the message contains `still to be closed: f-1` and not `Stuck request`, and `h.units.stuckRaised` is empty. In `message-text.test.ts`, drop `stuckRaised` and expect the green message not to contain `Stuck request`.

- [ ] **Step 2: Run** `bun test packages/fix-loop`. Expected: both changed tests fail.

- [ ] **Step 3: Implement.** Remove `stuckRaised` from `BuildEnd`, `greenMessage` and `messageEnd`, whose `unit` parameter is then unused and goes too. `FakeLoopUnits` adds to `stuckRaised` after a finish only when the receipt is red.

- [ ] **Step 4: Run** `bun test packages/fix-loop && task lint:ts lint:types`. Expected: PASS.

- [ ] **Step 5: Commit:** `fix(fix-loop): do not announce a Stuck request after a green round (#333)`.

---

## Task 6: Whole flow through the app — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 2, Task 3, Task 4, Task 5

**Files:**
- Modify: `tests/web/composition/support/loop-world.ts` (`loopWorld` also takes `loops`)
- Modify: `docs/design/workbench/30-platform.md`
- Test: `tests/web/composition/fix-loop.test.ts`
- Test: `tests/web/composition/answer-recovery.test.ts`

**Interfaces:**
- Consumes: the behaviour of Tasks 2 to 5.
- Produces: nothing.

- [ ] **Step 1: Write `New finding after an ended stuck episode`** in `fix-loop.test.ts`, on `world({ loops: { fix_rounds: 1 } })`:
  1. `builtForm`, then `reopenForm`. `dispatchUnit` answers `unit-stuck`; `form` holds request R1, which `RequestsToken` lists as waiting. The build's `signal` does not contain `Stuck request`.
  2. `rejectFinding`. `form` is `done` and holds no id; R1 is `withdrawn` with the reason `the unit is no longer stuck`.
  3. `reopenForm` again and dispatch: `unit-stuck`, and the only waiting `stuck` request is R2, other than R1.
  4. Answer R2 with `continue` through `UserAnswersToken`. `dispatchUnit` answers ok with `round: 1`.

- [ ] **Step 2: Write `Unreadable request row at start`** in `answer-recovery.test.ts`, with `loops: { fix_rounds: 1 }`:
  1. Bring `form` to `stuck` with a red finish, then request an amendment that adds unit `extra` with the contract of `form`.
  2. `reopen` without units, answer the Stuck request `continue` and the amendment `reject`.
  3. Keep the `state` text of the amendment's `request` row and overwrite it with `{"stage":"gone"}`.
  4. `reopen` with units twice. `form` is not stuck, the amendment is `pending`, and one `units.resume` row exists.
  5. Restore the text and call `runDue()` of the dispatcher. The amendment is `rejected`.

- [ ] **Step 3: Run** `bun test tests/web/composition/fix-loop.test.ts tests/web/composition/answer-recovery.test.ts`. Expected: PASS. A failure here is a defect of an earlier task: fix it there with a failing test in that package first.

- [ ] **Step 4: Update the state table** in `30-platform.md` §7. After the row "Answers and withdrawals `units` waits for" add: `| Withdrawing the Stuck request of a unit that is no longer stuck (`units`) | R3, R7 | follows |`.

- [ ] **Step 5: Run** `task check`. Expected: PASS.

- [ ] **Step 6: Commit:** `test(units): cover ended stuck episodes and unreadable requests through the app (#306)`.

---

## Scenario → test

Test names equal the scenario names unless stated. Scenarios marked "existing" keep their current test.

**units-and-evidence**, in `packages/units/tests/server/`:
- Unit stuck again gets a new request; Stuck again after stop; Unit that stays stuck is not asked again; Another open finding keeps the request; Continue for a unit that is not stuck; Finding closed while the request is raised; Stuck unit left out of a rewritten plan; Applied amendment ends the stuck episode; Edit approved before the end of the episode was recorded (`an edit approved before the end of the episode was recorded`); End of an episode publishes once → `stuck-episodes.test.ts`
- Failed check is retried; Missed end of an episode (also `an open request of an ended episode is withdrawn at start`); Answer of an earlier episode; One unreadable request does not stop the others; Repeated starts add no effect; Failure while the effect runs → `resume-answers.test.ts`
- Amendment approved during a start; Round without a commit; Round with a commit; Last round with a commit; Earlier commit merged without a new one; Green last round with its finding still open; Contract changed after a green last round → `evidence-commands.test.ts`
- Unit amendments: Approved edit changes the lock; Unapproved amendment changes nothing → existing, `lifecycle.test.ts`. Dropping a dependency is refused; Failed amendment request stores nothing; Refused on the reloaded plan → existing, `amendments.test.ts`. Failed amendment leaves no request → existing, `tests/web/composition/requests-in-unit.test.ts`
- Clean worktree and unit trailer: Finishing with uncommitted changes is refused; Missing trailer; Merged-in commits are not the unit's; Conflict resolved by a merge only; Evidence repeated after an environment failure; Round without a commit after its finding was closed; Red round without a commit; Commit of an earlier red round; No commit while a finding is open → existing, `evidence-commands.test.ts`
- Fix-loop budget: Continue restarts the budget → existing, `lifecycle.test.ts`. Five red rounds raise Stuck; Last round is stored with its Stuck request; Failed Stuck request records no round; Finding after a green last round raises Stuck on the next start; Failed raise keeps the refusal → existing, `evidence-commands.test.ts`. Failed receipt leaves no Stuck request → existing, `tests/web/composition/requests-in-unit.test.ts`
- Units changed event: Write publishes the version → existing, `run-command.test.ts`. Missing Stuck request publishes once → existing, `evidence-commands.test.ts`
- Missed continue restarts the budget at the next start; Applying twice restarts once; Missed amendment answers are applied; Stop, withdrawal and open requests change nothing; Closed change is left alone; Unknown request is skipped; Failed handler is applied without a restart; One failing answer does not stop the others; Unreadable outcomes do not stop the start → existing, `resume-answers.test.ts`; one is adjusted in Task 4 step 5

**sqlite-store**, in `packages/store/tests/`:
- Unknown key is stored; Pending effect keeps its schedule → `outbox/enqueue.test.ts`
- Finished effect runs again; Effect rearmed while it runs; Running effect fails after it was rearmed → `outbox/effect-runner.test.ts`
- Rolled-back rearm changes nothing; Committed work lists its rearmed effects → `transaction.test.ts`
- Listener receives a rearmed effect → `commit-listeners.test.ts`
- Existing, `transaction.test.ts` (test name in parentheses): Committed work returns events (`commits and returns value and events in order`); Committed work returns app events separately (`returns app events separately in recording order`); Committed work lists its new effects (`lists only newly added effects`); Rolled-back work discards writes and events (`rolls back writes, events and effects when the unit throws`); Rolled-back work publishes no app event (`rollback discards app events and publishes nothing`); Committed app event reaches its subscriber; App events do not reach projectors; Channels cannot be mixed up; Projectors run before commit; Failing projector rolls back the unit; No events, no projector call; Attaching twice appends; Projectors are per handle
- Existing, `outbox/effect-runner.test.ts`: Committed effect is performed once; Due effects run one at a time in order; Interrupted effect is resumed; Effect not yet due is left alone; Failing effect is retried with backoff; Effect is reported after three failures in a row; Effect without a handler is surfaced
- Backoff delay is capped → existing, `outbox/backoff.test.ts`
- Existing, `commit-listeners.test.ts`: Listener receives the new effects after commit; No new effect, no call; Throwing listener does not fail the unit; Listeners run in attach order; Detached listener is not called; Listeners are per handle

**fix-loop**:
- Green last round with an open finding → `packages/fix-loop/tests/server/finish-round.test.ts`
- Idle main agent is woken once; Uncommitted work of a stopped implementer; Replaced main session → existing, `messages.test.ts` and `stops.test.ts` in `packages/fix-loop/tests/server/`

**composition-root**:
- New finding after an ended stuck episode → `tests/web/composition/fix-loop.test.ts`
- Unreadable request row at start; Stuck answer missed before a stop is applied at start; Budget restarts before the answer is replayed → `tests/web/composition/answer-recovery.test.ts`, the last two existing
