# Durable Request Answer Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An answer, Request changes, message or withdrawal reaches the session and the unit waiting for it, even after a crash or a failed step.

**Architecture:** `requests` stores each planned Input as an outbox effect in the command's transaction; its handler enqueues the Input through the existing port. `units` reads the outcomes of the requests it waits for at app start and through a retried effect. `session-pool` lets an effect enqueue without waiting for the agent and delivers nothing before a session is resumed.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, valibot, `bun:test`.

## Global Constraints

- **Base:** `main` with #246 merged (d98086b2). If `ui-timelines` (#56) is merged first, keep its versions of `enqueue.ts` and `delivery.ts` and add the changes of Task 1 to them.
- No new dependency, schema or migration. `units` never imports `@livespec/requests`.
- Inside a transaction use only the unit's `trx`; anything else deadlocks on the single connection.
- Production code has JSDoc only, no other comments, type assertions or lint suppressions.
- Logs and thrown effect errors carry ids and codes, never the ask, notes or message text.
- Tests live in `packages/<name>/tests/` and `tests/web/`. No wall-clock deadlines (`tests/repo/test-determinism.test.ts`).
- TDD: see each new test fail for the stated reason before implementing.

## Review Focus

- A hung agent blocks every effect of the app → Task 1, "Hung agent does not hold a background enqueue".
- An answer text leaks into `store_effects.last_error`, which the settings page shows → Task 2, "Failed enqueue keeps the answer".
- The Input is stored but the process stops before its trigger is → the replay stores the missing trigger (Task 2, composition).
- The same `continue` arrives by event and by recovery → one restart (Task 3, "Applying twice restarts once").
- A request the store no longer knows is waited for → skipped, no failure (Task 3, "Unknown request is skipped").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `World` in `units-world.ts` | modified | `+ ids: SequentialIdGenerator`; `setup({ modules?: readonly ModuleMigrations[] })` adds migration sets; `reopen(w: World, o: { units: boolean }) => Promise<World>` disposes only the app and wires a new one on `openStore(w.storePath)` with the same `ids`, `git` and `verify` | test support |
| `EnqueueOptions` | new | `{ readonly delivery?: "awaited" \| "background" }`, default `awaited` | yes (`@livespec/session-pool/server`) |
| `SessionPool.enqueue` | modified | `(s: SessionId, input: Omit<NewInput, "sessionId">, trigger?: TriggerRef, options?: EnqueueOptions) => Async<Input, "invalid-input" \| "session-not-found">` | yes |
| `INPUT_EFFECT` | new | `"requests.input"` | yes (`@livespec/requests`) |
| Effect `requests.input` | new | key = the Input key; payload `{ requestId: RequestId; input: { class: "answer" \| "instruction"; key: string; text: string; trigger?: { kind: "gate" \| "answer"; id: string } } }` | stored format |
| `inputEffect` | new | `(request: Request, input: PlannedInput) => NewEffect` | no |
| `parseInputEffect` | new | `(payload: unknown) => Result<{ requestId: RequestId; input: PlannedInput }, DomainError<"malformed-payload">>` | no |
| `requestEffectHandlers` | new | `(deps: RequestsServiceDeps) => Readonly<Record<typeof INPUT_EFFECT, EffectHandler>>` | yes |
| `clearDraft` | modified (moved) | `(deps: RequestsServiceDeps, request: Request) => Promise<void>` in `server/draft.ts`; never throws | no |
| `runEffects` | removed | with `server/effects.ts` | no |
| `RequestOutcome` | new | `{ readonly kind: "answered"; readonly optionId: string } \| { readonly kind: "withdrawn" }` | yes (`@livespec/units`) |
| `RequestAnswers` | new | `{ outcomes(ids: readonly RequestId[]): Promise<ReadonlyMap<RequestId, RequestOutcome>> }`; open and unknown requests are absent | yes |
| `UnitsServiceDeps.answers` | new | `RequestAnswers` | yes |
| `UnitRepository.awaitedRequests` | new | `() => Promise<readonly { readonly changeId: ChangeId; readonly requestId: RequestId }[]>`: Stuck requests of units not dropped by unit id, then pending amendments by id | yes |
| `UnitsService.resumeAnswers` | new | `() => Promise<void>`; span `units.resumeAnswers` | yes |
| `RESUME_ANSWERS_EFFECT` | new | `"units.resume"`; key `units-resume:<event id>` from `deps.ids.next("event")`; payload `{}` | yes / stored format |
| `unitEffectHandlers` | new | `(deps: UnitsServiceDeps) => Readonly<Record<typeof RESUME_ANSWERS_EFFECT, EffectHandler>>` | yes |
| `applyOutcome` | new, replaces `requestAnswered` and `requestWithdrawn` | `(deps: UnitsServiceDeps, requestId: RequestId, outcome: RequestOutcome) => Promise<void>` | no |
| `requestAnswersOf` | new | `(requests: Pick<RequestRepository, "get">) => RequestAnswers` in `unit-requests.ts` | no |
| `requestsEffectContribution`, `unitsEffectContribution` | new | `EffectHandlerContribution` in `wire-requests.ts`, `wire-units.ts` | no |
| `startUnits` | modified | `(r: Resolver) => Promise<void>` | no |

