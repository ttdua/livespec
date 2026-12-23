# Requests In Unit Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A Stuck or amendment request commits with the command that causes it, or not at all.

**Architecture:** `requests` exports operations that open a request through a caller's unit. The `StuckRequests` and `UnitRequests` ports open the transaction (the composition adapter does it on the whole app database) and hand the command an opener bound to it. `changes` and `units` run every unit of `runCommand` and `commit` through those ports.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, `bun:test`.

## Global Constraints

- No new dependency, schema or migration. `changes` and `units` never import `@livespec/requests`.
- Inside a transaction, read and write only through the unit's `trx`: the store has one connection, so any other access deadlocks and shows up as a test timeout.
- No type assertion and no lint suppression in production code.
- Tests live in `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- Logs carry ids and codes only.
- TDD: run each new test and see it fail for the stated reason before implementing.

## Review Focus

- An opener that reads through the outer store deadlocks → every adapter test runs on a real SQLite store (Tasks 2 and 3).
- A refusal after the opener ran would commit an orphan → `h.requests.amendments` is empty after a refusal on the reloaded plan (Task 3).
- A command that loses the plan version is decided again → one request, not two (Task 3).
- A Stuck request answered `stop` must not be raised again by the next refused start → same request count (Task 3).
- A unit stuck again after `continue` needs a new request → different key and id (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `InUnitDeps` | new | `Pick<RequestsServiceDeps, "repos" \| "clock" \| "ids" \| "tracer">` | yes (`@livespec/requests`) |
| `RequestUnit` | modified (now exported) | `UnitOfWork<OutboxTables & RequestsTables, DomainEvent>` | yes |
| `openInUnit` | new | `(deps: InUnitDeps, unit: RequestUnit, input: NewRequest) => Promise<Result<Request, RequestError>>`; throws for a gate kind; span `requests.openInUnit` | yes |
| `raiseIterationStuckInUnit` | new | `(deps: InUnitDeps, unit: RequestUnit, cap: IterationStuck) => Promise<RequestId>`; throws when refused; span `requests.raiseIterationStuckInUnit` | yes |
| `RequestsService.raiseIterationStuck` | removed | also removed from `RequestQueries` | yes |
| `StuckRaiser` | new | `{ raise(req: { changeId: ChangeId; iterations: number; reason: string }): Promise<RequestId> }` | yes (`@livespec/changes`) |
| `StuckRequests` | modified | `{ transact<T>(work: (unit: ChangeUnit, stuck: StuckRaiser) => Promise<T>): Promise<TransactResult<T, DomainEvent>>; answer(…) unchanged }` | yes |
| `ChangeUnit` | modified (moved) | declared in `server/ports.ts`, re-exported from `server/deps.ts`; same shape | yes |
| `UnitContext` (`changes`) | modified | `+ stuck: StuckRaiser` | no |
| `UnitRequestOpener` | new | `{ openAmendment(req: { projectId; changeId; unitId?; unitName; op; reason; sessionId?; key; planVersion: number }): Async<RequestId, "invalid-request">; raiseStuck(req: { projectId; changeId; unitId; unitName: string; rounds: number; key: string; planVersion: number }): Promise<RequestId> }` | yes (`@livespec/units`) |
| `UnitRequests` | modified | `{ transact<T>(work: (unit: UnitsUnit, open: UnitRequestOpener) => Promise<T>): Promise<TransactResult<T, DomainEvent>> }` | yes |
| `UnitsUnit` | modified (moved) | declared in `server/ports.ts`, re-exported from `server/deps.ts`; same shape | yes |
| `UnitsDecision.stuck` | new | `readonly stuck?: { readonly unitId: UnitId; readonly rounds: number }` | no |
| `FollowUp` | modified | only the `start-base` member remains | no |
| `decideMissingStuck` | new, replaces `decideStuckStored` | `(plan: UnitPlan \| undefined, unit: Unit \| undefined, status: UnitStatusView \| undefined) => Decided` | no |
| `PlainCommand.decide` | modified | `(state: UnitsState, facts: F, open: UnitRequestOpener) => Decision<V> \| Promise<Decision<V>>` | no |
| `stuckRequestsOf` | modified | `(deps: { store: Store; clock: Clock; requests: InUnitDeps; queries: Pick<RequestQueries, "stuckAnswer"> }) => StuckRequests` | no |
| `unitRequestsOf` | modified | `(deps: { store: Store; clock: Clock; requests: InUnitDeps }) => UnitRequests` | no |
| `requestUnitDepsOf` | new | `(r: Resolver) => InUnitDeps` in `wire-requests.ts` | no |
| `FakeStuckRequests`, `FakeUnitRequests` | modified | `constructor(db, clock: Clock)`; `transact` runs a real transaction | test entries |

---

## Task 1: Open requests inside a caller's transaction — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/requests/src/server/insert.ts`, `packages/requests/src/server/in-unit.ts`, `packages/requests/tests/server/in-unit.test.ts`
- Modify: `packages/requests/src/server/commands.ts`, `packages/requests/src/server/deps.ts`, `packages/requests/src/server/queries.ts`, `packages/requests/src/index.ts`, `apps/web/src/lib/server/composition/wire-requests.ts`

