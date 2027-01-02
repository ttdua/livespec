# Plan Gate Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions D1 to D14).

**Goal:** Building starts only from the plan the user approved, and every wait on the way there has somebody who acts next.

**Architecture:** `units` numbers versions, guards plan writes and prepares an approval inside a caller's transaction. `requests` and `changes` reach it through ports whose adapters are bound to one transaction in the composition root. Messages that wake the main agent are outbox effects stored with their cause. A feature `plan-gate` adds the main view to the request frame.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, valibot, Svelte 5 with SvelteKit remote functions, `bun:test`, e2e Army.

## Global Constraints

- Before Task 1, in every worktree: `bun install --frozen-lockfile`, `task build:web`, then `bun test tests/repo` is green.
- Every commit runs `task lint` over the whole repository, so each task ends with the app compiling. A changed port is bound in the same task, at least with its final type.
- Inside a transaction use only its `trx`; anything else deadlocks on the single connection.
- Production code has JSDoc only: no other comments, no type assertions, no new lint suppressions. Do not write an object key `then`.
- `domain/` modules read no clock, id or random value. `units` imports neither `requests`, `changes` nor `repo-git`; `requests` does not import `units`.
- Svelte: `.svelte` files render only; logic lives in `use-*.svelte.ts` hooks or `domain/`. Components do not import `*.remote.ts`. Client modules import no package root that reaches the store: types only, or `@livespec/units/edits`.
- Logs and stored effect errors carry ids, counts and codes, never a `Verify` command, its output, notes or reasons.
- Tests live in `packages/<name>/tests/`, `tests/web/<feature>/`, `tests/e2e/`, `tests/journeys/`. TDD: see each new test fail for the stated reason first. No sleep, retry or raised timeout.
- No new dependency. Test titles are the scenario names of the specs.

## Review Focus

- The last two base runs end at the same moment → one message, not none and not two (Task 4, step 7).
- The user approves, then the agent writes the same plan again without a difference → still `gate-approved` (Task 4, step 3).
- `Verify` output or a unit name that holds HTML or a reference chip → shown as text (Task 9, step 5).
- The user edits a tag, and the plan is then written with a file that infers another one → after the Reload the sent edit holds the new tag and is accepted (Task 9, step 3).
- A change with `dependencyBlock: start` waits in `define`; its last dependency is merged → it is woken there too (Task 5, step 6).

---

## Contracts