---

## Task 1: Enqueue without waiting, no delivery before the resume — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/server/enqueue.ts`, `packages/session-pool/src/server/delivery.ts`, `packages/session-pool/src/server/deps.ts`, `packages/session-pool/src/server/pool.ts`, `packages/session-pool/src/server/index.ts`
- Test: `packages/session-pool/tests/server/inputs.test.ts`, `packages/session-pool/tests/server/recovery.test.ts`

**Interfaces:** Produces `EnqueueOptions` and the fourth parameter of `SessionPool.enqueue`.

- [ ] **Step 1:** In `inputs.test.ts` add, on `createBed({ tier: "deep" })` and `openIdle`:
  - "Hung agent does not hold a background enqueue": a main session on `createBed({ tier: "deep", models: [{ id: "model-a", breaksCache: true }] })`, because an unflagged main session holds the milestone and never calls the agent. Start a turn, replace `bed.port.deliver` with one that waits for a `Promise.withResolvers` gate, `await` an `answer` with trigger `{ kind: "answer", id: "a-1" }` and `{ delivery: "background" }` → ok, and `bed.repo.triggerOf(input.id)` has that trigger. Open the gate in `afterEach`, or the red run hangs in `pool.dispose()`.
  - "Background Input is delivered once": idle session, `background` → `until` `bed.port.delivered(id)` has the text; it has length 1 after `finishTurn`.
  - "Failed background delivery is only logged": the running flagged session of the first test, `bed.port.deliver` answers `err(domainError("unavailable", "no"))` → ok; `until` one `input delivery failed` warning with the session id; the Input is `queued`.
  - "Background enqueue refuses an unknown session": `session-not-found`; `bed.queue.list` of that id is empty.
- [ ] **Step 2:** In `recovery.test.ts` add "Milestone enqueued before the resume keeps its effort decision": script the first `session` decision with effort `medium`, `openIdle(bed, mainRequest())`, `restart(bed, true)`, script the next `effort` as `high`, enqueue an `answer` milestone on the new pool → enqueue with the default `awaited`, so its scheduling step has ended when the call returns; the count of effort requests has not grown and `triggerOf` has `outcome: null`. After `recover(ORIGIN)` and one delivery → one effort request, `next.repo.find(id)` has effort `high`, the trigger outcome is `changed`.
- [ ] **Step 3:** Run `bun test packages/session-pool/tests/server/inputs.test.ts packages/session-pool/tests/server/recovery.test.ts` → the hung-agent test times out and the recovery test finds outcome `failed`. The other three are regression guards and may pass already.
- [ ] **Step 4:** Implement `EnqueueOptions`. With `background`, `enqueueInput` starts `scheduleDelivery` with `void`; it never rejects. In `scheduleDelivery`, return when `core.live.get(s) === undefined`, beside the `disposed` check.
- [ ] **Step 5:** Run `bun test packages/session-pool tests/web/composition` → PASS.
- [ ] **Step 6:** Commit `feat(session-pool): enqueue without waiting for the agent (#239)`.