**Interfaces:** Produces `openInUnit`, `raiseIterationStuckInUnit`, `InUnitDeps`, `RequestUnit`, `requestUnitDepsOf`. `raiseIterationStuck` on the service stays until Task 2.

- [ ] **Step 1:** Write `in-unit.test.ts` on `setupRequests()`, with a helper that runs `transact(h.store.db, h.clock, (unit: RequestUnit) => work(unit))`. `stuckInput()` is `must(validateNewRequest(question({ kind: "stuck", key: "k1" })))`, so that it has the type `NewRequest`; the evidence and gate cases override or validate their input the same way. Tests:
  - "Request rolls back with the caller": open, then throw `boom` → rejects; `h.repo().listWaiting(P1)` is `[]`; `h.bus.published` is `[]`.
  - "Committed request publishes through the caller": returned `events` map to `["request.opened"]` with the request id; stored `round` 1 and `state` `{ stage: "open", awaitingRevision: false }`; `h.bus.published` is empty until the test calls `publishAfterCommit(h.bus, events, h.logger)`, then holds that one event.
  - "Same key inside a unit returns the stored request": open through the service first; the in-unit call returns that id and `events` is `[]`.
  - "Incomplete request is refused inside a unit": `content.evidence: []` → `codeOf` is `incomplete-request`; nothing stored after commit.
  - "Gate kinds are rejected": first open a valid Stuck request in the unit, then `openInUnit` a `gate("define-gate")` → rejects; nothing stored.
  - "No resolver call inside a transaction": make the evidence fake reject on `resolveMany` → the request is stored.
  - "The iterations cap request is stored with the application content": `raiseIterationStuckInUnit` stores key `stuck:c1:4` and the content asserted today in `queries.test.ts`.
  - "A refused iterations cap request throws": an empty `reason` → rejects; nothing stored.
  - "A refusal sets the span's error code": span `requests.openInUnit` has `project.id` and `error.code` `incomplete-request`.