`Async<T, E>` is that of `@livespec/contracts`.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Unit.version`, `UnitPlan.revision`, `UnitPlan.revisedAt` | new | `number`, `number`, `Date` | yes (`@livespec/units`) |
| `UnitsDecision.plan` | modified | `NextPlan = Omit<UnitPlan, "revision" \| "revisedAt"> & Partial<Pick<…>>`; decide functions keep the stored values | no |
| `numberChanges` | new | `(before: { plan?: UnitPlan; units: readonly Unit[] }, d: UnitsDecision, at: Date) => { plan: UnitPlan; units: readonly Unit[] }`, in `domain/versions.ts` | no |
| migration `202701110000_units_versions_and_base_report` | new | `unit.version integer not null default 1`; `unit_plan.revision integer not null default 1`, `revised_at integer not null default 0`; then both versions are set to the plan's `version`; `unit_base_report(change_id text primary key, seq integer not null, state text not null)` with state `starting`, `waiting` or `done` | stored |
| `ClassificationEdit` | new | `{ unit: string; difficulty: Difficulty; tags: readonly CapabilityTag[]; buildMode: BuildMode }`, `unit` is the unit id; all values, not a patch | yes (`/edits`) |
| `parseEdits` | new | `(raw: unknown) => Result<readonly ClassificationEdit[], DomainError<"invalid-edits">>`; `undefined` gives `[]` | yes (`/edits`) |
| `editLines` | new | `(unit: { name: string; classification: UnitClassification }, edit: ClassificationEdit) => readonly string[]`: `Difficulty: high`, `Tags: backend, data`, `Build mode: subagent`, changed fields only | yes (`/edits`) |
| `inferTags` | re-exported | as today | yes (`/edits`) |
| `PlanReason` | new | `{ code: "too-many-units" \| "too-many-capabilities" \| "security" \| "data"; message: string; units: readonly string[] }` | yes |
| `ChangeInfo.phase` | modified | `+ checks: readonly string[]` | yes |
| `needsAdvice` | modified | `(planned: PlannedUnit, stored: Unit \| undefined, same: { digest: string; unitCount: number; storedCount: number }) => boolean`; `classificationOf` keeps the stored advice when it is false | no |
| `UnitsService.planReview` | new | `(changeId: ChangeId) => Promise<readonly PlanReason[]>` | yes |
| `UnitsService.classify`, `UnitsService.checkBase` | removed | – | yes |
| `PlanIssue.code` | modified | `+ "no-plan"` | yes |
| `UnitsErrorCode` | modified | `+ "gate-approved"` | yes |
| `AppAdapters.decoratePlanApprovals` | new | `(real: PlanApprovals) => PlanApprovals` | no |
| `BaseRunStart` | new | `{ unit: string; state: "finished"; outcome: VerifyResult["outcome"]; reason?: string } \| { unit: string; state: "running" \| "not-started" }` | yes |
| `UnitsService.writePlan` result | modified | `{ view: UnitsView; runs: readonly BaseRunStart[]; reportFollows: boolean }` | yes |
| `UnitsService.preparePlanGate` | new | `(changeId: ChangeId) => Promise<{ failing: readonly PlanIssue[]; waivable: readonly PlanIssue[]; plan?: UnitPlan; units: readonly Unit[]; runs: readonly BaseRunStart[]; reportFollows: boolean }>`; `runs` is required by the spec and was missing here; approved by the owner on 2027-01-01 | yes |
| `PlanGuard` | new | `{ state(changeId: ChangeId): Promise<"writable" \| "approved" \| "left-plan" \| "closed" \| "paused"> }`; the last two were added during apply, so that a change closed or paused during a write is refused with its own code; approved by the owner on 2027-01-01 | yes |
| `UnitRequests.transact` | modified | `work(unit, open, guard: PlanGuard)` | yes |
| `PlanApprovalReads` | new | `{ change: ChangeFacts["get"]; spec: ChangeSpec["of"]; limits: PlanLimits["of"]; runs(changeId: ChangeId, units: readonly Unit[]): Promise<readonly VerifyRunListing[]> }`, all bound to the unit; `runs` gave `BaseRunFact[]` until Task 6, which would have needed the mapping of `units` in the app; changed by the owner on 2027-01-02 | yes |
| `preparePlanApprovalInUnit` | new | `(deps: { repos: UnitRepositoryFactory; ids: IdGenerator; clock: Clock }, unit: UnitsUnit, reads: PlanApprovalReads, q: { changeId: ChangeId; phaseId: string; iteration: number; edits: unknown }) => Promise<PreparedPlanApproval>` | yes |
| `PreparedPlanApproval` | new | `{ refusal: DomainError<string> } \| { changes: readonly string[]; apply(at: Date): Promise<void> }`; refusal codes `plan-moved`, `no-plan`, `plan-not-ready` (`details.issues`), `invalid-edits`; declared in `units` and, structurally equal, in `requests` | yes |
| `planRevisionInUnit` | new | `(deps: { repos }, unit: UnitsUnit, changeId) => Promise<number \| undefined>` | yes |
| `BASE_RUNS_EFFECT`, `BaseRunReports` | new | `"units.base-runs"`, payload `{ changeId, seq }`, key `units:base-runs:<changeId>:<seq>`; port `{ send(req: { projectId; changeId; key: string; text: string }): Promise<void> }` in `UnitsServiceDeps` as `reports` | yes |
| `UnitRepository` | modified | `+ baseReport(changeId)`, `+ openBaseReports()`, `+ saveBaseReport(changeId, report)`; stores the report of design D7; added during apply, approved by the owner on 2027-01-01 | yes |
| `RequestRepository.byChangeKey` | new | `(changeId: ChangeId, key: string) => Promise<Request \| undefined>`; `iterationStuck` has no project id for `byKey`; added during apply, approved by the owner on 2027-01-01 | yes |
| Supporting exports | new | `units`: `PlanWrite`, `PlanGatePreparation`, `PlanApprovalDeps`, `PlanApprovalQuery`; `requests`: `RaisedStuck`, `IterationStuckState`; `changes`: `LatestStuck`, `RaisedStuck`; types of the contracts above, approved by the owner on 2027-01-01 | yes |
| `UnitRequestOpener` | modified | `raiseStuck` takes `unitVersion: number` and `openAmendment` `unitVersion?: number` in place of `planVersion`, as Task 1 step 3 says; this row was missing and was added in iteration 2 | yes |
| `UnitsService.resumeReports` | new | `() => Promise<void>`, app-start step | yes |
| `livingInUnit`, `previewInUnit` | new | `(unit: DocsUnit, p: ProjectId) => Promise<readonly DocItem[]>`; `(unit, p, c: ChangeId) => …` | yes (`@livespec/durable-docs`) |
| `verifyRunsInUnit` | new | `(unit: UnitOfWork<VerifyDb, DomainEvent>, c: ChangeId) => Promise<readonly VerifyRun[]>` | yes (`@livespec/repo-git`) |
| `withdrawOpenGatesInUnit` | new | `(deps: InUnitDeps, unit: RequestUnit, changeId: ChangeId, reason: string) => Promise<void>` | yes (`@livespec/requests`) |
| `RequestQueries.stuckAnswer` | unchanged | still used by `reviews` | yes |
| `raiseIterationStuckInUnit` (Task 3), `StuckRaiser.raise` (Task 5) | modified | `Promise<{ id: RequestId; was: "stored" \| "first" \| "again" }>` | yes |
| `RequestQueries.iterationStuck` | new | `(changeId: ChangeId, iterations: number) => Promise<{ id: RequestId; answer: StuckAnswer } \| undefined>` | yes |
| `PlanApprovals` | new | `{ prepare(q: { projectId; changeId; phaseId: string; iteration: number; edits: unknown }): Promise<PreparedPlanApproval> }`; `AnswerChecks + plans: PlanApprovals` | yes |
| `AnswerContext` | modified | `+ plan?: { refusal: DomainError<string> } \| { changes: readonly string[] }` | yes |
| `StuckRequests` | modified | `{ latest(req: { changeId: ChangeId; iterations: number }): Promise<{ id: RequestId; answer: "allowing" \| "not-allowing" \| "pending" } \| undefined> }` replaces `answer` | yes (`@livespec/changes`) |
| `ReturnInput` | modified | `{ phaseId; reason; latest?: { id: RequestId; answer }; named?: RequestId; spentEpisodes? }`; `stuck`, `stuckRequestId` and `stuckAlreadyRaised` are gone. `ReturnDecision` `cap-reached` always carries its row; the command stores it when `stuckEpisode().raised` is false or `raise` says `again` | yes |
| `BoundGates` | modified | `{ approved; withdrawOpen(changeId: ChangeId, reason: string): Promise<void> }` | yes |
| `PlanRevisions` | new | `{ current(changeId: ChangeId): Promise<number \| undefined> }`; `ChangesServiceDeps.plans` and `BoundPorts.plans` | yes |
| `ExitFacts` | modified | `+ isPlanRevised: boolean`, set in the transaction of the move by comparing the revision gathered before the checks with `ctx.plans.current`; `exitIssues` then adds `{ source: "units", code: "plan-changed", message }` in a `plan` phase | yes |
| `Effect.effects` | new | `readonly NewEffect[]`, stored by `writeEffect` | no |
| `CHANGE_MESSAGE_EFFECT`, `changeEffectHandlers` | new | `"changes.message"`, payload `{ changeId, cause: { kind: "resumed"; version: number } \| { kind: "unblocked"; merged: ChangeId; phaseId: string; iteration: number } }`; `(deps: ChangesServiceDeps) => Record<…, EffectHandler>` | yes |
| `ToolCallResult` `failed` | modified | `+ details?: Readonly<Record<string, unknown>>` | yes (`@livespec/mcp`) |
| `failureText` | new | `(r: Extract<ToolCallResult, { outcome: "failed" }>) => string` | yes |
| `ChangePlans`, `ChangeMoves` | new | the types of `MainAgentPorts.plans` and `MainAgentPorts.moves`; added during apply under the owner's decision of 2027-01-02 on additive exports used only in this repository | yes (`@livespec/mcp`) |
| `createRunRepository`, `RunRepository` | new | the repository of Verify runs, used by the dev fixture; added during apply under the same decision | yes (`@livespec/repo-git`) |
| `MainAgentPorts` | modified | `+ plans: { write(by: ChangeCaller, units: readonly PlannedUnitArg[]): Async<PlanWritten, string> }`, `+ moves: { next(by): Async<MovedTo, string>; back(by, req: { phase: string; reason: string; stuckRequestId?: string }): Async<MovedTo \| { result: "stuck-raised"; requestId: string }, string> }` | yes |
| `PlannedUnitArg` | new | `{ name; covers: string[]; scenarios: { requirement: string; name: string }[]; files: string[]; depends: string[]; verify: string; difficulty: Difficulty; tags?: CapabilityTag[]; buildMode?: BuildMode }` | yes |
| `PlanWritten` | new | `{ units: { name; tags; buildMode; proposedBy; baseRun: { state; outcome?; reason? } }[]; gaps: { requirement: string; scenario: string }[]; messageFollows: boolean; reference: string }` | yes |
| `MovedTo` | new | `{ result: "moved"; phase: string; kind: PhaseKind; iteration: number }` | yes |
| `ChangeStatusDetail.gate` | modified | `+ reasons?: readonly string[]` | yes |
| `unitPlanReference` | new | `(changeId: ChangeId, revision: number) => Reference`, id `unit-plan:<changeId>`; `DraftSources + plans: { plan; units }` | no |
| `planGateOf`, `defineGateOf` | new / modified | `(r: Resolver) => ChangeRequests["gate"]`; `gateOf(r)` picks by the phase's kind | no |
| `PROMPT_SET_VERSION` | modified | `8` | yes |
| `PlanGateView` | new | `{ requestId; projectId; version: string; contentVersion: string; changedSince: "asked" \| "answered" \| null; closed: boolean; hasDelta: boolean; attention: { text: string; blocks: boolean }[]; units: PlanUnitView[]; coverage: { requirement: string; scenarios: { name: string; units: string[] }[] }[]; gaps: number }` | no |
| `PlanUnitView` | new | `{ id; name; target: string; covers: number; after: string[]; files: string[]; verify: string; covered: { requirement: string; scenarios: string[] }[]; difficulty; tags: CapabilityTag[]; inferred: CapabilityTag[]; buildMode; proposedBy; run: { state: "red" \| "green" \| "cannot-run" \| "running" \| "missing"; reason?: string; output: string } }` | no |
| `requestVersion` | modified | `(r: RequestView, digest, progress?: string) => string`; `RequestProgress = (r: RequestView) => Promise<string>` gives the base run states of an answerable Plan gate, `""` otherwise; taken by `requestDialogView`, `RequestViewsService` and `request-item-source.ts`, each through one port `progressOf`; the Plan gate view builds the same text from the `UnitsView` it shows, with the shared function `runProgress(units)`; `REQUEST_DIALOG_EVENTS + "verify.finished" + "verify.started"`; the last one was added during apply, so that a run that starts again reaches the open dialog | no |
| `getPlanGate` | new | `query(requestIdSchema)`; 404 for an unknown request or another kind | no |
| Fixture `REQUEST_SCENARIOS`, drive steps | modified | `+ "plan-gate-gap" \| "plan-gate-large" \| "plan-gate-limits" \| "ship-gate" \| "question-session"`; `+ { kind: "write-plan"; edit: "gap" \| "remove-unit" \| "amend" \| "markup" }`, `+ { kind: "base-run"; unit: string; state: "running" \| "red" }`; `markup` and `base-run` were added during apply for the technical checks | no |

Comment target of a unit: `unit/<unit id>`, label the unit's name.

Keys: `stuck:<changeId>:<iterations>`, then `…:2`, `…:3`. `change:<id>:resumed:<version>`. `change:<id>:unblocked:<merged id>:<phase id>:<iteration>`.

Message texts:
- Base runs: `The base runs of the plan have ended.` then one line per unit: `- form: red`, `- api: could not run (timeout)`, `- db: green, it already passes on the base`, `- web: not started`.
- Resume: `The change was resumed. Read get_status and continue. If a dependency held next_phase, call it again.`
- Dependency: `The dependency <name> is merged. No dependency blocks this change any more. If next_phase was refused for it, call it again.`

Copy of the view: `The plan changed after the question was asked. You see the newest plan.` · `The plan changed after this answer. You see the newest plan.` · `{n} units exceed the limit of {m}. Approving accepts it.` · `{n} capabilities exceed the limit of {m}. Approving accepts it.` · `{names} changes data. That is why the plan is shown to you.` · `{names} concerns security. That is why the plan is shown to you.` · `The plan cannot be approved as it is. Request changes to have it fixed.` · `The checks on the base are still running. Try again when they have ended.` · `Not covered` · `This change has no spec change to cover.` · `Follows from the files` · `by the agent` · `by the decider` · `by the rules` · `by you`.

---

## Task 1: Versions, edits and reasons — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/units/src/domain/{versions,edits,review}.ts`, `packages/units/src/edits/{index,parse-edits}.ts`, `packages/units/src/server/in-unit.ts`, `packages/units/tests/domain/{versions,edits,review}.test.ts`
- Modify: `packages/units/src/domain/{unit,decision,plan,amend,checks,classification,facts}.ts`, `packages/units/src/server/{run-command,item-source,reads,units-service,ports,write-plan-facts,amendments,with-stuck-request}.ts`, `packages/units/src/store/{migrations,schema,rows,unit-repository}.ts`, `packages/units/src/index.ts`, `packages/units/package.json` (export `./edits`), `packages/units/tests/fakes/{ports,repository}.ts`, `packages/units/tests/testing/{builders,evidence,repository-contract}.ts`
- Modify: `apps/web/src/lib/server/composition/{unit-requests,units-adapters}.ts`, `apps/web/src/lib/features/dev-fixture/server/timeline-seed-steps.ts`
- Test: `packages/units/tests/server/{item-source,plan-commands,reads,amendments,evidence-commands}.test.ts`, `packages/units/tests/store/repositories.test.ts`, `packages/units/tests/{domain/{amend,evidence,plan},server/lifecycle,fakes/ports}.test.ts`, `packages/units/tests/server/test-support.ts`, `tests/repo/units-entries.test.ts`, `tests/web/composition/{units,units-adapters,loop-adapters,reviews,timelines}.test.ts`, `tests/web/support/sessions.ts`, `tests/web/timelines/support.ts` (literals of units, plans and phases)