---

## Task 2: Inputs committed as outbox effects — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/requests/src/server/input-effect.ts`, `packages/requests/src/server/draft.ts`, `packages/requests/src/validate/parse-input-effect.ts`, `packages/requests/tests/server/input-effect.test.ts`, `packages/requests/tests/server/draft.test.ts`, `packages/requests/tests/validate/parse-input-effect.test.ts`
- Delete: `packages/requests/src/server/effects.ts`, `packages/requests/tests/server/effects.test.ts` (cases move to the new files)
- Modify: `packages/requests/src/server/run-command.ts`, `packages/requests/src/index.ts`, `packages/requests/tests/fakes/ports.ts`, `packages/requests/tests/server/test-support.ts`, `packages/requests/tests/user/answers.test.ts`, `apps/web/src/lib/server/composition/wire-requests.ts`, `apps/web/src/lib/server/composition/wire-effects.ts`, `apps/web/src/lib/server/composition/requests-adapters.ts`, `tests/web/composition/requests.test.ts`, `tests/web/composition/milestones.test.ts`, `docs/design/workbench/30-platform.md`

**Interfaces:** Consumes `EnqueueOptions`. Produces `INPUT_EFFECT`, `requestEffectHandlers`, `requestsEffectContribution`.

- [ ] **Step 1:** Test support. `setupRequests()` builds `createEffectDispatcher` over `requestEffectHandlers(deps)` with the manual clock, and returns `runInputs: () => Promise<number>` (`runDue`) and `inputEffects()` (rows of `store_effects` with kind `requests.input`). `RecordingRequestInputs.failNext(code: "invalid-input" | "session-not-found" = "invalid-input")`.
- [ ] **Step 2:** Tests in `answers.test.ts`; existing cases that read `h.inputs.inputs` call `h.runInputs()` first.
  - "Input is committed with the command": the three commands on three questions → one pending effect each, `h.inputs.inputs` is `[]`; after `runInputs()` keys are `request:<id>:answer`, `request:<id>:round:1`, `request:<id>:msg:<seq>`.
  - "Failed enqueue keeps the answer": Ship gate with notes `private note`, `failNext()`, answer ok, `runInputs()` → the row is `pending` and `last_error` contains `invalid-input` and not `private note`; advance the clock by 1000 ms, `runInputs()` → one Input, row `done`.
  - "Refused command stores no effect": stale answer → `inputEffects()` is `[]`.
  - The application-raised case sets the main session after the answer and before `runInputs()` → the Input goes to `s-9` with its trigger.
- [ ] **Step 3:** Tests in `input-effect.test.ts`, calling the handler directly:
  - "Repeated effect adds no second Input": same effect twice → one Input.
  - "Missing session ends the effect": no asker and no main session; then an asker with `failNext("session-not-found")` → both resolve, one warning each with `requestId` and code `no-session` / `session-not-found`.
  - "Removed request ends the effect": unknown id → resolves, warning code `request-not-found`.
  - "Failure text stays out of the outbox", one row per source, each throwing `boom secret`: the inputs port → `enqueue-failed`; `mainSessions.of` → `of-failed`; the repository read → `read-failed`. The rejection contains the code and not `secret`. A malformed payload rejects with `malformed-payload`.
  - `parse-input-effect.test.ts`: `inputEffect(...).payload` through JSON round-trips, with and without a trigger; a missing `requestId`, an unknown class and an empty key are `malformed-payload`.
  - `draft.test.ts`: the key is `request:<id>`; a throwing port is logged with code `clear-failed` and does not throw.
