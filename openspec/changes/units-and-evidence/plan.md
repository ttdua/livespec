# Units and Evidence Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`units-and-evidence`, `domain-contracts`, `composition-root`) and `design.md`.

**Goal:** Add `@livespec/units`: the unit plan of a change, the plan checks and lock, amendments, red/green receipts at commits with the clean-worktree and trailer rules, the unit merge, derived status with the 5-round budget, `listUnits`, the `units.changed` event, and its composition as a `PhaseExitCheck` of `nextPhase`.

**Architecture:** Same shape as `packages/changes` and `packages/requests`: pure `domain/` (types, validation checks, decide functions, status, checks), `validate/` (valibot parsing), `store/` (Kysely repository + `units` migrations), `server/` service that gathers port facts outside the unit of work, decides and saves inside one `transact` unit with an optimistic plan version, and publishes after commit; `fakes/` and `testing/`. Every foreign fact is a port in `server/ports.ts`; the web composition root adapts changes, packs, durable docs, repo workspace, Verify runner, decider list and requests in `units-adapters.ts`.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite` via `@livespec/store`, valibot `1.6.0`, `node:crypto` (SHA-256, server only), `bun test`.

## Global Constraints

- Bun only; exact versions; English code/docs/commits; TDD (failing test first); follow `coding-standards` and `ddd-standards`.
- `domain/` is pure: imports only `@livespec/contracts` and relative paths; no `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.`, `process.`.
- Runtime dependencies: exactly `@livespec/contracts`, `@livespec/references`, `@livespec/store` (`workspace:*`), `kysely` `0.29.9`, `valibot` `1.6.0`; never `@livespec/changes`, `@livespec/requests`, `@livespec/repo-git`, `@livespec/decider`, `@livespec/di`.
- Migration `202612270000_units_create_tables`, module `units` (later than `202612240000_*`).
- Defaults: `loops.fix_rounds` 5, `limits.max_units` 8, `limits.max_capabilities` 3; Verify timeout 600 000 ms (composition).
- Trailer key `Livespec-Unit`, value `<change name>/<unit name>`.
- Logs carry ids and codes only; never a `Verify` command or output.
- Gate per task: `bun run typecheck && bun run lint && bun test <paths of the task>`; final: `bun run check`.

## Review Focus

- A refused `finish` (dirty, no commits, trailer) never runs Verify and never counts a round → Task 6 asserts the Verify fake has no call and the round of the next receipt is unchanged.
- `cannot-run` is never red: not at start, finish or on base → Task 3 table tests; Task 6 service test with a `not-found` Verify result.
- Receipts for an earlier digest never make a unit done after a return to plan rewrote it → Task 3 status test.
- A crash between the merge and the receipt does not merge twice: the next green finish skips the merge, records the unit head, and the unit can be done → Task 6 test with the workspace fake reporting the unit head as ancestor.
- Effects never run twice: a lost version after Verify re-decides without re-running Verify, and concurrent starts of one unit run Verify once → Tasks 5 and 6 tests.
- Ports are called outside the unit of work (single store connection) → Task 5 test with an SQLite store and a `ChangeFacts` adapter that queries the same store.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads` (contracts) | modified | adds `"units.changed": { changeId: ChangeId; version: number }`; appended last to the type list and `EVENT_TYPE_KEYS` (after `session.activity`, the current last entry), so the ordered catalog test expects it at the end | yes |
| `UnitContract` | new | `{ covers: readonly DocId[]; scenarios: readonly { requirementId: DocId; name: string }[]; files: readonly string[]; depends: readonly string[]; verify: string }` | yes |
| `UnitClassification` | new | `{ difficulty: Difficulty; tags: readonly CapabilityTag[]; buildMode: BuildMode; buildModeBy: "main-agent" \| "decider" \| "rules" \| "user" }` | yes |
| `PlannedUnit` | new | input item of `writePlan` (validated from `unknown`): `UnitContract & { name: string; difficulty: Difficulty; tags?: readonly CapabilityTag[]; buildMode?: BuildMode }` | yes |
| `Unit` | new | `{ id: UnitId; changeId: ChangeId; name: string; position: number; contract: UnitContract; classification: UnitClassification; digest: string; lockedDigest?: string; dropped: boolean; budgetFrom: number; stuckRequestId?: RequestId }` | yes |
| `UnitPlan` | new | `{ changeId: ChangeId; projectId: ProjectId; changeName: string; version: number; baseSha?: string; lock?: { at: Date; phaseId: string; iteration: number } }` | yes |
| `VerifyResult` | new | `{ runId: VerifyRunId; outcome: "green" \| "red" \| "cannot-run"; exitCode?: number \| null; reason?: string; outputTail: string }` | yes |
| `Receipt` | new | `{ unitId: UnitId; seq: number; kind: "start" \| "finish"; digest: string; sha: string; run: VerifyResult; round?: number; outcome: "green" \| "red"; commits?: readonly string[]; merge?: { sha: string; skipped?: true } \| { conflict: readonly string[] }; changeRun?: VerifyResult; sessionId?: SessionId; actor: "agent" \| "application"; at: Date }` | yes |
| `Amendment` | new | `{ id: string; changeId: ChangeId; unitName: string; op: "edit" \| "add" \| "drop"; contract?: UnitContract; difficulty?: Difficulty; reason: string; requestId: RequestId; state: "pending" \| "applied" \| "rejected" }` | yes |
| `UnitStatusView` | new | `{ status: UnitStatus; reasons: readonly ("plan-not-locked" \| "dependency-not-done" \| "open-findings" \| "review-not-clean" \| "budget-used")[]; round: number; budget: number }` | yes |
| `UnitsErrorCode` | new | `"change-not-found" \| "not-started" \| "change-closed" \| "change-paused" \| "wrong-phase" \| "plan-locked" \| "plan-not-locked" \| "invalid-plan" \| "invalid-amendment" \| "unit-not-found" \| "unit-dropped" \| "unit-done" \| "unit-running" \| "unit-not-running" \| "unit-stuck" \| "unit-blocked" \| "dirty-worktree" \| "no-commits" \| "missing-trailer" \| "green-at-start" \| "verify-cannot-run" \| "workspace-failed"`; `invalid-plan`/`invalid-amendment` → `details.issues: { path: string; message: string }[]`; `missing-trailer` → `details.commits: { sha: string; found?: string }[]`, `details.expected: string` | yes |
| `PlanIssue` | new | `{ source: "units"; code: "no-units" \| "invalid-unit" \| "coverage-gap" \| "unclassified" \| "green-on-base" \| "base-run-cannot-run" \| "base-run-pending" \| "base-run-missing" \| "too-many-units" \| "too-many-capabilities" \| "unit-not-done" \| "unit-not-merged"; message: string; subject?: string }` (structurally an `ExitIssue`) | yes |
| `CoverageRow` | new | `{ requirementId: DocId; requirement: string; scenario: string; unitIds: readonly UnitId[] }` | yes |
| `BaseRunView` | new | `{ state: "missing" } \| { state: "running"; runId: VerifyRunId } \| { state: "finished"; result: VerifyResult }` — the latest base run for the plan's base sha and the unit's current command (apply deviation: was `VerifyResult & { state }`, which forced an `outcome` on a running run; changed by user decision to a lifecycle union) | yes |
| `UnitsView` | new | `{ plan: UnitPlan \| undefined; budget: number; units: readonly (Unit & UnitStatusView & { receipts: readonly Receipt[]; baseRun: BaseRunView; amendment?: Amendment })[]; coverage: readonly CoverageRow[]; gaps: readonly CoverageRow[] }` | yes |
| `ChangeFacts` (port) | new | `{ get(changeId): Promise<{ projectId: ProjectId; name: string; stage: "not-started" \| "started" \| "closed"; paused: boolean; phase?: { id: string; kind: PhaseKind; iteration: number }; pastPlan: boolean; pinVersionId?: string } \| undefined> }` (`pastPlan`: the current phase is after the flow's first `plan` phase) | yes |
| `ChangeSpec` (port) | new | `{ of(changeId): Promise<{ hasDelta: boolean; known: ReadonlyMap<DocId, readonly string[]>; delta: readonly { requirementId: DocId; name: string; capabilityId: DocId; scenarios: readonly string[] }[]; capabilities: number }> }` (`known`: requirement id → scenario names, living plus delta) | yes |
| `PlanLimits` (port) | new | `{ of(changeId): Promise<{ fixRounds: number; maxUnits: number; maxCapabilities: number }> }` | yes |
| `PlanGates` (port) | new | `{ approved(changeId, phaseId: string, iteration: number): Promise<boolean> }` | yes |
| `UnitWorkspace` (port) | new | `{ open(changeId, unitName): Async<{ head: string }, "workspace-failed">; status(changeId, unitName?): Async<{ clean: boolean; head: string }, "workspace-failed">; commits(changeId, unitName, fromSha: string): Async<readonly CommitInfo[], "workspace-failed">` (non-merge first-parent commits, oldest first, with trailers)`; merge(changeId, unitName): Async<{ sha: string } \| { conflict: readonly string[] }, "workspace-failed">; isAncestor(changeId, sha: string): Async<boolean, "workspace-failed">` (on the change branch head)`; remove(changeId, unitName): Promise<void>; changeHead(changeId): Async<string, "workspace-failed"> }` | yes |
| `VerifyRuns` (port) | new | `{ run(req: { projectId; changeId; target: { kind: "unit"; unit: string } \| { kind: "change" }; command: string; signal?: AbortSignal }): Promise<VerifyResult>; startBase(req: { projectId; changeId; unit: string; base: string; command: string }): Promise<void>; list(changeId): Promise<readonly { runId; unit?: string; kind: "unit" \| "change" \| "base"; baseSha?: string; command: string; state: "running" \| "finished"; result?: VerifyResult }[]> }` | yes |
| `BuildModeAdvisor` (port) | new | `{ decide(req: { projectId: ProjectId; changeId; unitId: UnitId; difficulty: Difficulty; tags: readonly CapabilityTag[]; unitCount: number }): Promise<{ buildMode: BuildMode; source: "decider" \| "rules" }> }` (never rejects; the adapter falls back to rules) | yes |
| `UnitRequests` (port) | new | `{ openAmendment(req: { projectId; changeId; unitId?: UnitId; unitName: string; op; reason: string; sessionId?: SessionId; key: string }): Async<RequestId, "invalid-request">; raiseStuck(req: { projectId; changeId; unitId: UnitId; rounds: number; key: string }): Promise<RequestId> }`; answers arrive as `request.answered` (`optionId` `approve`/`reject`, `continue`/`stop`) and `request.withdrawn` | yes |
| `UnitReviews` (port) | new | `{ ofChange(changeId): Promise<ReadonlyMap<UnitId, { latestClean: boolean \| undefined; openFindings: number }>> }` (absent unit = no review ran) | yes |
| `UnitRepository` | new | factory `(db: Kysely<UnitsTables>) => UnitRepository`; `{ plan(changeId): Promise<UnitPlan \| undefined>; unitById(id: UnitId): Promise<Unit \| undefined>; units(changeId): Promise<readonly Unit[]>; receipts(changeId): Promise<readonly Receipt[]>; amendments(changeId): Promise<readonly Amendment[]>; amendmentByRequest(requestId): Promise<Amendment \| undefined>; unitByStuck(requestId): Promise<Unit \| undefined>; savePlan(plan: UnitPlan, expectedVersion: number): Promise<boolean>; putUnits(units: readonly Unit[]): Promise<void>; appendReceipt(r: Receipt): Promise<void>; putAmendment(a: Amendment): Promise<void> }` | no |
| `UnitsService` | new | `writePlan(changeId, raw: unknown, ctx: { actor; sessionId? }): Async<UnitsView, UnitsErrorCode>`; `classify(changeId, unitName: string, patch: { difficulty?; tags?; buildMode? }): Async<UnitsView, UnitsErrorCode>`; `checkBase(changeId): Promise<void>`; `lock(changeId): Promise<void>`; `unlock(changeId): Promise<void>`; `start(unitId, ctx: { sessionId?; signal?: AbortSignal }): Async<Receipt, UnitsErrorCode>`; `finish(unitId, ctx): Async<Receipt, UnitsErrorCode>`; `requestAmendment(changeId, raw: unknown, ctx: { sessionId? }): Async<Amendment, UnitsErrorCode>`; `exitIssues(q: { changeId; phase: { id; kind: PhaseKind; checks: readonly string[] }; iteration: number }): Promise<readonly PlanIssue[]>`; `listUnits(changeId): Promise<UnitsView>` | yes |
| `attachUnitsLifecycle` | new | `(bus: EventBus, service: UnitsService, deps) => () => void` subscribing `change.phase-entered`, `change.phase-returned`, `request.answered`, `request.withdrawn` | yes |
| `unitItemSource` | new | `ItemSource<UnitsTables>` named `units`, event types `["units.changed"]` | yes |
| `unitsMigrations` / `UnitsTables` | new | module `units`: `unit_plan(change_id pk, project_id, change_name, version, base_sha null, lock json null)`, `unit(id pk, change_id, name, position, contract json, classification json, digest, locked_digest null, dropped int, budget_from int, stuck_request_id null; unique(change_id, name))`, `unit_receipt(unit_id, seq, change_id, body json, at; pk(unit_id, seq); index(change_id))`, `unit_amendment(id pk, change_id, unit_name, request_id unique, body json, state)` | no |
| `runPlain` / `runEffect` | new | `runPlain<F, V>(deps, changeId, cmd: { name; gather(): Promise<Result<F>>; decide(state, facts: F): Decision<V> })`; `runEffect<P, E, V>(deps, unitId, cmd: { name; pre(state, facts): Result<P>; effects(p: P, signal?: AbortSignal): Promise<E>; record(state, p: P, e: E): Decision<V> })`; plain commands re-decide once (`MAX_PLAIN_REDECIDES = 1`), effect records up to 3 times (`MAX_RECORD_REDECIDES = 3`) without re-running effects; one in-process mutex per unit id for `runEffect` | no |
| `UnitsServiceDeps` | new | `{ db: Kysely<OutboxTables & UnitsTables>; repos; changes: ChangeFacts; spec: ChangeSpec; limits: PlanLimits; gates: PlanGates; workspace: UnitWorkspace; verify: VerifyRuns; advisor: BuildModeAdvisor; requests: UnitRequests; reviews: UnitReviews; digest: (c: UnitContract) => string; clock; ids; bus; logger; tracer }` | no |
| `UnitsToken` (web) | new | `token<UnitsService>("Units")`; `UnitsLifecycleToken = token<{ stop(): void }>("UnitsLifecycle")` started with the app | no |
| `AppAdapters` (web) | modified | adds optional `unitReviews?: UnitReviews` and `unitsExitCheck?: PhaseExitCheck` (replaces the units exit check; dev fixtures pass one that reports no issue; added while merging main, user decision) | no |
| `AppDatabase` (web) | modified | `& UnitsTables` | no |

---

## Task 1: Units changed event in the catalog — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`, `packages/usage/src/store/facts-projector.ts`; any other module whose exhaustive switch fails typecheck or lint.

- [ ] **Step 1:** In `catalog.test.ts` expect 46 types ending with `units.changed`; add test "Units changed event" sampling `{ changeId, version: 3 }` (Contracts: `EventPayloads`).
- [ ] **Step 2:** `bun test packages/contracts` → FAIL.
- [ ] **Step 3:** Add the payload and key; add the type to the no-op cases of `facts-projector.ts`.
- [ ] **Step 4:** `bun run typecheck && bun run lint && bun test packages/contracts packages/usage` → PASS (fix any other reported switch).
- [ ] **Step 5:** Commit `feat(contracts): add the units.changed event`.

## Task 2: Package scaffold and unit contract — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** Create `packages/units/{package.json,tsconfig.json,src/index.ts,src/fakes/index.ts,src/testing/index.ts}`, `packages/units/src/domain/{unit.ts,contract.ts,contract.test.ts,tags.ts,tags.test.ts}`, `packages/units/src/testing/builders.ts` (test builders, outside the domain guard), `packages/units/src/validate/{validate-plan.ts,validate-plan.test.ts}`, `packages/units/src/server/{digest.ts,digest.test.ts}`, `tests/repo/units-entries.test.ts`, `tests/repo/units-guard.test.ts`; modify root `package.json`, `bun.lock`.

**Interfaces:** Produces `UnitContract`, `UnitClassification`, `PlannedUnit`, `Unit`, `UnitPlan`, `Receipt`, `Amendment`, `UnitsErrorCode` (Contracts); `parsePlannedUnits(raw: unknown): Result<readonly PlannedUnit[], { path: string; message: string }[]>`; `checkContracts(units: readonly { name: string; contract: UnitContract }[], ctx: { known: ReadonlyMap<DocId, readonly string[]> }): readonly { path: string; message: string }[]`; `canonicalContract(c: UnitContract): string`; `inferTags(files: readonly string[]): readonly CapabilityTag[]`; `sha256Digest(c: UnitContract): string` (server).

- [ ] **Step 1:** Copy `packages/sample`, rename `@livespec/units`, exports `.`/`./fakes`/`./testing`, dependencies `@livespec/contracts`, `@livespec/references`, `@livespec/store` as `workspace:*` and `kysely` `0.29.9`, `valibot` `1.6.0` exact (as in `packages/requests`); `bun install`. Write `units-entries.test.ts` (entries import; dependency set) and `units-guard.test.ts` (no forbidden package import anywhere in `packages/units/src`; domain purity list including `crypto.`), modeled on `tests/repo/requests-*.test.ts`. Run → FAIL until entries exist; add minimal `index.ts`/`fakes/index.ts`/`testing/index.ts` → PASS.
- [ ] **Step 2:** Test `contract.test.ts` "Every invalid field is listed": five units — `Form` (index 0), two-line `verify` (1), unknown covered requirement (2), `a` (3) and `b` (4) depending on each other → issues at `0.name`, `1.verify`, `2.covers.0` and `3.depends` (cycle `a → b → a`); plus duplicate names in one plan, scenario of an uncovered requirement, file with `..`, empty covers. `checkContracts` takes no used names: plan rewrites match by name (restore), and `decideRequestAmendment` checks an `add` name against every stored unit. → FAIL.
- [ ] **Step 3:** Implement domain types (`unit.ts`) and `checkContracts` (`contract.ts`); `parsePlannedUnits` with valibot in `validate/`. → PASS.
- [ ] **Step 4:** Tests: `tags.test.ts` with the decider-rules inference table rows (same 8 rows as `packages/decider/src/rules/profile.test.ts`); `digest.test.ts` "Classification does not change the digest" and field-order independence of `canonicalContract`. → FAIL → implement → PASS.
- [ ] **Step 5:** `bun run typecheck && bun run lint && bun test packages/units tests/repo/units-*.test.ts` → PASS. Commit `feat(units): scaffold the units package and the unit contract`.

## Task 3: Domain decisions — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:** Create in `packages/units/src/domain/`: `plan.ts`/`plan.test.ts` (write, classify, lock, unlock), `checks.ts`/`checks.test.ts` (plan checks, coverage matrix, build exit issues), `status.ts`/`status.test.ts` (status, round, budget), `evidence.ts`/`evidence.test.ts` (start, finish, trailer), `amend.ts`/`amend.test.ts`, `decision.ts` (decision result type: next plan, units, receipts, amendments, events, follow-ups).

**Interfaces:** Consumes Task 2 types. Produces pure functions with facts passed in:
`decideWritePlan(plan: UnitPlan \| undefined, stored: readonly Unit[], planned: readonly PlannedUnit[], f: { change; spec; advisor: ReadonlyMap<string, { buildMode; source }>; digests: ReadonlyMap<string, string>; newIds: readonly UnitId[]; baseSha: string })`; `decideClassify`; `decideLock(plan, units, phase, at)`; `decideUnlock(plan)`; `planIssues(f: { checks: readonly string[]; units; spec; limits; baseRuns; gateApproved: boolean; plan })`; `buildIssues(units, statuses, onBranch: ReadonlyMap<UnitId, "yes" \| "no" \| { failed: string }>)`; `coverage(spec, units): { rows; gaps }`; `deriveStatus(unit, receipts, f: { locked: boolean; depsDone: boolean; review?: { latestClean; openFindings }; budget: number }): UnitStatusView`; `decideStart(f)`; `checkFinish(f): Result<{ commits: readonly string[] }, UnitsError>` (pre-Verify refusals including `missing-trailer`); `finishOutcome(unitRun, merge, changeRun): "green" \| "red"`; `decideRequestAmendment`, `decideApplyAmendment(answer: "approve" \| "reject" \| "withdrawn")`.

- [ ] **Step 1:** `plan.test.ts`: "Plan written in plan", "Plan outside a plan phase is refused" (`wrong-phase`; also `not-started`, `change-closed`, `change-paused`, `plan-locked` rows), "Rewrite keeps ids", "Rewrite restores a dropped unit", "Proposer recorded", "Tags inferred from files", "User edits the build mode" (a rewrite keeps the `user` build mode; `plan-locked` after lock), "Leaving plan locks it", "Return unlocks". → FAIL → implement `plan.ts` → PASS.
- [ ] **Step 2:** `checks.test.ts`: "Coverage gap", "Only named checks run", "Green on base fails the plan check" (`green-on-base` subject = unit id), "Missing tool is not red", "Red on base passes", base `running` → `base-run-pending`, run for an old command or base → `base-run-missing`, "Nine units with a delta", "Fix without a spec change has no size limit", "Approved gate waives the limit", `too-many-capabilities` with 4 capabilities, "Build exit waits for every unit", "Rewritten change branch is caught" (`unit-not-merged`); a done unit whose latest receipt has `merge: { sha, skipped: true }` is checked with that sha. → FAIL → implement → PASS.
- [ ] **Step 3:** `status.test.ts`: "Done needs a merged green receipt", "Open finding of any severity keeps a unit from done" (reason `open-findings`), "Reopened unit being fixed is running" (then red finish → `reopened`), a green receipt with `merge: { sha, skipped: true }` makes the unit `done`, stuck after 5 finishes with `budget` 5, budget restart via `budgetFrom` gives round 1, a receipt for an old digest after a rewrite does not make the unit done, `blocked` with `plan-not-locked` and `dependency-not-done`. → FAIL → implement → PASS.
- [ ] **Step 4:** `evidence.test.ts`: start refusal order table (one row per code in spec order), "Green at start is refused", "Restart after a red finish", "Start outside build", `cannot-run` refused at start and finish; finish refusal table (start refusals up to `unit-dropped`, `unit-stuck`, `unit-not-running`, `dirty-worktree`, `no-commits`, `missing-trailer`); "Missing trailer" (`9f3e2a1`, expected `Livespec-Unit: add-login/form`), `no-commits` only when the head equals the start sha (a merge-only range passes), trailer of another unit, merge commits exempt (input list already first-parent non-merge), `finishOutcome` table (red unit run → red; conflict → red; red change run → red; all green → green; merge skipped + green change run → green). → FAIL → implement → PASS.
- [ ] **Step 5:** `amend.test.ts`: "Approved edit changes the lock", "Unapproved amendment changes nothing" (withdrawn → rejected), "Dropping a dependency is refused", edit and drop of a stuck unit allowed (applied edit restarts the budget), drop of a done unit refused, second pending amendment for the same name refused, `add` with an existing name refused, applied `add` is locked. → FAIL → implement → PASS.
- [ ] **Step 6:** `bun run typecheck && bun run lint && bun test packages/units` → PASS. Commit `feat(units): unit plan, checks, status and evidence decisions`.

## Task 4: Ports, fakes and repositories — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:** Create `packages/units/src/server/ports.ts`, `packages/units/src/fakes/{ports.ts,ports.test.ts,repository.ts}`, `packages/units/src/testing/repository-contract.ts`; modify `packages/units/src/fakes/index.ts`, `packages/units/src/testing/index.ts`; `packages/units/src/store/{schema.ts,migrations.ts,rows.ts,unit-repository.ts,repositories.test.ts,index.ts}`.

**Interfaces:** Produces the ports and `UnitRepository` (Contracts); fakes `InMemoryUnitRepository`, `FakeChangeFacts` (`set(changeId, facts)`), `FakeChangeSpec`, `FakePlanLimits`, `FakePlanGates`, `FakeUnitWorkspace` (per-unit head, clean flag, scripted commits, merge result, ancestry; records calls), `FakeVerifyRuns` (scripted results per target; records calls; `list` returns scripted base runs), `FakeBuildModeAdvisor`, `FakeUnitRequests` (records opened amendments and raised Stuck by key, idempotent), `FakeUnitReviews`; `describeUnitRepositoryContract(make)`; `unitsMigrations`, `UnitsTables`, `sqliteUnitRepositories`.

- [ ] **Step 1:** Write `repository-contract.ts` (`unitById` for a stored and an unknown id, plan insert and optimistic save returns false on a stale version, units put and read in position order, unique name, receipts append and read by change in `(unit, seq)` order, amendments by request id, unit by Stuck request id); run against the in-memory repository in `fakes/` → FAIL → implement fakes → PASS.
- [ ] **Step 2:** `ports.test.ts` for the fakes' control hooks (idempotent Stuck key, scripted Verify results, workspace call log).
- [ ] **Step 3:** `repositories.test.ts` runs the same suite against SQLite with `unitsMigrations` (migration `202612270000_units_create_tables`, tables per Contracts) → FAIL → implement `store/` → PASS.
- [ ] **Step 4:** `bun run typecheck && bun run lint && bun test packages/units` → PASS. Commit `feat(units): ports, fakes and SQLite repository`.

## Task 5: Units service: commands and plan — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:** Create in `packages/units/src/server/`: `deps.ts`, `run-command.ts`/`run-command.test.ts`, `units-service.ts`, `plan-commands.ts`/`plan-commands.test.ts` (writePlan, classify, checkBase, lock, unlock), `lifecycle.ts`/`lifecycle.test.ts` (`attachUnitsLifecycle`, phase handlers only in this task), `test-support.ts`; modify `packages/units/src/index.ts`.

**Interfaces:** Consumes Task 3 decisions and Task 4 ports/fakes. Produces `createUnitsService(deps: UnitsServiceDeps): UnitsService` (Contracts; `start`, `finish`, `requestAmendment`, `exitIssues`, `listUnits` land in Tasks 6–7; a skipped `merge` records the unit head as `sha`), `runPlain<V>(deps, changeId, cmd)` and `runEffect<P, E, V>(deps, unitId, cmd: { pre; effects; record })` in `run-command.ts`, `attachUnitsLifecycle`.

- [ ] **Step 1:** `run-command.test.ts`:
  - plain: gather outside the unit (SQLite store; a test `ChangeFacts` that reads `unit_plan` through the outer `db` does not deadlock); a lost version is re-decided exactly once (`MAX_PLAIN_REDECIDES = 1`), a second loss throws;
  - effect: `pre` refusal runs no effect; three lost versions at record re-decide without re-running `effects` (effect spy called once), a fourth loss throws; a per-unit mutex runs two concurrent effect commands one after the other (second `pre` sees the first's record);
  - each committed write bumps the plan version and publishes `units.changed` after commit ("Write publishes the version": writePlan, lock, start → versions 1, 2, 3; start through a stub effect command until Task 6); rollback and refusal publish nothing and keep the version;
  - spans `units.<name>` with `change.id`, `unit.id`, `error.code`; a log spy never sees the `Verify` command.
  → FAIL → implement `deps.ts`, `run-command.ts` → PASS.
- [ ] **Step 2:** `plan-commands.test.ts`: writePlan stores units, records `baseSha` from `workspace.changeHead`, calls `advisor.decide` only for units without a build mode and not set by `user`, calls `verify.startBase` once per unit not dropped after commit; "Plan written in plan"; classify; checkBase restarts missing and cannot-run base runs only. → FAIL → implement → PASS.
- [ ] **Step 3:** `lifecycle.test.ts` (phase part): `change.phase-entered` to `build` locks; a lock event for a change without a plan does nothing; `change.phase-returned` to `plan` unlocks ("Return unlocks"); `writePlan` on a locked plan whose change is back in `plan` (event missed) unlocks first; unsubscribe stops handling. → FAIL → implement → PASS.
- [ ] **Step 4:** `bun run typecheck && bun run lint && bun test packages/units` → PASS. Commit `feat(units): units service commands and plan`.

## Task 6: Units service: start and finish — implements 6

**Covers:** 6.1
**Difficulty:** Very Hard
**Blocked by:** Task 5

**Files:** Create `packages/units/src/server/evidence-commands.ts`, `packages/units/src/server/evidence-commands.test.ts`; modify `packages/units/src/server/units-service.ts`.

**Interfaces:** Consumes `runEffect`, `decideStart`, `checkFinish`, `finishOutcome`, `deriveStatus`, `UnitWorkspace`, `VerifyRuns`, `UnitRequests`. Produces `UnitsService.start`, `UnitsService.finish`.

- [ ] **Step 1:** `evidence-commands.test.ts`:
  - "Red start is recorded" (workspace `open`, then `status`, then a Verify unit-target run); unknown unit id → `unit-not-found`; "Missed event still locks" (start locks an unlocked plan of a change past plan);
  - "Finishing with uncommitted changes is refused" (no Verify call; the next receipt's round unchanged); "Missing trailer"; "Merged-in commits are not the unit's"; "Conflict resolved by a merge only";
  - "Green finish merges the unit" (merge, change run, `remove`; receipt has commits and merge sha); "Merge conflict is a red round" (no `remove`); "Red finish" (no merge call);
  - red change run keeps the merge and the next finish with a new commit merges again; after a simulated crash between merge and record, the next green finish with `isAncestor` true skips the merge, records `{ sha: <unit head>, skipped: true }`, and the unit is `done`;
  - a stuck unit without a stored Stuck request id gets it raised again on a refused `start` (same key, one request);
  - two units of one change finishing at once both record their receipts (record re-decide);
  - "Rounds numbered from 1" (`unit.attempt-finished` rounds 1, 2); "Five red rounds raise Stuck" (one `raiseStuck`, sixth start `unit-stuck`); `cannot-run` at finish counts no round;
  - concurrent `start` calls: one receipt, the other `unit-running`.
  → FAIL → implement → PASS.
- [ ] **Step 2:** `bun run typecheck && bun run lint && bun test packages/units` → PASS. Commit `feat(units): start and finish receipts with the unit merge`.

## Task 7: Units service: amendments, answers and reads — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:** Create in `packages/units/src/server/`: `amendments.ts`/`amendments.test.ts`, `reads.ts`/`reads.test.ts` (exitIssues, listUnits), `item-source.ts`/`item-source.test.ts`; modify `lifecycle.ts`, `lifecycle.test.ts`, `units-service.ts`, `packages/units/src/index.ts`.

**Interfaces:** Produces `UnitsService.requestAmendment`, `exitIssues`, `listUnits`; `request.answered`/`request.withdrawn` handlers in `attachUnitsLifecycle`; `unitItemSource`.

- [ ] **Step 1:** `amendments.test.ts` and `lifecycle.test.ts` (request part): requestAmendment opens one request (about the change for `add`, key `amend:<changeId>:<unitName>:<seq>`; an `invalid-request` from the port is `invalid-amendment`), `request.answered` `approve` applies it, `reject` and `request.withdrawn` reject it ("Unapproved amendment changes nothing"); an applied edit of a stuck unit restarts its budget; Stuck `continue` restarts the budget ("Continue restarts the budget"), `stop` keeps it stuck. → FAIL → implement → PASS.
- [ ] **Step 2:** `reads.test.ts`: exitIssues for a `plan` phase with named checks and for `build` (`unit-not-done`; `unit-not-merged` via `isAncestor` false, and via an `isAncestor` failure); "One call, every unit" (1 and 20 units: same `UnitRepository` call count; `ChangeFacts.get`, `UnitReviews.ofChange`, `VerifyRuns.list`, `ChangeSpec.of`, `PlanLimits.of` called at most once each); unknown change → empty view; "Open finding of any severity…" and "Fix of a finding is a round" through `FakeUnitReviews`; "Restart keeps the evidence" (SQLite store closed and reopened). `item-source.test.ts`: "Dropped unit is indexed closed". → FAIL → implement → PASS.
- [ ] **Step 3:** `bun run typecheck && bun run lint && bun test packages/units` → PASS. Commit `feat(units): amendments, Stuck answers and unit reads`.

## Task 8: Composition — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Hard
**Blocked by:** Task 7

**Files:** Create `apps/web/src/lib/server/composition/units-adapters.ts`, `apps/web/src/lib/server/composition/wire-units.ts`, `tests/web/composition/units.test.ts`, `tests/web/composition/units-adapters.test.ts`; modify `apps/web/src/lib/server/composition/{compose.ts,wire.ts,tokens.ts}`, `apps/web/package.json` (dependency `@livespec/units`: `workspace:*`), `tests/web/composition/compose.test.ts`, `tests/web/support/app-modules.ts`, `tests/web/support/sessions.ts`, `tests/web/composition/wire.test.ts`, `tests/web/composition/requests.test.ts` (migration lists gain `unitsMigrations`).

**Interfaces:** Consumes `UnitsService`, ports (Contracts), `RepoWorkspace` (`openUnit`, `mergeUnit`, `removeUnit`, `resolveCommit` with `UnitRef`/`ChangeRef` from the clone path as in `main-session-request.ts`), `GitPort` (`status`, `readCommit`, `isAncestor`), `VerifyRunner` (`start`, `wait`, `cancel`, `list`), `DeciderList.decideBuildMode` with `decideBuildMode` from `@livespec/decider` as rules, `RequestsService.open`/`gateApproved`, the changes repository and `PackFlows`, the pack repository, `DurableDocs`, the session pool's session records. Produces `UnitsToken`, `UnitsLifecycleToken`, `AppAdapters.unitReviews`.

- [ ] **Step 1:** `units-adapters.test.ts`:
  - `PlanLimits` reads `loops.fix_rounds`/`limits.max_units`/`limits.max_capabilities` with defaults 5/8/3; `ChangeFacts.pastPlan` from the pinned flow;
  - `UnitWorkspace.commits` walks first parents from head to `fromSha`, skipping merge commits, and returns `workspace-failed` when `fromSha` is not on the chain;
  - `VerifyRuns.run` starts and waits with timeout 600 000 and no session, maps `busy`/`stopped`/`invalid-request` to `cannot-run`/`spawn-error`, cancels on abort; `startBase` treats `busy` as started; `list` matches a base run whose stored command is the redacted unit command;
  - `ChangeSpec.of`: `known` holds living and delta requirements with their scenarios, `delta` only added and modified requirements, `capabilities` counts distinct capabilities of capability and requirement operations; `PlanGates` maps `gateApproved`; `UnitWorkspace` maps `RepoWorkspace`/`GitPort` errors (`not-found`, `dirty`, `failed`) to `workspace-failed` except `dirty` on status, which is `clean: false`, and a merge `conflict` to `{ conflict: paths }`;
  - `UnitRequests.openAmendment` opens an `amendment` request with options `approve`/`reject`, the change and unit as evidence and the change origin; `raiseStuck` opens a `stuck` request with options `continue`/`stop`, idempotent by key;
  - `BuildModeAdvisor` sends `DecisionContext` with the project mode and returns `rules` with `setting` `auto`, `fixRound` 0, `mainContextUsage` 0 and `mainFit` 1 when the decider list fails; the main model is the change main session's model, else the project's orchestrator model;
  - default `UnitReviews` reports no review.
  → FAIL → implement → PASS.
- [ ] **Step 2:** `compose.test.ts`: "Data directory from before the units migrations"; "Container from AppConfig" lists `units` migrations and resolves `UnitsToken`. `units.test.ts`: "Unit exit check is bound", "Unit item source feeds the index", "Leaving plan locks the plan", and "Green on base fails the plan check" through `nextPhase`. → FAIL.
- [ ] **Step 3:** Wire: migrations in `compose.ts` and the four test supports; `wire-units.ts` binds deps, service and lifecycle (started with the app, stopped on disposal); `wire.ts` passes `[unitsExitCheck, ...(a.phaseExitChecks ?? [])]` to the changes service, adds `unitItemSource` after the `request` item source, `unitReviews` in `AppAdapters`. → PASS.
- [ ] **Step 4:** `bun run check` → PASS. Commit `feat(web): compose the units service`.

---

## Scenario → test

### units-and-evidence
- Entries resolve → `tests/repo/units-entries.test.ts`
- Domain stays pure → `tests/repo/units-guard.test.ts`
- Every invalid field is listed → `packages/units/src/domain/contract.test.ts`
- Classification does not change the digest → `packages/units/src/server/digest.test.ts`
- Proposer recorded → `packages/units/src/domain/plan.test.ts`
- Tags inferred from files → `packages/units/src/domain/plan.test.ts` (and `tags.test.ts`)
- User edits the build mode → `packages/units/src/domain/plan.test.ts`
- Plan written in plan → `packages/units/src/server/plan-commands.test.ts`
- Plan outside a plan phase is refused → `packages/units/src/domain/plan.test.ts`
- Rewrite keeps ids → `packages/units/src/domain/plan.test.ts`
- Rewrite restores a dropped unit → `packages/units/src/domain/plan.test.ts`
- Coverage gap → `packages/units/src/domain/checks.test.ts`
- Only named checks run → `packages/units/src/domain/checks.test.ts`
- Green on base fails the plan check → `packages/units/src/domain/checks.test.ts`; `nextPhase` refusal → `tests/web/composition/units.test.ts`
- Missing tool is not red → `packages/units/src/domain/checks.test.ts`
- Red on base passes → `packages/units/src/domain/checks.test.ts`
- Nine units with a delta → `packages/units/src/domain/checks.test.ts`
- Fix without a spec change has no size limit → `packages/units/src/domain/checks.test.ts`
- Approved gate waives the limit → `packages/units/src/domain/checks.test.ts`
- Leaving plan locks it → `packages/units/src/domain/plan.test.ts`
- Missed event still locks → `packages/units/src/server/evidence-commands.test.ts`
- Return unlocks → `packages/units/src/domain/plan.test.ts`, `packages/units/src/server/lifecycle.test.ts`
- Approved edit changes the lock → `packages/units/src/domain/amend.test.ts`, `packages/units/src/server/amendments.test.ts`
- Unapproved amendment changes nothing → `packages/units/src/server/amendments.test.ts`
- Dropping a dependency is refused → `packages/units/src/domain/amend.test.ts`
- Red start is recorded → `packages/units/src/server/evidence-commands.test.ts`
- Green at start is refused → `packages/units/src/domain/evidence.test.ts`
- Dependency not done → `packages/units/src/domain/evidence.test.ts`
- Restart after a red finish → `packages/units/src/domain/evidence.test.ts`
- Start outside build → `packages/units/src/domain/evidence.test.ts`
- Finishing with uncommitted changes is refused → `packages/units/src/server/evidence-commands.test.ts`
- Missing trailer → `packages/units/src/domain/evidence.test.ts`, `packages/units/src/server/evidence-commands.test.ts`
- Conflict resolved by a merge only → `packages/units/src/server/evidence-commands.test.ts`
- Merged-in commits are not the unit's → `packages/units/src/server/evidence-commands.test.ts`, `tests/web/composition/units-adapters.test.ts`
- Green finish merges the unit → `packages/units/src/server/evidence-commands.test.ts`
- Merge conflict is a red round → `packages/units/src/server/evidence-commands.test.ts`
- Red finish → `packages/units/src/server/evidence-commands.test.ts`
- Rounds numbered from 1 → `packages/units/src/server/evidence-commands.test.ts`
- Five red rounds raise Stuck → `packages/units/src/server/evidence-commands.test.ts`
- Continue restarts the budget → `packages/units/src/server/lifecycle.test.ts`
- Done needs a merged green receipt → `packages/units/src/domain/status.test.ts`
- Open finding of any severity keeps a unit from done → `packages/units/src/domain/status.test.ts`, `packages/units/src/server/reads.test.ts`
- Fix of a finding is a round → `packages/units/src/server/reads.test.ts`
- Reopened unit being fixed is running → `packages/units/src/domain/status.test.ts`
- Rewritten change branch is caught → `packages/units/src/domain/checks.test.ts`
- Build exit waits for every unit → `packages/units/src/domain/checks.test.ts`, `packages/units/src/server/reads.test.ts`
- One call, every unit → `packages/units/src/server/reads.test.ts`
- Write publishes the version → `packages/units/src/server/run-command.test.ts`
- Dropped unit is indexed closed → `packages/units/src/server/item-source.test.ts`
- Restart keeps the evidence → `packages/units/src/server/reads.test.ts`
- Refused finish is traced → `packages/units/src/server/run-command.test.ts`

### domain-contracts
- Units changed event; Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts`
- Every other unchanged scenario → existing tests in `packages/contracts/src/events/`

### composition-root
- Data directory from before the units migrations → `tests/web/composition/compose.test.ts`
- Container from AppConfig (units migrations and token) → `tests/web/composition/compose.test.ts`
- Unit exit check is bound → `tests/web/composition/units.test.ts`
- Unit item source feeds the index → `tests/web/composition/units.test.ts`
- Leaving plan locks the plan → `tests/web/composition/units.test.ts`
- Every other unchanged scenario → existing tests in `tests/web/composition/`