**Interfaces:**
- Produces: `Unit.version`, `UnitPlan.revision`, `numberChanges`, `planRevisionInUnit`, `/edits`, `PlanReason`, `planReview`, `ChangeInfo.phase.checks`.

- [ ] **Step 1:** `versions.test.ts`: contract, classification or dropped state changed → version + 1; only `position`, `lockedDigest`, `budgetFrom` or `stuckRequestId` changed → same version; a new unit → 1; the revision rises for each of: a raised version, a new unit, another order, another `baseSha`; a lock, a receipt and a pending amendment leave it and `revisedAt`.
- [ ] **Step 2:** `item-source.test.ts`: "Receipt of another unit" and "Only the changed unit gets a new version"; the existing test expects each unit's own version. "Many units, one query" counts queries. `plan-commands.test.ts`: "Same plan written again" on versions and revision, with an advisor that changed its mind; with one more unit the advisor is asked for all. `repositories.test.ts`: "Stored before the versions" opens a database migrated up to `202612270000`, with a plan at version 7.
- [ ] **Step 3:** `units.test.ts`, with the service: "Receipt of another unit" and "Amendment of the cited unit" as answers of a real request. Requests opened by `unit-requests.ts` cite the unit's version: `raiseStuck` gets `unitVersion` in place of `planVersion`, `openAmendment` an optional one, because an `add` has no unit. `planRevisionInUnit` is added in `server/in-unit.ts` with a test in `plan-commands.test.ts`: it sees a write of its own unit.
- [ ] **Step 4:** Run → fail. Implement: `commit` in `run-command.ts` calls `numberChanges` after `withStuckRequest` and before `writeDecision`. `unit_base_report` is created by the same migration and used in Task 4. Run → PASS. Commit `feat(units)!: give every unit a version of its own (#457)`.
- [ ] **Step 5:** `edits.test.ts`: the valibot parser lives in `edits/parse-edits.ts`, because `domain/` imports contracts only. `parseEdits` refuses a duplicate unit, an unknown key and an unknown tag with a path each; `editLines` gives changed fields only, tags in another order are no change. `units-entries.test.ts`: "Entries resolve" with the module graph of `./edits`. Run → fail; implement → PASS.
- [ ] **Step 6:** `review.test.ts`: the four scenarios of "Reasons to ask for the Plan gate"; a phase that does not name `size-limits` gives no size reason. `reads.test.ts`: "Approved plan is not checked again". `planIssues` returns `[]` when `gateApproved`; `planExitIssues` always reads the approval. Run → fail; implement → PASS.
- [ ] **Step 7:** `bun test packages/units tests/web tests/repo && task lint` → PASS. Commit `feat(units): name why a plan needs the user (#457)`.