- [ ] **Step 4:** Run `bun test packages/requests` → the new tests fail (modules missing, no effect rows).
- [ ] **Step 5:** Implement. `writeOutcome` awaits `uow.enqueueEffect(inputEffect(next, input))` per planned Input, after the message is stored, with the message `seq` appended to the key as `keyOf` does today. `runCommand` calls `clearDraft` after publishing when `outcome.clearDraft` is set. The handler parses the payload, reads the request through `readRepo`, resolves the recipient as `recipientOf` does today, then enqueues.
- [ ] **Step 6:** Run `bun test packages/requests tests/repo/requests-guard.test.ts` → PASS.
- [ ] **Step 7:** Composition tests:
  - `requests.test.ts` "Answer survives a stop right after its commit": answer without starting the effects, dispose the app only, wire a second app on `openStore(ts.path)` with the same `SequentialIdGenerator` (a fresh one repeats `input-1` and violates `inputs.id`), `startEffects`, dispose; repeat with a third app → exactly one `answer` Input for `s-1`, effect `done`.
  - `requests.test.ts` "Answer reaches the asker and clears the draft" runs `EffectDispatcherToken.runDue()` before reading the queue.
  - `milestones.test.ts`: the gate and Stuck cases run `runDue()` before reading triggers. Add "a replayed effect stores a trigger lost after its Input": enqueue the same key through `InputQueueToken` first, then answer and `runDue()` → one Input with that key and one trigger (a regression guard).
- [ ] **Step 8:** Run `bun test tests/web/composition/requests.test.ts tests/web/composition/milestones.test.ts` → FAIL: no Input in the queue; the effect row's `last_error` is `No effect handler registered for kind "requests.input"`.
- [ ] **Step 9:** Define `requestsEffectContribution` in `wire-requests.ts` (handlers resolve `RequestsDepsToken` when an effect runs, as `reviewsEffectContribution` does), register it in `wire-effects.ts`, and pass `{ delivery: "background" }` in `requestInputsOf`. The JSDoc of `bindEffects` says no handler depends on services disposed before the dispatcher; correct it: a `requests.input` effect running at disposal can fail and is retried at the next start.
- [ ] **Step 10:** In the §7 table of `30-platform.md`, move the answer Input row above the "Wrong data or wasted cost" heading row as "Inputs of a request to its asker (`requests`)", R4, state `follows`.
- [ ] **Step 11:** Run `task lint` and `bun test packages/requests tests/web tests/repo` → PASS. Commit `fix(requests): commit a request's Inputs with the command (#239)`.

---

## Task 3: Recovery of missed answers in units — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/units/src/server/resume-answers.ts`, `packages/units/tests/server/resume-answers.test.ts`, `tests/web/composition/answer-recovery.test.ts`
- Modify: `packages/units/src/server/request-answers.ts`, `packages/units/src/server/lifecycle.ts`, `packages/units/src/server/ports.ts`, `packages/units/src/server/deps.ts`, `packages/units/src/server/units-service.ts`, `packages/units/src/store/unit-repository.ts`, `packages/units/src/index.ts`, `packages/units/tests/fakes/ports.ts`, `packages/units/tests/fakes/index.ts`, `packages/units/tests/fakes/repository.ts`, `packages/units/tests/testing/repository-contract.ts`, `packages/units/tests/server/test-support.ts`, `packages/units/tests/server/lifecycle.test.ts`, `apps/web/src/lib/server/composition/unit-requests.ts`, `apps/web/src/lib/server/composition/wire-units.ts`, `apps/web/src/lib/server/composition/wire-effects.ts`, `apps/web/src/lib/server/composition/compose.ts`, `tests/web/composition/support/units-world.ts`, `tests/web/composition/requests-in-unit.test.ts`, `tests/web/composition/reviews.test.ts`, `docs/design/workbench/30-platform.md`