- [ ] **Step 2:** Run `bun test packages/requests/tests/server/in-unit.test.ts` → FAIL, module not found.
- [ ] **Step 3:** Move `openGateOf`, `existingOrBlocked` and the body of the `insertNew` transaction into `insert.ts` as `existingOrBlocked(repo, valid)` and `insertInUnit(deps: InUnitDeps, unit: RequestUnit, valid: NewRequestValid): Promise<RequestResult<Request>>`; `commands.ts` calls both. Narrow `unitRepo` and `factsOf` in `deps.ts` to the `Pick` they use.
- [ ] **Step 4:** Implement `openInUnit`: check `isGateKind(input.kind)` and throw before validating, then `validateNewRequest`, then `insertInUnit`, inside `traced`. Implement `raiseIterationStuckInUnit` on top of it with `stuckRequest(q)`, exported from `queries.ts` until Task 2 moves it. Doc comments state that the caller publishes the events and may cite only items it read or writes in the unit.
- [ ] **Step 5:** Export the four names from `index.ts`. Add `requestUnitDepsOf(r)` to `wire-requests.ts`: `sqliteRequestRepositories`, `ClockToken`, `IdGeneratorToken`, `TracerToken`. It does not resolve the requests service, so it can form no cycle.
- [ ] **Step 6:** Run `bun test packages/requests` and `task lint:types` → PASS. Commit `feat(requests): open requests inside a caller's transaction (#246)`.

---

## Task 2: Return past the iterations cap in one transaction — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/changes/src/server/ports.ts`, `packages/changes/src/server/deps.ts`, `packages/changes/src/server/run-command.ts`, `packages/changes/src/server/phases.ts`, `packages/changes/src/index.ts`, `packages/changes/tests/fakes/ports.ts`, `packages/changes/tests/fakes/ports.test.ts`, `packages/changes/tests/server/test-support.ts`, `packages/changes/tests/server/in-unit.test.ts`, `packages/changes/tests/server/phases.test.ts`
- Modify: `packages/requests/src/server/requests-service.ts`, `packages/requests/src/server/queries.ts`, `packages/requests/src/server/in-unit.ts`, `packages/requests/tests/server/queries.test.ts`, `packages/requests/tests/server/in-unit.test.ts`, `packages/requests/tests/server/test-support.ts`, `packages/requests/tests/user/answers.test.ts`
- Modify: `apps/web/src/lib/server/composition/requests-adapters.ts`, `apps/web/src/lib/server/composition/wire-requests.ts`, `tests/web/dev-fixture/board-seed.test.ts`
- Create: `tests/web/composition/stuck-requests-adapter.test.ts`

**Interfaces:** Consumes `raiseIterationStuckInUnit`, `requestUnitDepsOf`. Produces the new `StuckRequests` and `StuckRaiser`.

- [ ] **Step 1:** Change the port types. The doc comment of `StuckRequests.transact` tells callers to raise only after every check has passed, because a returned refusal still commits, and to read only through the unit. Update `FakeStuckRequests`: `transact` runs `transact(db, clock, …)` and passes `{ raise: (req) => this.raise(req) }`, so a test can replace `raise`. On a throw it restores `raised` to its content before the call. Construct it with the store and clock in `test-support.ts` (create the clock before the fakes), `in-unit.test.ts`, `board-seed.test.ts` and `ports.test.ts` (which now needs `createTestStore`). Fake test: "a rolled back transaction drops the raised request".
- [ ] **Step 2:** Add to "Change iterations cap" in `phases.test.ts`:
  - "Failed Stuck request leaves no row": `h.stuck.raise = async () => { throw new Error("down"); }` → `returnTo` rejects with `down`; the timeline length and the published event count are unchanged; with `raise` restored, the return gives `stuck-raised`.
  - "Row without a request gets its request": after the cap is raised, empty `h.stuck.raised`; the repeated return is `stuck-raised` with an id in `h.stuck.raised`, and there is one `stuck-raised` row.
- [ ] **Step 3:** Run `bun test packages/changes/tests/server/phases.test.ts` → the first test FAILS, because the row is committed before the raise.
- [ ] **Step 4:** `attemptUnit` runs through `deps.stuck.transact((uow, stuck) => …)` and puts `stuck` in `UnitContext`. In `returnToPhase`, an async `decide` raises when the decision is `cap-reached` and returns the `ReturnOutcome` as its result. Delete `afterReturn` and the `Returned` type. The phase entry Input still goes after commit and only for `moved`.
- [ ] **Step 5:** Write `stuck-requests-adapter.test.ts` on `createTestStore<AppDatabase>` with the `changes` and `requests` migrations and a started change inserted through `sqliteChangeRepositories`:
  - raising in `transact` stores a `stuck` request with origin from the change's phase, evidence `[{ kind: "change", id, version }]` and key `stuck:<id>:<iterations>`, and returns its `request.opened` event;
  - work that throws after the raise leaves no request;
  - an unknown change rejects.