---

## Task 2: Reads inside a caller's transaction — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/durable-docs/src/services/in-unit.ts`, `packages/durable-docs/src/index.ts`, `packages/repo-git/src/index.ts`
- Create: `packages/repo-git/src/verify/in-unit.ts`
- Test: `packages/durable-docs/tests/services/in-unit.test.ts`, `packages/repo-git/tests/verify/in-unit.test.ts`

- [ ] **Step 1:** Tests "Unit sees its own delta", "Same docs as the service", "Same runs as the runner". Run → fail on missing exports.
- [ ] **Step 2:** Implement with `docsOf(docsTxOf(unit), …)` and `createRunRepository(unit.trx).listByChange`.
- [ ] **Step 3:** `bun test packages/durable-docs packages/repo-git` → PASS. Commit `feat(durable-docs,repo-git): read docs and runs through a caller's transaction (#457)`.

---

## Task 3: Requests: gates and the iterations cap — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/requests/src/domain/answer.ts`, `packages/requests/src/server/{insert,in-unit,queries,requests-service,ports}.ts`, `packages/requests/src/user/{answers,answer-unit}.ts`, `packages/requests/src/index.ts`, `packages/requests/tests/fakes/ports.ts`, `packages/requests/tests/server/test-support.ts`
- Modify: `apps/web/src/lib/server/composition/change-units.ts` (`raiseForChange` answers the `id` only until Task 5), `apps/web/src/lib/server/composition/answer-checks.ts` (binds `plans` to a preparation that accepts a plan without edits until Task 6)
- Test: `packages/requests/tests/server/{commands,in-unit,queries}.test.ts`, `packages/requests/tests/domain/answer.test.ts`, `packages/requests/tests/user/answers.test.ts`, `tests/web/composition/answer-checks.test.ts`

- [ ] **Step 1:** `commands.test.ts`: "Plan gate after its approval"; "Second Ship gate" stays. `in-unit.test.ts`: "Open gate and question", "Rolled back with the caller", and a gate that awaits a revision is withdrawn too.
- [ ] **Step 2:** `queries.test.ts`: `iterationStuck` gives nothing, then `pending`, `allowing`; "Stuck raised again after stop"; "Stuck request of a unit"; the count of another iteration is not reported. `in-unit.test.ts`: two raises while open give one id, the first `was: "first"`, the second `"stored"`, and one after `stop` `"again"`.
- [ ] **Step 3:** Run → fail. Implement: `blockedGate` refuses for `define-gate` and `plan-gate`. `raiseIterationStuckInUnit` walks the keys from the plain one and uses the first that is free, or returns the last request unless it was answered `stop` or withdrawn; `iterationStuck` walks the same keys through one helper. Run → PASS. Commit `feat(requests): withdraw the gates of a change and ask again at the iterations cap (#457)`.
- [ ] **Step 4:** `answer.test.ts`: a Plan gate with edits is accepted and its Input is `Chose: Approve\napi: Difficulty: high\nNotes: Good`; `ctx.plan.refusal` → `gate-conditions-unmet`; edits on a Ship gate → `invalid-answer`. `answers.test.ts` with a recording `FakePlanApprovals`: "Approval with edits", "Plan that cannot be built", "Edits roll back with the answer", "Request changes does not ask", "Checks run in the transaction", "Plan written while an approval is submitted"; "Conditions of other requests" keeps its recording `DefineGateConditions` port.
- [ ] **Step 5:** Run → fail. Implement: `answerContext` calls `checks.plans.prepare` for `plan-gate` only; `inAnswerUnit` runs an optional `after(answer.at)` of the decision before `writeOutcome`. Lines of `changes` come before the notes.
- [ ] **Step 6:** `bun test packages/requests tests/web tests/repo && task lint` → PASS. Commit `feat(requests)!: check and edit a plan with its approval (#457)`.

---

## Task 4: Units: the plan gate and the base runs — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/units/src/domain/{plan-gate,base-report}.ts`, `packages/units/src/server/{plan-gate,plan-approval,base-reports}.ts`, `packages/units/src/store/base-report-repository.ts`, `packages/units/tests/domain/{plan-gate,base-report}.test.ts`, `packages/units/tests/server/{plan-gate,plan-approval,base-reports}.test.ts`
- Modify: `packages/units/src/domain/{plan,unit}.ts`, `packages/units/src/server/{plan-commands,write-plan-facts,base-runs,run-command,ports,deps,lifecycle,resume-answers,units-service}.ts`, `packages/units/src/index.ts`, `packages/units/tests/fakes/ports.ts`, `packages/units/tests/server/test-support.ts`
- Create: `apps/web/src/lib/server/composition/main-agent-messages.ts`
- Modify: `apps/web/src/lib/server/composition/{unit-requests,wire-units}.ts`, `tests/web/composition/support/{units-world,loop-world}.ts` (`formInBuild` without `classify`)
- Test: `packages/units/tests/domain/plan.test.ts`, `packages/units/tests/server/{plan-commands,lifecycle,resume-answers,reads,evidence-commands,run-command}.test.ts` (the last three read `view` of a plan write)