**Interfaces:** Consumes the `requests.input` effect (order test). Produces `RequestAnswers`, `resumeAnswers`, `unitEffectHandlers`, `unitsEffectContribution`.

- [ ] **Step 1:** Contract test "awaitedRequests lists Stuck requests of kept units, then pending amendments": a stuck unit, a dropped stuck unit, a unit without a request, one pending and one applied amendment → two entries in that order. Run `bun test packages/units/tests/store` → FAIL; implement in the SQLite and in-memory repositories → PASS.
- [ ] **Step 2:** `FakeRequestAnswers` with `answer(id, optionId)`, `withdraw(id)` and recorded `calls`; `setupUnits()` adds it as `answers` plus `runEffects()` over `unitEffectHandlers(deps)`.
- [ ] **Step 3:** `resume-answers.test.ts`, without `attachUnitsLifecycle` unless stated. Move `stuckForm` from `lifecycle.test.ts` to `test-support.ts` as `stuckUnits(h, ...names)`.
  - "Missed continue restarts the budget at the next start": status not `stuck`, `stuckRequestId` undefined, the next finish is round 1; `h.answers.calls` has length 1.
  - "Applying twice restarts once": `h.unitsChanged()` grows by 1. A second case publishes the event with the lifecycle attached and then resumes → also 1.
  - "Missed amendment answers are applied": approve a drop of `api`, withdraw a drop of `form` → `applied`, `rejected`, and a new drop of `form` is accepted.
  - "Stop, withdrawal and open requests change nothing".
  - "Closed change is left alone": `h.setChange(changeInfo({ stage: "closed" }))` → no version change and no `outcomes` call for its request. A second case has two stuck units of `CHANGE` with missed `continue` answers, and `changes.get` throws on its first call → the second unit restarted, one pending effect.
  - "Unreadable outcomes do not stop the start": `h.answers.outcomes` throws once → resolves, a warning with code `answers-unread`, one pending effect; `runEffects()` → restarted.
  - "Unknown request is skipped": no outcome → resolves, no log, no effect.
  - "Failed handler is applied without a restart": lifecycle attached, `h.limits.of` throws once, publish `continue` → no bus failure, a warning with the request id and code `answer-failed`, one pending `units.resume`; `runEffects()` → restarted.
  - "One failing answer does not stop the others": two stuck units, `h.limits.of` throws on its first call → resolves, the second restarted, one pending effect; `runEffects()` → the first restarted.
  - "the effect fails while an answer still fails": `h.limits.of` always throws, `runEffects()` → the row is `pending` with one failure, and no second `units.resume` row exists.
- [ ] **Step 4:** Run `bun test packages/units/tests/server/resume-answers.test.ts` → FAIL, module missing.
- [ ] **Step 5:** Implement. `applyOutcome` keeps the routing of `onRequest`. In `resume-answers.ts`, one internal pass returns how many items failed: (1) read `awaitedRequests()`; (2) keep the items whose `changes.get(changeId)` has stage `started`, a throw being logged and counted per item; (3) read `outcomes` once for the kept ids, or not at all when there are none; (4) `applyOutcome` per item, a throw being logged and counted. A throw in (1) or (3) is logged with code `answers-unread` and counts as one. `resumeAnswers` stores the effect when the count is above 0; the handler throws `answers not applied: <n>` instead. The lifecycle handlers catch, log and store the effect; they no longer let the failure reach the bus.
- [ ] **Step 6:** Run `bun test packages/units tests/repo/units-guard.test.ts` → PASS.
- [ ] **Step 7:** Test support in `units-world.ts`: `ids`, `modules` and `reopen` (see Contracts), and `buildWorld` (now taking the options of `setup`) and `startAndCommit` moved from `requests-in-unit.test.ts`, so a red finish at `fix_rounds: 1` makes `form` stuck. Then `answer-recovery.test.ts`:
  - "Stuck answer missed before a stop is applied at start": `setup({ loops: { fix_rounds: 1 } })` of `units-world.ts`; make `form` stuck; `reopen(w, { units: false })` and answer `continue`; `reopen(w, { units: true })` → `form` is not `stuck`.
  - "Budget restarts before the answer is replayed": the same state with `modules: [orchestratorMigrations]`, without which `composeApp` rejects the database as `corrupted migrations`. `FakeMainSessions` stores no session row, so insert an `idle` row whose id is the change's `mainSession` through `sqliteSessionRepository`; otherwise the effect ends as `session-not-found`. Dispose the app, add a SQLite trigger that aborts an insert into `inputs` while any `unit.stuck_request_id` is not null, and run `composeApp` as `compose.test.ts` does (`testAppConfig` with `databasePath: w.storePath`, fake forge, `InMemoryKeychain`) → the `requests.input` row is `done` with `last_error` null, and the queue holds the `answer` Input.