- [ ] **Step 6:** Implement `stuckRequestsOf`. The opener reads the change with a helper typed `(unit: ChangeUnit, id: ChangeId)`, because passing the app transaction straight to `sqliteChangeRepositories` does not type-check. `requestAdaptersOf` passes `requestUnitDepsOf(r)`.
- [ ] **Step 7:** Remove `raiseIterationStuck` from the service, `RequestQueries` and `queries.ts`, and move `stuckRequest` into `in-unit.ts`. Add `raiseStuckStored(h, cap)` to `packages/requests/tests/server/test-support.ts` (transact, then publish) and use it in `queries.test.ts` and `answers.test.ts`. The content and idempotency tests of `raiseIterationStuck` move to `in-unit.test.ts` with their assertions unchanged; "raised once per change and count…" replaces the content test of Task 1.
- [ ] **Step 8:** Run `bun test packages/changes packages/requests tests/web/composition tests/web/dev-fixture tests/repo` and `task lint:types` → PASS, including both "Iteration cap raises a stored Stuck request" tests. Commit `fix(changes): raise the iterations cap request in the return's transaction (#246)`.

---

## Task 3: Finish, missing Stuck request and amendment in one transaction — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/units/src/domain/decision.ts`, `packages/units/src/domain/evidence.ts`, `packages/units/src/domain/stuck.ts`, `packages/units/src/server/ports.ts`, `packages/units/src/server/deps.ts`, `packages/units/src/server/run-command.ts`, `packages/units/src/server/stuck-requests.ts`, `packages/units/src/server/evidence-commands.ts`, `packages/units/src/server/amendments.ts`, `packages/units/src/server/base-runs.ts`
- Modify: `packages/units/tests/domain/evidence.test.ts`, `packages/units/tests/domain/stuck.test.ts`, `packages/units/tests/fakes/ports.ts`, `packages/units/tests/fakes/ports.test.ts`, `packages/units/tests/server/test-support.ts`, `packages/units/tests/server/evidence-commands.test.ts`, `packages/units/tests/server/amendments.test.ts`, `packages/units/tests/server/lifecycle.test.ts`
- Modify: `apps/web/src/lib/server/composition/unit-requests.ts`, `apps/web/src/lib/server/composition/wire-units.ts`, `tests/web/composition/units-adapters.test.ts`

**Interfaces:** Consumes `openInUnit`, `requestUnitDepsOf`. Produces the new `UnitRequests` and `UnitRequestOpener`.

- [ ] **Step 1 (domain):** Failing tests:
  - `evidence.test.ts`: the fifth red round gives `r.value.stuck` equal to `{ unitId: form.id, rounds: 5 }` and `followUps` `[]`; a green finish has no `stuck`.
  - `stuck.test.ts`: `decideMissingStuck` for a stuck unit without an id bumps the plan and sets `stuck` with the status's budget as `rounds`; it is `noChange()` for no plan, an unknown or dropped unit, a stored id, or a status other than `stuck`.

  Implement both. Keep `decideStuckStored` and its tests until Step 4, because `stuck-requests.ts` still imports it. Remove `raise-stuck` and `open-amendment` from `FollowUp`, and the `kind` check in `startBaseRuns` that this makes redundant.