- [ ] **Step 1:** Remove `classify`, `decideClassify` and `checkBase` with their tests. `formInBuild` takes the difficulty, tags and build mode of `form` for its plan write; `support/loop-world.ts` passes the last. `bun test packages/units tests/web` → PASS. Commit `refactor(units)!: drop the unused classification command (#457)`.
- [ ] **Step 2:** `plan-commands.test.ts`: "Plan written after the approval", "Approved during the write" and "Left during the write", where the fake `PlanGuard` changes its answer between the gather step and the transaction; "New iteration".
- [ ] **Step 3:** Also there: the same plan written again after the approval is refused with `gate-approved`, and the advisor is not asked. Run → fail. Implement: `gatherWritePlan` asks `deps.gates.approved` before the advisor; the decide step asks `guard.state`. Order of refusals: the change, `wrong-phase`, `plan-locked`, `gate-approved`, `invalid-plan`. The app's guard reads the change with `changeIn(uow, …)` and the approval with `gateApprovedInUnit`. Run → PASS. Commit `feat(units)!: close an approved plan (#457)`.
- [ ] **Step 4:** `plan-gate.test.ts` (domain): issues split into failing and waivable, `no-plan`. Server: "Failing and waivable issues", "Runs are started again", "Check the phase does not name".
- [ ] **Step 5:** `plan-approval.test.ts` in a real transaction: the five scenarios of "Approval of a plan" and "User edits the build mode"; a paused change is accepted; an edit equal to the stored values writes nothing and gives no line; any missing inferred tag is refused. The form adds the inferred tags before it sends (Task 9, step 3), so a draft older than a plan write is not refused for them.
- [ ] **Step 6:** Run → fail; implement. `apply(at)` uses `numberChanges` with `at`, saves with `savePlan` and records `units.changed` on the unit. Run → PASS. Commit `feat(units): prepare the approval of a plan (#457)`.
- [ ] **Step 7:** `base-report.test.ts`: the state machine of design D7. `base-reports.test.ts`: the seven scenarios of "Message after the base runs" and both of "Base runs cut by a stop", over `FakeVerifyRuns` with runs that the test ends; two `verify.finished` events handled at once give one effect; `seq` moved on, a closed change and a change outside `plan` send nothing; a failed check is left to `units.resume`, also when the command itself cannot list the runs; a run of an older plan that is still going does not hold the message.
- [ ] **Step 8:** Run → fail. Implement: the plan write moves the report to `starting` in its own transaction; `startBaseRuns` returns what could not start; then `starting` → `waiting`, a check through `verify.list`, and either `done` by the command or `reportFollows: true`. `attachUnitsLifecycle` subscribes `verify.finished`; a failed check stores `units.resume`, whose handler checks every `waiting` report first, never one in `starting`. In the app, `units.base-runs` gets its handler here, with `reports` bound to `SessionPool.enqueue` as a `signal`. `resumeReports` ends every open report without a running run. The handler builds the text from `verify.list` and the plan when it runs.
- [ ] **Step 9:** `bun test packages/units tests/web tests/repo && task lint` → PASS. Commit `feat(units): tell the agent when the base runs have ended (#457)`.

---

## Task 5: Changes: moves, cap and messages — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Create: `packages/changes/src/server/{messages,dependents}.ts`, `packages/changes/src/domain/messages.ts`, `packages/changes/tests/server/messages.test.ts`
- Modify: `packages/changes/src/domain/{exit-issues,return,lifecycle}.ts`, `packages/changes/src/server/{phases,gather-exit-facts,run-command,commands,ports,deps}.ts`, `packages/changes/src/index.ts`, `packages/changes/tests/fakes/ports.ts`, `packages/changes/tests/server/test-support.ts`
- Create: `apps/web/src/lib/server/composition/wire-changes-effects.ts`
- Modify: `apps/web/src/lib/server/composition/{change-units,requests-adapters,wire,wire-effects}.ts`, `tests/web/dev-fixture/board-seed.test.ts`
- Test: `packages/changes/tests/domain/{return,phase-moves}.test.ts`, `packages/changes/tests/domain/scope.test.ts`, `packages/changes/tests/fakes/ports.test.ts`, `packages/changes/tests/server/{phases,in-unit}.test.ts`, `tests/web/composition/{stuck-requests-adapter,change-units}.test.ts`

- [ ] **Step 1:** `phases.test.ts`: "Plan written during the move", "Gate not needed any more", "Open gate of the phase that is left", "Return that does not move", with a fake `withdrawOpen` that rolls back with the unit; "Merged while the move is refused" with a hook between the read and the unit.
- [ ] **Step 2:** Run → fail. Implement: `nextPhase` reads `deltas.has`, the unmerged dependencies through `ctx.repo` and `ctx.plans.current` in its unit. `unmergedDependencies` takes a repository. Run → PASS. Commit `feat(changes)!: withdraw the open gates of a phase that is left (#457)`.
- [ ] **Step 3:** `return.test.ts`: every cell of the table in design D10. `phases.test.ts`: the five new scenarios of "Change iterations cap"; the existing ones with the id stay. The `phase-returned` row names the used request in both ways of calling.
- [ ] **Step 4:** Run → fail. Implement: the iteration count of `capReached` is computed before the facts are read, so that `latest` can be asked; `stuckEpisode` keeps counting spent requests. The row is stored as the contract says; "Row without a request gets its request" stays green. Also test a `stop` stored between the read and the transaction: a new request with its row. Run → PASS. Commit `feat(changes)!: let the newest answer at the iterations cap decide (#457)`.
- [ ] **Step 5:** `messages.test.ts`: "Resume wakes the main agent", "Paused again before the message", "Resuming a running change", "Message survives a stop", "Session replaced meanwhile"; no main session ends the effect with a warning; an enqueue failure is retried and its stored error holds a code only.
- [ ] **Step 6:** Also there: "Last dependency is merged", "Change that did not try to move", a paused dependent gets nothing from the merge, "Interrupted agent is not woken by a merge" (the message is a `signal`), a dependent in `define` with `dependencyBlock` `start` is woken, and a dependent that left the phase before the effect ran gets nothing.
- [ ] **Step 7:** Run → fail. Implement: `writeEffect` stores `effect.effects` with `uow.enqueueEffect`. Dependents are read inside the merge's unit with `repo.byProject` and `repo.stepsOfKind(projectId, "dependency-wait", { openOnly: true })`. The handler enqueues through `deps.inputs` without a trigger; `input.queued` schedules the delivery. Its contribution to the dispatcher is wired in this task, so no stored effect lacks a handler.
- [ ] **Step 8:** `bun test packages/changes tests/web tests/repo && task lint` → PASS. Commit `feat(changes): wake the main agent after Resume and a merged dependency (#457)`.

---