- [ ] **Step 8:** Run it → FAIL: `answers` is not bound and `startUnits` recovers nothing.
- [ ] **Step 9:** Implement `requestAnswersOf` over `sqliteRequestRepositories(store)`, `unitsEffectContribution` in `wire-units.ts` registered in `wire-effects.ts`, and `startUnits` (resolve the lifecycle, then await `resumeAnswers()`). In `compose.ts` move `await startUnits(scope)` to directly after `startReviews`, before `startEffects`; the test helpers await it.
- [ ] **Step 10:** In the §7 table, move the budget restart row above the "Wrong data or wasted cost" heading row as "Answers and withdrawals `units` waits for", R7, state `follows`. Keep the "Lost work" heading: the #244 row stays under it.
- [ ] **Step 11:** Run `task check` → PASS. Commit `fix(units): recover missed Stuck and amendment answers (#239)`.

---

## Scenario → test

`requests` (`packages/requests/tests/`; existing tests keep their names and call `runInputs()` where they read Inputs)

- Answering a request, all six scenarios → existing cases in `user/answers.test.ts` and `domain/answer.test.ts`
- Request changes and rounds, all three scenarios → existing cases in `user/answers.test.ts` and `domain/rounds.test.ts`
- Discuss keeps the request open → `user/answers.test.ts` "stores the message and queues one instruction; the state is unchanged"
- Application-raised request reaches the main session → `user/answers.test.ts`, extended in Task 2 Step 2
- Failed enqueue keeps the answer; Input is committed with the command; Refused command stores no effect → `user/answers.test.ts`, same names
- Repeated effect adds no second Input; Missing session ends the effect; Removed request ends the effect; Failure text stays out of the outbox → `server/input-effect.test.ts`, same names

`session-pool` (`packages/session-pool/tests/server/`)

- Hung agent does not hold a background enqueue; Background Input is delivered once; Failed background delivery is only logged; Background enqueue refuses an unknown session → `inputs.test.ts`, same names
- Milestone enqueued before the resume keeps its effort decision → `recovery.test.ts`, same name
- Input delivery through the pool (modified): Gate answer and Stuck answer reach the pool as a milestone → `tests/web/composition/milestones.test.ts`, same names, with `runDue()`; its other six scenarios keep their existing tests

`units-and-evidence`

- All nine scenarios → `packages/units/tests/server/resume-answers.test.ts`, same names

`composition-root` (`tests/web/composition/`)

- Composition root (modified): Answer reaches the asker and clears the draft → `requests.test.ts`, same name, with `runDue()`; its other scenarios keep their existing tests
- Answer survives a stop right after its commit → `requests.test.ts`, same name
- Stuck answer missed before a stop is applied at start; Budget restarts before the answer is replayed → `answer-recovery.test.ts`, same names