- [ ] **Step 2 (port and fake):** Change the port types, with the same doc comment on `UnitRequests.transact` as on `StuckRequests.transact`. `FakeUnitRequests.transact` passes an opener that calls `this.openAmendment` and `this.raiseStuck`, so tests can replace them, and restores both lists on a throw. In `setupUnits`, create the clock before the fakes. Update the fake tests for the new fields and add "a rolled back transaction drops the opened requests".
- [ ] **Step 3 (finish):** In `evidence-commands.test.ts`:
  - Replace "storing the Stuck request id is its own write" with "Last round is stored with its Stuck request": `h.unitsChanged()` has length `2 + 10`, the last version equals the stored plan's, and the raised request has `planVersion` equal to it and `unitName` `form`.
  - "Failed Stuck request records no round": four red rounds, then a red fifth finish with `h.requests.raiseStuck` throwing `down` → `finish` rejects with `down`; four finish receipts; status `running`; `attempts()` has length 4. With it restored, the repeated finish records round 5 and `h.requests.stuck` has length 1.

  Run → FAIL. Then implement `withStuckRequest(open: UnitRequestOpener, units: readonly Unit[], d: UnitsDecision): Promise<UnitsDecision>` in `with-stuck-request.ts` (changed during apply: in `stuck-requests.ts` it formed an import cycle with `run-command.ts`): when `d.stuck` is set, call `raiseStuck` with `planVersion: d.plan.version` and `key: stuckKey(unit)`, and return the decision with the unit carrying the id. `commit` runs through `deps.requests.transact`, awaits `decide(state, open)`, applies `withStuckRequest`, then writes. Remove the follow-up handling from `afterCommit`.
- [ ] **Step 4 (missing request):** Add a helper `lateFinding(form)`: four red rounds, a green fifth, then `h.reviews.set(CHANGE, new Map([[form, { latestClean: false, openFindings: 1 }]]))`. It replaces the two re-raise tests ("a throwing PlanLimits on re-raise…" and "a stuck unit without a stored Stuck id…"):
  - "Finding after a green last round raises Stuck on the next start": no request before; two starts both give `unit-stuck`; one request, its id stored on the unit.
  - "Missing Stuck request publishes once": `h.unitsChanged()` grows by 1 on the first start and by 0 on the second.
  - "Failed raise keeps the refusal": `raiseStuck` throws a `TypeError` → `unit-stuck`; the last log is a `warn` with `code: "stuck-raise-failed"`, `errorName: "TypeError"` and the ids; restored, the next start stores the id.
  - "The missing request and its id are stored together": a trigger `before insert on unit` that aborts → `unit-stuck`, `h.requests.stuck` is `[]` and `stuck-raise-failed` is logged; with the trigger dropped, the next start gives one request and its stored id.
  - "A refused finish publishes no attempt": `finish` on that unit gives `unit-stuck` and `attempts()` is unchanged.

  In `lifecycle.test.ts`: after `stop`, a refused start raises nothing more; after `continue` and five more red rounds, a second request with a different id is raised.

  Run → only "The missing request and its id are stored together" FAILS; the others describe behaviour that must stay.

  Implement `raiseMissingStuck(deps, unitId): Promise<void>` with `runPlain` (name `raiseMissingStuck`; gather the budget and reviews, derive the status in `decide`). It catches and logs, and never throws. Delete `raiseStuck`, `reraiseStuck` and `decideStuckStored`.
- [ ] **Step 5 (amendment):** In `amendments.test.ts`:
  - Replace the orphan warning test with "Refused on the reloaded plan": wrap `h.spec.of` so that the gather also stores another pending amendment of `form` through `h.repo().putAmendment` → `invalid-amendment`, and `h.requests.amendments` is `[]`.
  - "Failed amendment request stores nothing": `openAmendment` throws → rejects; no amendment is stored and the plan version is unchanged. Extend the existing `refuseAmendments` test to compare the plan version.
  - "A lost plan version opens one request": bump the stored plan version once during the first gather → the amendment is stored and `openAmendment` was called once. Count the calls: the fake is idempotent by key, so its list hides a second call.
  - The first test's expected request gains `planVersion: before + 1`.

  Run → "Refused on the reloaded plan", "A lost plan version opens one request" and the `planVersion` assertion FAIL. Then implement: `gather` only reads the foreign facts (`change`, `doneNames`, `spec`). `decide` builds the facts from the reloaded state, returns the refusal of `checkAmendment`, computes the key, opens the request, and calls `decideRequestAmendment`. An opener refusal stays `invalid-amendment` with its message. Delete the orphan logging.