## Task 6: Wiring in the app — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Hard
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/plan-approvals.ts`, `tests/web/composition/{plan-gate,main-agent-messages}.test.ts`
- Modify: `apps/web/src/lib/server/composition/{answer-checks,requests-adapters,changes-adapters,unit-verify-runs,units-adapters,wire-units,wire-requests,wire,compose,tokens}.ts`, `apps/web/src/lib/features/dev-fixture/server/{fixture-gates,handles}.ts`, `tests/web/composition/support/units-world.ts`
- Test: `tests/web/composition/{answer-checks,compose,units-adapters}.test.ts`, `tests/web/dev-fixture/{dev-adapters,fixture-modes}.test.ts`

- [ ] **Step 1:** `plan-gate.test.ts` on the wired app of `units-world.ts`, whose pack gets `human` and `escalating` gates as an option: the four scenarios of "Plan gate wiring"; the edit orders use `beforeNextTransaction`.
- [ ] **Step 2:** `main-agent-messages.test.ts`: "Idle agent is woken" on the app of `restartHarness()`; "Stop during a base run" with `composeApp`.
- [ ] **Step 3:** Run → fail. Implement. `plan-approvals.ts` builds `PlanApprovalReads` over `unit.trx`: `changeFactsOf` and `planLimitsOf` with repositories on the transaction, `changeSpecOf` with `hasDelta`, `livingInUnit` and `previewInUnit`, and the run listing shared with `unit-verify-runs.ts`. `packFlowsOf` needs a service for `pin`; split its `flow` into `packFlowReadsOf(repo)`. `GateStatus.escalated` resolves the units service at the call, as `unitsExitCheck` does, because `units` depends on `requests`.
- [ ] **Step 4:** `startUnits` keeps its place; `resumeReports` runs after `VerifyRunnerToken.recover()` in `composeApp`. It also ends a report left in `starting`.
- [ ] **Step 5:** `AppAdapters` gains `decoratePlanApprovals?: (real: PlanApprovals) => PlanApprovals`, applied inside `checksIn`, so the real one stays bound to the transaction. The fixture's decorator accepts any plan, except for the changes in `handles.plans: Set<ChangeId>`, which the plan seeds of Task 10 fill and a reset clears.
- [ ] **Step 6:** `bun test tests/web tests/repo && task lint` → PASS. Commit `feat(web): check, guard and announce plans in the app (#457)`.

---

## Task 7: Tools of the main agent — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Create: `packages/mcp/src/tools/{change-plan,change-moves}.ts`, `packages/mcp/src/services/failure-text.ts`, `packages/mcp/tests/tools/{change-plan,change-moves}.test.ts`, `apps/web/src/lib/server/composition/change-agent/{plan,plan-gate,define-gate,gate-evidence,moves}.ts`, `tests/web/composition/change-agent/{plan,plan-gate,moves,plan-acceptance}.test.ts`
- Modify: `packages/mcp/src/domain/change-tools.ts`, `packages/mcp/src/{change-ports,ports,index}.ts`, `packages/mcp/src/services/execute.ts`, `packages/mcp/src/server/call-result.ts`, `packages/mcp/src/tools/{main-agent,change-requests,port-errors}.ts`, `packages/mcp/tests/testing/change-ports.ts`, `packages/orchestrator/src/runtime/tool-bridge.ts`
- Modify: `apps/web/src/lib/server/composition/change-agent/{gate,index,change-status,draft-references}.ts`, `apps/web/src/lib/server/composition/{answer-checks,wire}.ts`
- Test: `packages/mcp/tests/domain/change-tools.test.ts`, `packages/mcp/tests/server/mcp-handler.test.ts`, `packages/mcp/tests/services/tool-calls.test.ts`, `packages/mcp/tests/tools/{main-agent,change-state,change-requests}.test.ts`, `packages/orchestrator/tests/runtime/tool-bridge.test.ts`, `tests/web/composition/change-agent/{gate,status,acceptance,tools,draft-references}.test.ts`, `tests/web/mcp-route.test.ts`, `packages/mcp/tests/tools/main-agent-setup.ts`, `tests/repo/change-authoring-parity.test.ts`

- [ ] **Step 1:** "Details of a failure", "Failed call with details over MCP", "Failed call without details", and the same text in the orchestrator bridge. Run → fail; implement `failureText` → PASS. Commit `feat(mcp): return the details of a failed call (#457)`.
- [ ] **Step 2:** `change-tools.test.ts`: the whole table of "States that allow a main agent tool" for eleven tools, "Approved Plan gate closes the plan", "Paused change". `main-agent.test.ts` and `change-state.test.ts` with eleven tools. A rule holds `phaseKinds`, `whilePaused`, `needsGate` and `needsUnapprovedGate`; the parity test keeps comparing the two document tools with `decideAuthoring`.
- [ ] **Step 3:** `change-plan.test.ts`: argument shapes (31 units → `invalid`), the three scenarios of "Plan tool" over the fake. `change-moves.test.ts`: the four of "Phase move tools"; no parameter is refused by the registry rules.
- [ ] **Step 4:** Run → fail; implement the tools → PASS. Commit `feat(mcp): tools to write the plan and move between phases (#457)`.
- [ ] **Step 5:** `plan.test.ts`: ids as `search_project` gives them, gaps by name, the reference. `plan-gate.test.ts`: the six scenarios of "Plan gate request". `gate.test.ts` passes against `define-gate.ts` and gains "Phase left during the request" for the Define gate. `status.test.ts`: "Plan that needs the user", "Status at the start of define". Draft references: "Reading the plan", and a plan of another project is `missing`.
- [ ] **Step 6:** Run → fail; implement → PASS. Commit `feat(web): request the Plan gate for the plan as it is stored (#457)`.
- [ ] **Step 7:** `plan-acceptance.test.ts` with MCP clients: the three scenarios of "From an approved spec to build in the app", built on the helpers of `acceptance.test.ts`, which move to `support.ts`. In "From define to build" the test ends the base runs of `SwitchableVerify` one by one and the session reads the message before it asks.
- [ ] **Step 8:** `bun test packages/mcp packages/orchestrator tests/web tests/repo && task lint` → PASS. Commit `test(web): a main agent takes an approved spec to build (#457)`.

---

## Task 8: Working skill — implements 8

**Covers:** 8.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/core-skills/working.ts`, `packages/prompts/src/version.ts`
- Test: `packages/prompts/tests/fingerprint.test.ts`, `packages/prompts/tests/core-skills/core-skills.test.ts`, `packages/prompts/tests/{task,role,phase}/render-*.test.ts` (version 8)

- [ ] **Step 1:** "Working skill covers the plan": the text holds `write_plan`, `plan-not-ready`, `base runs`, `closes the plan`, `resumed` and `stop`. Run → fail.
- [ ] **Step 2:** Add a section `## Plan`: "`write_plan` writes the whole plan; units you leave out are dropped. The application runs each `Verify` on the base, where it must fail. When the answer says that a message follows, end the turn: one message names the result of every unit. Otherwise act on the results in the answer." and "`plan-not-ready` lists what keeps the plan from the user. Correct it and request the gate again. When you cannot, ask with `ask_question`." and "An approved Plan gate closes the plan. The answer names what the user edited." In `## Moving between phases`: "After `continue`, call `return_to_phase` again; `stuckRequestId` is optional. After `stop`, go on in the current phase, or call it without the id and with a new reason to ask again." and "On an unmerged dependency or a pause, end the turn: the application sends a message when the last dependency is merged and when the change is resumed." Replace the two older sentences about `stuckRequestId` and name the plan's reference next to the spec delta's.
- [ ] **Step 3:** Version 8 with its fingerprint. `bun test packages/prompts tests/repo` → PASS. Commit `feat(prompts): tell the main agent how a plan reaches build (#457)`.

---

## Task 9: Plan gate view — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Hard
**Blocked by:** Task 7

**Files:**
- Create under `apps/web/src/lib/features/plan-gate/`: `domain.ts`, `index.ts`, `kinds.ts`, `domain/{types,gate-view,unit-views,coverage-view,attention,unit-order,classification-edits}.ts`, `server/plan-gate.service.ts`, `remote/plan-gate.remote.ts`, `hooks/{use-plan-gate,use-classification-edits}.svelte.ts`, `components/{PlanGateMain,PlanUnitCard,ClassificationEditor,UnitOrder,Coverage,Attention}.svelte`
- Create: `tests/web/plan-gate/{gate-view,unit-views,coverage-view,attention,unit-order,classification-edits,plan-gate.service,plan-gate-remote,client-imports}.test.ts`, `tests/web/plan-gate/plans.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire-review-views}.ts`, `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/lib/features/requests/domain/{refusal,request-version,view}.ts`, `apps/web/src/lib/features/requests/server/request-item-source.ts`, `apps/web/src/lib/server/composition/wire-request-dialog.ts`, `apps/web/src/lib/features/requests/remote/requests.remote.ts`, `apps/web/src/lib/features/requests/server/request-views.service.ts`, `apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/request-seed.ts`, `tests/web/support/client-imports.ts` (allows `@livespec/units/edits`), `tests/journeys/request-answer.journey.ts`, `.e2e/cache/**`
- Test: `tests/web/requests/{refusal,request-version,request-item-source,view,request-views,request-views.service}.test.ts`, `tests/web/composition/review-views.test.ts`

- [ ] **Step 1:** `unit-views.test.ts`: "Run that did not end red" and names of requirements and scenarios. `coverage-view.test.ts`: "Coverage gap is marked" (data), "Change without a delta". `unit-order.test.ts`: levels by longest path, "Independent units". `attention.test.ts`: the three scenarios of "What needs attention on a plan".
- [ ] **Step 2:** `gate-view.test.ts`: the three scenarios of "Plan gate that moved on"; `asked` when the evidence of the plan resolves `changed`, `answered` when `revisedAt` is later than the answer. `plan-gate.service.test.ts`: "Plan written during the read"; one `listUnits` per try. `request-version.test.ts`: another `progress` gives another version, a closed gate has none. The dialog's view and its item give the same version for an answerable Plan gate. A run that ends after `listUnits` was read gives the view an older version than the item.
- [ ] **Step 3:** `classification-edits.test.ts`: stored edits of a missing unit or of an unknown shape are dropped; inferred tags are always in an edit; `reportOf` gives the proposal text with changed units only, `""` when nothing changed, comments for Request changes on `unit/<id>`, and `blocked` while an issue blocks.
- [ ] **Step 4:** `review-views.test.ts` on the wired app: the view of a requested Plan gate; approving with its content version and an edit succeeds, and the view read afterwards shows it without `changedSince`. "Request of another kind". Run all → fail; implement domain, service, remote and wiring → PASS. Commit `feat(web-ui): read the plan a Plan gate asks about (#457)`.
- [ ] **Step 5:** Components. Difficulty and build mode are native `<select>`s and tags a group of checkboxes, labelled with the unit's name, in a `<form>` of their own whose submit does nothing. Details are a `<details>` per unit. Run output is a `<pre>` with text only. A gap has the words `Not covered` and an icon. Everything is locked while `sending`.
- [ ] **Step 6:** `refusal.test.ts`: "Approval of a plan with a gap" and "Approval while a run is going". `submittedAnswerRefusal` gets the request's kind from the refusal's details, which `request-views.service.ts` adds. Seed `ship-gate` (change in `ship`, evidence the cited requirement) and let the journey "Kind without a view" and the registration test use it; record that journey.
- [ ] **Step 7:** `plan-gate-remote.test.ts` on the built binary: an unknown id gives 404, a malformed one 400. `bunx @sveltejs/mcp svelte-autofixer <file> --async` on each `.svelte` and `.svelte.ts`. `task build:web && bun test tests/web tests/repo && task lint` → PASS. Commit `feat(web-ui): review and edit a plan before approving it (#457)`.

---

## Task 10: Dev fixture and technical checks — implements 10

**Covers:** 10.1, 10.2
**Difficulty:** Normal
**Blocked by:** Task 8, Task 9

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/plan-seed.ts`, `tests/e2e/review-plan-gate.check.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/{request-seed,request-drive,request-seed-ports,timeline-seed-steps,handles,fixture-reset}.ts`, `tests/e2e/{requests-request-count,requests-render}.check.ts`, `tests/e2e/support/review-dialog.ts`, `.e2e/cache/**`
- Test: `tests/web/dev-fixture/request-seed.test.ts`

- [ ] **Step 1:** `request-seed.test.ts`: `plan-gate` has the units `api` (data, a migration file) and `form` after `api`, runs that ended red with output, and a delta whose scenarios are covered; `plan-gate-gap` leaves `Header missing` uncovered; `plan-gate-limits` has nine units; `plan-gate-large` 20 units and 60 scenarios; `question-session` cites a stored session; each drive step applies. Base runs are stored through the run repository.
- [ ] **Step 2:** Run → fail; implement → PASS.
- [ ] **Step 3:** `review-plan-gate.check.ts`: "Plan changed for the worse", "Plan written after the question", "Edited unit is gone", "Approved with edits", "Base run ends while the gate is open", edits locked while sending. `requests-request-count.check.ts`: "Small and large plan". `requests-render.check.ts`: "Cited session opens its dialog".
- [ ] **Step 4:** `task e2e:technical:record -- <file>` for the three files, `bun fmt --no-script .e2e/cache`, `task e2e:technical:replay`. Recordings that hold the prompt set version (timelines) are recorded again. Commit `test(web): technical checks of the Plan gate (#457)` with the cache.

---

## Task 11: Journeys, documents and the full gate — implements 11

**Covers:** 11.1, 11.2, 11.3, 11.4
**Difficulty:** Normal
**Blocked by:** Task 10

**Files:**
- Create: `tests/journeys/review-plan-gate.journey.ts`
- Modify: `.e2e/cache/**`, `docs/design/workbench/{01-workflow,10-user-and-web-ui,30-platform}.md`

- [ ] **Step 1:** The journeys marked J below, each an `agent.act` per user action followed by an `expect`. `task e2e:journeys:record -- --workers 1`, `bun fmt --no-script .e2e/cache`, `task e2e:journeys:replay` → PASS. No native action is added without a recorded attempt that fails.
- [ ] **Step 2:** `01-workflow.md`: `write_plan` in place of `plan_units`, the closed plan, the messages. `10-user-and-web-ui.md`: when the Plan gate is asked with the tags used, what can be edited, what blocks. `30-platform.md`: the tools `write_plan`, `next_phase`, `return_to_phase`; section 7 gets the plan guard, the approval of a plan and the messages.
- [ ] **Step 3:** Run once with a real agent, before the final review: an approved spec with two units → plan → one Request changes → approved with an edit → `build`. Pause and resume once on the way. Note in `apply.md` what the agent received and where it stopped.
- [ ] **Step 4:** `task check && task test:os && task e2e`. Write the scenario and journey matrix, one line per case of #457 and one per row of "Who acts next" into `apply.md`. Commit `test(web): user journeys of the Plan gate (#457)`.

---

## Scenario → test

Files: UP `packages/units/tests/server/plan-commands.test.ts` · UG `packages/units/tests/server/plan-gate.test.ts` · UA `packages/units/tests/server/plan-approval.test.ts` · UB `packages/units/tests/server/base-reports.test.ts` · UR `packages/units/tests/domain/review.test.ts` · QA `packages/requests/tests/user/answers.test.ts` · QU `packages/requests/tests/server/in-unit.test.ts` · QQ `packages/requests/tests/server/queries.test.ts` · CP `packages/changes/tests/server/phases.test.ts` · CM `packages/changes/tests/server/messages.test.ts` · WP `tests/web/composition/plan-gate.test.ts` · WM `tests/web/composition/main-agent-messages.test.ts` · MP `packages/mcp/tests/tools/change-plan.test.ts` · MM `packages/mcp/tests/tools/change-moves.test.ts` · AG `tests/web/composition/change-agent/plan-gate.test.ts` · AA `tests/web/composition/change-agent/plan-acceptance.test.ts` · J `tests/journeys/review-plan-gate.journey.ts` · PC `tests/e2e/review-plan-gate.check.ts`.

**units-and-evidence**
- Receipt of another unit · Amendment of the cited unit → `packages/units/tests/server/item-source.test.ts`, `tests/web/composition/units.test.ts`
- Same plan written again → UP · Stored before the versions → `packages/units/tests/store/repositories.test.ts` · Only the changed unit gets a new version → `packages/units/tests/server/item-source.test.ts`
- Failing and waivable issues · Runs are started again · Check the phase does not name → UG
- Edits are stored with the approval · Gap that came later · Inferred tag left out · Change left the phase · Size limit is waived → UA
- Plan written after the approval · Approved during the write · Left during the write · New iteration → UP
- Security and migration units · Plain plan · Dropped unit · Nine units without a delta → UR · Many units, one query → `packages/units/tests/server/item-source.test.ts`
- One message for all units · Known results send no message · Run that cannot start · Runs end before the answer · Plan replaced while it runs · Check fails once · Send fails once · Stop while a run is going · Stop before the runs started → UB
- Entries resolve → `tests/repo/units-entries.test.ts` · Approved plan is not checked again → `packages/units/tests/server/reads.test.ts` · User edits the build mode → UA

**requests**
- Open gate and question · Rolled back with the caller → QU
- Approval with edits · Plan that cannot be built · Edits roll back with the answer · Request changes does not ask · Checks run in the transaction · Conditions of other requests → QA
- Plan gate after its approval → `packages/requests/tests/server/commands.test.ts`
- Plan written while an approval is submitted → QA, WP
- Stuck raised again after stop · Stuck request of a unit → QQ
- Proposal on another kind → `packages/requests/tests/domain/answer.test.ts`

**change-lifecycle**
- Plan written during the move · Gate not needed any more · Open gate of the phase that is left · Return that does not move · Allowed return without the id · Used answer allows one return · Return after stop with the id · Return after stop with a new reason · Stuck request of another cause · Merged while the move is refused → CP
- Message survives a stop · Interrupted agent is not woken by a merge · Session replaced meanwhile · Last dependency is merged · Change that did not try to move · Resume wakes the main agent · Paused again before the message · Resuming a running change → CM

**mcp-server, mcp-tools-change**
- Details of a failure → `packages/mcp/tests/services/tool-calls.test.ts` · Failed call with details over MCP · Failed call without details → `packages/mcp/tests/server/mcp-handler.test.ts`
- Plan written · Invalid plan names every issue → MP · Requirement found by search → `tests/web/composition/change-agent/plan.test.ts`
- Plan gate cites the plan · Unit added after the request · Plan is not ready · Phase left during the request · Too many units · Next round of the Plan gate → AG
- Move forward · Every failing condition is returned · Return with a reason · Return held by the cap → MM, `tests/web/composition/change-agent/moves.test.ts`
- From define to build · Restart while the runs are going · Plan written after the approval → AA
- Main sessions list their tools · Every main agent tool refused on a closed change → `packages/mcp/tests/tools/{main-agent,change-state}.test.ts`
- Every phase kind · Paused change · Approved Plan gate closes the plan → `packages/mcp/tests/domain/change-tools.test.ts`
- Reading the plan → `tests/web/composition/change-agent/plan.test.ts` · Status at the start of define · Plan that needs the user → `tests/web/composition/change-agent/status.test.ts`

**composition-root, durable-docs, verify-runner, role-prompts**
- Plan written during an approval in the app · Approval during a plan write in the app · Escalated by a unit · Not escalated → WP
- Idle agent is woken · Stop during a base run → WM
- Unit sees its own delta · Same docs as the service → `packages/durable-docs/tests/services/in-unit.test.ts` · Same runs as the runner → `packages/repo-git/tests/verify/in-unit.test.ts`
- Working skill covers the plan → `packages/prompts/tests/core-skills/core-skills.test.ts` · Rendered texts carry the version → `packages/prompts/tests/{task,role,phase}/`

**ui-request-frame, ui-review-plan**
- Journeys J: Plan is read in the gate · Order follows the dependencies · Coverage gap is marked · Size limit can be accepted · Edit and approve · Edits survive closing · Edits with Request changes
- Kind without a view → journey in `tests/journeys/request-answer.journey.ts` · Registering a view → `tests/web/requests/request-views.test.ts`
- Approval of a plan with a gap · Approval while a run is going → `tests/web/requests/refusal.test.ts` · Cited session opens its dialog → `tests/e2e/requests-render.check.ts`
- Run that did not end red → `tests/web/plan-gate/unit-views.test.ts` · Independent units → `unit-order.test.ts` · Change without a delta → `coverage-view.test.ts` · Reasons of an escalation → `attention.test.ts` · Inferred tag stays → `classification-edits.test.ts` and J "Plan is read in the gate"
- Plan changed for the worse · Edited unit is gone · Plan written after the question · Approved with edits · Base run ends while the gate is open → PC
- Amended after the approval → `gate-view.test.ts` · Plan written during the read → `plan-gate.service.test.ts` · Request of another kind → `tests/web/composition/review-views.test.ts`, `plan-gate-remote.test.ts` · Small and large plan → `tests/e2e/requests-request-count.check.ts`

**Unchanged scenarios in modified requirements** keep their tests in `packages/{units,requests,changes,mcp,prompts}/tests/`, `tests/web/`, `tests/e2e/requests-*.check.ts` and `tests/journeys/`.