- [ ] **Step 6 (adapter):** Rewrite `describe("UnitRequests")` in `units-adapters.test.ts` on `createTestStore<AppDatabase>` with the `changes` and `requests` migrations and `changeAt("build")` inserted. Keep the current content assertions, read from the stored request, and check that the unit evidence has `version` equal to `planVersion`. Add: work that throws after opening leaves no request; a change that is not started gives `invalid-request` for an amendment and rejects for a Stuck request. Then implement `unitRequestsOf` with an opener over `openInUnit`; annotate `amendmentOf` and `stuckOf` as `Promise<NewRequest | undefined>`, and the `subject`, `origin` and `evidence` that `aboutChange` returns with the `NewRequest` field types, so that no `kind` is widened; the units repository dependency goes. `wire-units.ts` passes `requestUnitDepsOf(r)`; `planGatesOf` keeps the requests service.
- [ ] **Step 7:** Run `bun test packages/units tests/web/composition tests/repo` and `task lint:types` → PASS. `rg -n "reraiseStuck|decideStuckStored|amendment-request-orphaned" packages apps tests` finds nothing. Commit `fix(units): open Stuck and amendment requests in the command's transaction (#246)`.

---

## Task 4: Atomicity on the real wiring, and docs — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `tests/web/composition/support/units-world.ts`, `tests/web/composition/requests-in-unit.test.ts`
- Modify: `tests/web/composition/units.test.ts`, `docs/design/workbench/30-platform.md`

- [ ] **Step 1:** Move `setup`, `SwitchableVerify`, `changeInPlan`, `writeRequirement`, `openChangeWorktree` and `writeForm` from `units.test.ts` to `units-world.ts`. `setup` takes `loops?: Readonly<Record<string, number>>` for the manifest and also returns `storePath`, `bus` and `git` (changed during apply: root tests cannot import `kysely`, so the trigger goes through a second `bun:sqlite` connection). Run `bun test tests/web/composition/units.test.ts` → PASS, unchanged.
- [ ] **Step 2:** Write `requests-in-unit.test.ts` with `loops: { change_iterations: 0, fix_rounds: 1 }`. A helper installs `create trigger fail_write before insert on <table> begin select raise(abort, 'boom'); end` just before the command and drops it after. One table-driven test per row:

  | Command | Trigger on | Nothing left behind |
  |---|---|---|
  | `returnToPhase` to `define` from `build` | `change_step` | no waiting request |
  | same | `request` | no `stuck-raised` row |
  | `finish` red on round 1 of 1 | `unit_receipt` | no waiting request |
  | same | `request` | no finish receipt, unit `running` |
  | `requestAmendment` (edit `form`) | `unit_amendment` | no waiting request |
  | same | `request` | no pending amendment, same plan version |

  Each row asserts that the command rejects, that no `request.opened`, `change.*`, `units.changed` or `unit.attempt-finished` event was published by it (`finish` does publish `verify.*` before its transaction), and that after the trigger is dropped the repeated command succeeds with exactly one waiting request of the expected kind. Wait for the plan lock before the `finish` and `requestAmendment` rows, because a late lock publishes `units.changed` and moves the version. For `finish`, start the unit red, then commit in `unitPath(…)` with `git.writeFile` and `git.commitAll`, trailer `Livespec-Unit: per-ip-cap/form`.
- [ ] **Step 3:** Run `bun test tests/web/composition/requests-in-unit.test.ts` → PASS. To prove the test can fail, move the raise in `returnToPhase` after the transaction locally and see the `request` row fail, then before it and see the `change_step` row fail, and revert (corrected during apply).
- [ ] **Step 4:** Edit §7 of `30-platform.md`:
  - R3: add that when the caller's package cannot name the other tables, its port opens the transaction and hands the command an opener bound to it (`StuckRequests`, `UnitRequests`).
  - R5: drop `reraiseStuck` from the examples.
  - Table: the #246 row becomes "follows" and moves to the followed rows. Under "Wrong data or wasted cost" add two rows, "Review-round Stuck request (`reviews`)" and "Finding decision request (`reviews`)", each R3, "same-store write outside the unit: to fix (#303)".
- [ ] **Step 5:** Run `task check` → PASS. Commit `test(composition): prove request atomicity on the real wiring (#246)`, with the docs in the same commit.

---

## Scenario → test

`requests`
- Request rolls back with the caller → `requests/tests/server/in-unit.test.ts`, same name
- Committed request publishes through the caller → `in-unit.test.ts`, same name
- Same key inside a unit returns the stored request → `in-unit.test.ts`, same name
- Incomplete request is refused inside a unit → `in-unit.test.ts`, same name
- Gate kinds are rejected → `in-unit.test.ts`, same name
- No resolver call inside a transaction → `in-unit.test.ts`, same name
- Unresolvable reference is refused by name → `commands.test.ts`, "an unresolved unit is listed alone and nothing is stored" (existing)
- Approval counts only for its iteration → `queries.test.ts`, "counts only the approved iteration" (existing)
- Stuck raised once → `in-unit.test.ts`, "raised once per change and count…" (moved), and `queries.test.ts`, "its answer reads allowing, not-allowing or pending"
- Open blocking request is a status reason → `queries.test.ts`, "openBlockingByChange lists open blocking requests…" (existing)

`change-lifecycle`
- The cap raises Stuck → `phases.test.ts`, same name (existing)
- An allowing answer moves past the cap → `phases.test.ts`, same name (existing)
- An unanswered Stuck request does not move → `phases.test.ts`, same name (existing)
- Failed row leaves no Stuck request → `requests-in-unit.test.ts`, row 1
- Failed Stuck request leaves no row → `phases.test.ts`, same name, and `requests-in-unit.test.ts`, row 2
- Row without a request gets its request → `phases.test.ts`, same name

`units-and-evidence`
- Approved edit changes the lock, Unapproved amendment changes nothing → `lifecycle.test.ts` (existing)
- Dropping a dependency is refused → `amendments.test.ts`, "Dropping a dependency is refused and no request is opened" (existing)
- Failed amendment leaves no request → `requests-in-unit.test.ts`, row 5
- Failed amendment request stores nothing → `amendments.test.ts`, same name, and `requests-in-unit.test.ts`, row 6
- Refused on the reloaded plan → `amendments.test.ts`, same name
- Rounds numbered from 1 → `evidence-commands.test.ts`, same name (existing)
- Five red rounds raise Stuck → `evidence-commands.test.ts`, "Five red rounds raise Stuck once…" (existing)
- Continue restarts the budget → `lifecycle.test.ts` (existing)
- Last round is stored with its Stuck request → `evidence-commands.test.ts`, same name
- Failed Stuck request records no round → `evidence-commands.test.ts`, same name, and `requests-in-unit.test.ts`, row 4
- Failed receipt leaves no Stuck request → `requests-in-unit.test.ts`, row 3
- Finding after a green last round raises Stuck on the next start → `evidence-commands.test.ts`, same name
- Failed raise keeps the refusal → `evidence-commands.test.ts`, same name
- Write publishes the version → existing `units.changed` version test in `packages/units/tests/server/`
- Missing Stuck request publishes once → `evidence-commands.test.ts`, same name
