# Change Lifecycle Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Add `@livespec/changes`, the Change aggregate (names, Start with pack pin, main session, Pause/Resume/Interrupt/Abandon/merge, validated `nextPhase`/`returnToPhase`, derived status, priority, dependencies, scope rule, timeline, list read, board version, holder source), the new catalog events, and its composition binding.

**Architecture:** A new package with a pure `domain/` (types and decide functions), a `store/` (Kysely repository + `changes` migrations), a `server/` service that loads, decides and saves in one `transact` unit, publishes after commit and calls ports after commit (sessions, Inputs, Stuck), plus `fakes/` and `testing/` entries. Everything owned by another change is a port defined in `server/ports.ts`; the composition root adapts packs, projects, durable docs and the Input queue and binds defaults for the rest.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite` via `@livespec/store`, `bun test`.

## Global Constraints

- Bun only; exact dependency versions; code, docs, commits in English; TDD (failing test first).
- `domain/` is pure: imports only `@livespec/contracts` and relative paths; no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`.
- Runtime dependencies of `@livespec/changes`: only `@livespec/contracts`, `@livespec/store`, `kysely` (`0.29.9`); `@livespec/packs` only as a devDependency used by tests; never `@livespec/di`.
- Migration names `<YYYYMMDDHHmm>_changes_<description>`, module `changes`, later than `202612180000`.
- Names: `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 41 characters, unique per project forever.
- Status precedence: `waiting-for-you` > `blocked` > `paused` > `running` > `waiting-external` > `queued` > `ready`; closed `done`, `abandoned`.
- Change-iterations cap: flow `loops.change_iterations`, default 3.
- Follow `coding-standards` and `ddd-standards`; copy the layout of `packages/projects` and `packages/packs`.
- Gate per task: `bun run typecheck && bun test <paths of the task>`; final: `bun run check`.

## Review Focus

- A `nextPhase` refusal lists every failing condition at once (gate, exit-check issues, dependencies), never only the first → Task 5 test "lists gate, findings and dependency issues together".
- A return to a phase whose gate was approved in an earlier iteration must not reuse that approval (gate lookups carry the iteration) → Task 3 test "approval of an earlier iteration does not count".
- Start whose session open fails must not double-enqueue the context Input on retry → Task 5 test "ensureMainSession twice enqueues one Input".
- Concurrent creates with the same base name must not both get the same name → Task 4 test "unique index refuses a duplicate name"; names are read inside the `BEGIN IMMEDIATE` unit, so Task 5's single retry on a unique conflict is only defensive.
- A refused command writes nothing, except a `nextPhase`/merge refusal that lists a dependency issue for the first time in the phase iteration (one `dependency-wait` row, board bump, `change.step-recorded`) → Task 5 refusal table test and "gate-only refusal writes nothing".
- Facts read through ports before the unit can be stale when the unit runs → Task 5 test "a change saved between fact gathering and the unit gives a version conflict retry".

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads` (contracts) | modified | adds `"change.priority-changed": { changeId; priority: Priority }`, `"change.dependencies-changed": { changeId; dependsOn: readonly ChangeId[] }`, `"change.phase-returned": { changeId; phaseId: string; phaseKind: PhaseKind; iteration: number; reason: string }`, `"change.session-replaced": { changeId; sessionId: SessionId }`, `"change.step-recorded": { changeId; step: "context-amended" \| "session-opened" \| "dependency-wait" \| "stuck-raised" }`; `EVENT_TYPE_KEYS` gains the 5 keys after `change.merged` | yes |
| `ContextPackage` | new | `{ summary: string; references: readonly string[]; notes: readonly string[] }` | yes |
| `PackPin` (changes) | new | `{ packId: string; versionId: string; number: number }` | yes |
| `FlowPhase` | new | `{ id: string; kind: PhaseKind; gate: "human" \| "self" \| "escalating"; checks: readonly string[] }` | yes |
| `Flow` | new | `{ phases: readonly FlowPhase[]; changeIterations: number }` (`changeIterations` = `loops.change_iterations` ?? 3) | yes |
| `PhasePosition` | new | `{ phaseId: string; kind: PhaseKind; iteration: number }` | yes |
| `ChangeState` | new | `{ stage: "not-started" } \| { stage: "started"; pin: PackPin; phase: PhasePosition; paused: boolean; mainSession?: SessionId; sessionGeneration: number; startedAt: Date; changeIterations: number; leftPlan: boolean; phaseIterations: Readonly<Record<string, number>> } \| { stage: "closed"; outcome: { kind: "merged"; sha: string } \| { kind: "abandoned" }; pin?: PackPin; phase?: PhasePosition; startedAt?: Date; closedAt: Date }`; `sessionGeneration` starts at 1 at Start, grows by 1 on each replacement, and is the `generation` given to `MainSessions`; `phaseIterations` (highest iteration entered per phase id) numbers re-entered phases and was added in Task 3 | yes |
| `Change` | new | `{ id: ChangeId; projectId: ProjectId; name: string; createdAt: Date; priority: Priority; dependsOn: readonly ChangeId[]; followUpOf?: ChangeId; shapingId?: ShapingId; context: ContextPackage; state: ChangeState; version: number }` | yes |
| `Actor` | new | `"user" \| "agent" \| "application"` | yes |
| `StepKind` | new | `"created" \| "context-amended" \| "started" \| "session-opened" \| "session-replaced" \| "phase-entered" \| "phase-returned" \| "dependency-wait" \| "paused" \| "resumed" \| "interrupted" \| "priority-changed" \| "dependencies-changed" \| "stuck-raised" \| "abandoned" \| "merged"` | yes |
| `TimelineStep` | new | `{ changeId: ChangeId; seq: number; kind: StepKind; at: Date; actor: Actor; phaseId?: string; phaseKind?: PhaseKind; iteration?: number; reason?: string; detail?: string }`; `detail` per kind: `phase-returned` the spent Stuck request id (absent otherwise), `dependency-wait` comma-joined unmerged change ids, `stuck-raised` the total iteration count, `priority-changed` the priority; readers must filter by `kind` | yes |
| `ExitIssue` | new | `{ source: string; code: string; message: string; subject?: string }`; `source` values `gate` and `dependency` are reserved for this package, exit checks use their owner's name | yes |
| `ChangeErrorCode` | new | `"invalid-change" \| "change-not-found" \| "dependency-not-found" \| "follow-up-not-found" \| "follow-up-not-closed" \| "dependency-cycle" \| "change-started" \| "change-closed" \| "not-started" \| "change-paused" \| "actor-not-allowed" \| "dependencies-not-merged" \| "no-main-session" \| "session-unavailable" \| "last-phase" \| "phase-incomplete" \| "invalid-return-target" \| "stuck-not-allowing" \| "not-in-ship-phase" \| "project-not-found" \| "pack-not-installed"` (`pack-not-installed` also when the pinned version is missing from `PackFlows.flow`); `phase-incomplete` carries `details.issues: readonly ExitIssue[]`; `invalid-change` carries `details.issues: readonly { path: string; message: string }[]`; `dependency-cycle` carries `details.cycle: readonly ChangeId[]` | yes |
| `StatusReason` | new | `{ code: "open-request" \| "worker-running" \| "external-wait" \| "work-queued" \| "system-problem" \| "dependency-not-merged" \| "dependency-abandoned" \| "paused" \| "main-session-missing" \| "ready" \| "in-progress"; detail?: string; changeId?: ChangeId }` | yes |
| `DerivedStatus` | new | `{ status: ChangeStatus; reasons: readonly StatusReason[] }` | yes |
| `ScopeState` / `RequestClass` / `ScopeOutcome` | new | `"before-define-approved" \| "define-approved" \| "plan-approved" \| "closed"` / `"defect" \| "clarification" \| "correction" \| "enhancement"` / `"amend" \| "amend-back-to-define" \| "new-change" \| "ask"` | yes |
| `PackFlows` (port) | new | `{ pin(projectId): Async<PackPin, "project-not-found" \| "pack-not-installed">; flow(versionId: string): Promise<Flow \| undefined> }` | yes |
| `ProjectRules` (port) | new | `{ rules(projectId): Promise<{ dependencyBlock: "start" \| "build"; planGate: "always" \| "on-escalation" } \| undefined> }` | yes |
| `SpecDeltas` (port) | new | `{ has(changeId): Promise<boolean> }` | yes |
| `GateStatus` (port) | new | `{ approved(changeId, phaseId: string, iteration: number): Promise<boolean>; escalated(changeId, phaseId: string, iteration: number): Promise<boolean> }` | yes |
| `PhaseExitCheck` (port) | new | `{ issues(input: { change: Change; phase: FlowPhase; iteration: number }): Promise<readonly ExitIssue[]> }` | yes |
| `StatusSignalSource` (port) | new | `{ signals(projectId): Promise<ReadonlyMap<ChangeId, readonly StatusReason[]>> }` (codes limited to the five signal codes) | yes |
| `MainSessions` (port) | new | `{ open(req: { projectId; changeId; generation: number }): Async<SessionId, "unavailable">; replace(req: { changeId; from: SessionId; generation: number }): Async<SessionId, "unavailable">; interrupt(s: SessionId): Async<void, "unavailable">; close(s: SessionId): Promise<void> }` | yes |
| `InputSink` (port) | new | `{ enqueue(req: { projectId; sessionId: SessionId; key: string; text: string }): Async<void, "invalid-input"> }`; the web adapter calls `InputQueue.enqueue({ projectId, sessionId, class: "instruction", text, idempotencyKey: key })` and maps `{ input, added }` to `void` | yes |
| `StuckRequests` (port) | new | `{ raise(req: { changeId; iterations: number; reason: string }): Promise<RequestId>; answer(req: { changeId; id: RequestId }): Promise<"allowing" \| "not-allowing" \| "pending"> }` (a request of another change answers `not-allowing`) | yes |
| `ChangeRepository` | new | plain API bound to an executor, no transaction of its own (pattern of `reposFor` in `@livespec/projects`): `ChangeRepositoryFactory = (db: Kysely<ChangesTables>) => ChangeRepository`; `ChangeRepository = { get(id): Promise<Change \| undefined>; byProject(projectId): Promise<readonly Change[]>; byIds(ids): Promise<readonly Change[]>; byKey(projectId, key: string): Promise<Change \| undefined>; names(projectId): Promise<ReadonlySet<string>>; insert(change, key?): Promise<void>; save(change, expectedVersion): Promise<boolean>; appendSteps(steps: readonly TimelineStep[]): Promise<void>; timeline(changeId): Promise<readonly TimelineStep[]>; stepsOfKind(projectId, kind: StepKind): Promise<readonly TimelineStep[]>; bumpBoard(projectId): Promise<number>; board(projectId): Promise<number> }`; `insert` rejects on a duplicate name or key; the in-memory factory ignores `db` and shares one state; `sqliteChangeRepositories` is the SQLite factory | no |
| `ChangesService` | new | `{ create(input: unknown, actor: Actor); appendContext(id, note: string, actor); start(id, actor); ensureMainSession(id); replaceMainSession(id, actor); pause(id, actor); resume(id, actor); interrupt(id, actor); abandon(id, actor); recordMerge(id, sha: string); setPriority(id, p: Priority, actor); setDependencies(id, ids: readonly ChangeId[], actor); nextPhase(id, actor); returnToPhase(id, input: { phaseId: string; reason: string; stuckRequestId?: RequestId }, actor) }` each `Async<Change \| ReturnOutcome, ChangeErrorCode>` where `ReturnOutcome = { kind: "moved"; change } \| { kind: "stuck-raised"; requestId: RequestId }`; reads `get(id)`, `listChanges(projectId): Promise<readonly ChangeRow[]>`, `timeline(id)`, `boardVersion(projectId): Promise<number>`, `slotOrder(projectId): Promise<readonly ChangeId[]>`, `scopeOf(id): Async<ScopeState, "change-not-found">` | yes |
| `ChangeRow` | new | `Change` fields minus `context` plus `status: DerivedStatus` | yes |
| `ChangesServiceDeps` | new | `{ db: Kysely<OutboxTables & ChangesTables>; repos: ChangeRepositoryFactory; flows: PackFlows; projects: ProjectRules; deltas: SpecDeltas; gates: GateStatus; exitChecks: readonly PhaseExitCheck[]; signals: readonly StatusSignalSource[]; sessions: MainSessions; inputs: InputSink; stuck: StuckRequests; clock; ids; bus; logger; tracer }` | no |
| `decideCreate` / `startableRefusal` (domain) | new | `decideCreate(input: NewChange, id, ctx: { taken; dependencies: readonly Change[]; followUp?: Change }, f) => Decision` (dependency/follow-up refusals, name allocation, `created` step, `change.created`); `startableRefusal(change, actor) => Decision \| undefined` (actor/stage refusals of Start, run before any port call). Added in Task 5: the plan had no domain decision for create, and Start must refuse before the pin port is asked | no |
| `createChangeHolderSource` | new | `(repo: ChangeRepository) => { holders(projectId): Promise<readonly { kind: "change"; id: string; title: string }[]> }`, given `repos(db)` (reads outside any unit) | yes |
| `describeHolderSourceContract` (packs testing) | modified | adds an optional third argument `opts?: { kinds?: readonly ("change" \| "shaping")[] }` (default both); the "added holders are returned" test holds and expects only holders of the given kinds | yes |
| `changesMigrations` | new | `ModuleMigrations` module `changes`, migration `202612190000_changes_create_tables`: `change(id pk, project_id, name, created_at int, priority, follow_up_of null, shaping_id null, context json, state json, version int, idempotency_key null; unique(project_id, name); unique(project_id, idempotency_key))`, `change_dependency(change_id, depends_on; pk both)`, `change_step(change_id, seq int, kind, at int, actor, phase_id null, phase_kind null, iteration null, reason null, detail null; pk(change_id, seq))`, `change_board(project_id pk, version int)` | no |
| `ChangesToken` (web) | new | `token<ChangesService>("Changes")` | no |
| `AppAdapters` (web) | modified | adds optional `mainSessions?`, `gateStatus?`, `phaseExitChecks?`, `statusSignals?`, `stuckRequests?` | no |
| `AppDatabase` (web) | modified | `& ChangesTables` | no |

---

## Task 1: Catalog events — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`; modify any module whose exhaustive switch fails the typecheck (expected: none; `packages/usage/src/store/facts-projector.ts` has a `default`).

- [ ] **Step 1:** In `catalog.test.ts` change the expected type list to 37 entries with `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded` after `change.merged`; add test "Change lifecycle events" sampling each with the payload fields of the Contracts table (type-checks as `DomainEvent`).
- [ ] **Step 2:** `bun test packages/contracts` → FAIL.
- [ ] **Step 3:** Add the five payloads to `EventPayloads` and keys to `EVENT_TYPE_KEYS` (Contracts: `EventPayloads`).
- [ ] **Step 4:** `bun run typecheck && bun test packages/contracts` → PASS.
- [ ] **Step 5:** Commit `feat(contracts): add change lifecycle events to the catalog`.

## Task 2: Package scaffold and pure domain base — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

**Files:** Create `packages/changes/package.json`, `src/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts`, `src/domain/change.ts` (types of Contracts: `ContextPackage`…`TimelineStep`, `Actor`, `ChangeErrorCode`, `ExitIssue`, `StatusReason`, `DerivedStatus`, `ScopeState`, `RequestClass`, `ScopeOutcome`), `src/domain/validate-change.ts`, `src/domain/names.ts`, `src/domain/dependencies.ts`, `src/domain/slot-order.ts` and their `*.test.ts`; Create `tests/repo/changes-entries.test.ts`, `tests/repo/changes-guard.test.ts`.

**Interfaces — Produces:** `validateNewChange(input: unknown): Result<NewChange, InvalidChange>` with `NewChange = { projectId; base: string; priority: Priority; dependsOn: readonly ChangeId[]; followUpOf?; shapingId?; context: ContextPackage; key?: string }`; `allocateName(base: string, taken: ReadonlySet<string>): string`; `findCycle(changeId, dependsOn: readonly ChangeId[], graph: ReadonlyMap<ChangeId, readonly ChangeId[]>): readonly ChangeId[] | undefined` (cycle starting at `changeId`); `slotOrder(changes: readonly Change[]): readonly ChangeId[]`.

- [ ] **Step 1:** Copy `packages/sample` to `packages/changes`; name `@livespec/changes`, exports `.`, `./fakes`, `./testing`; dependencies `@livespec/contracts` and `@livespec/store` (`workspace:*`), `kysely` `0.29.9`; devDependencies `@livespec/packs` `workspace:*`; `bun install`.
- [ ] **Step 2:** Write `tests/repo/changes-entries.test.ts` (style of `packs-entries.test.ts`, plus: `dependencies` keys equal the three allowed; no file under `packages/changes/src` outside `*.test.ts` imports `@livespec/packs`) and `tests/repo/changes-guard.test.ts` (copy of `projects-guard.test.ts` with `SRC = "packages/changes/src/"`).
- [ ] **Step 3:** Write `names.test.ts`: `allocateName("add-login", {"add-login","add-login-2"})` → `"add-login-3"`; free base returned as is; a 41-char base taken → result ends `-2`, length ≤ 41, no `--`; base cut where `-<n>` grows (e.g. 40-char base with `-2`…`-9` taken → `-10` result ≤ 41).
- [ ] **Step 4:** Write `validate-change.test.ts`: `Add_Login` → issue at `name`; empty summary → issue at `context.summary`; unknown priority → `priority`; unknown field → its path; several problems all reported; defaults `priority: "normal"`, `dependsOn: []`, `notes: []`.
- [ ] **Step 5:** Write `dependencies.test.ts`: A→B, B→C, set C→[A] returns `[C, A, B]`; self `[A]` returns `[A]`; acyclic returns `undefined`. `slot-order.test.ts`: the spec's Slot order scenario (B, C, A; paused D excluded).
- [ ] **Step 6:** `bun test packages/changes tests/repo/changes-*` → FAIL.
- [ ] **Step 7:** Implement the types in `domain/change.ts` and the four functions; `allocateName` tries n = 2, 3, … and cuts the base from the end (dropping a trailing `-`) so `<base>-<n>` ≤ 41.
- [ ] **Step 8:** `bun run typecheck && bun test packages/changes tests/repo/changes-*` → PASS.
- [ ] **Step 9:** Commit `feat(changes): scaffold package with names, validation and dependency rules`.

## Task 3: Domain decisions — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2 (decisions emit the new catalog events)

**Files:** Create `packages/changes/src/domain/lifecycle.ts`, `domain/exit-issues.ts`, `domain/phase-moves.ts` (next phase, merge), `domain/return.ts`, `domain/status.ts`, `domain/scope.ts` and their `*.test.ts`.

**Interfaces — Consumes:** Task 2 types. **Produces:**
- `Decision = Result<{ change: Change; steps: readonly Omit<TimelineStep, "seq">[]; events: readonly DomainEvent[] }, DomainError<ChangeErrorCode>>`; a no-op returns `ok` with empty `steps` and `events`.
- `Facts = { now: Date; eventId: () => EventId; actor: Actor }`.
- `decideStart(change, input: { pin: PackPin; flow: Flow; dependencyBlock; unmerged: readonly ChangeId[] }, f: Facts)`, `decidePause`, `decideResume`, `decideInterrupt`, `decideAbandon`, `decideAppendContext(change, note, f)`, `decidePriority(change, p, f)`, `decideDependencies(change, ids, graph, f)`, `decideSessionOpened(change, s, f)`, `decideSessionReplaced(change, s, f)`.
- `ExitFacts = { hasDelta: boolean; gateApproved: boolean; escalated: boolean; planGate; dependencyBlock; unmerged: readonly ChangeId[]; checkIssues: readonly ExitIssue[]; waitRecorded: boolean }` (`waitRecorded`: a `dependency-wait` row exists for the current phase iteration, read by the service from the timeline); `exitIssues(change, flow, facts: ExitFacts): readonly ExitIssue[]` in `exit-issues.ts`.
- `MoveDecision = { kind: "moved"; change; steps; events } | { kind: "refused"; error: DomainError<"phase-incomplete">; steps; events }` (refused carries one `dependency-wait` step and its `change.step-recorded` event when a dependency issue is listed and `waitRecorded` is false; otherwise empty); `decideNextPhase(change, flow, facts, f): Result<MoveDecision, DomainError<ChangeErrorCode>>` and `decideMerge(change, flow, facts, sha, f)` of the same type, in `phase-moves.ts`.
- `decideReturn(change, flow, input: { phaseId; reason; stuck?: "allowing" | "not-allowing" | "pending"; stuckAlreadyRaised: boolean }, f): Result<{ kind: "moved"; change; steps; events } | { kind: "cap-reached"; iterations: number; steps; events }, DomainError<ChangeErrorCode>>` in `return.ts` (`cap-reached` carries the `stuck-raised` step and event only when `stuckAlreadyRaised` is false).
- `deriveStatus(change, ctx: { dependencies: ReadonlyMap<ChangeId, "open" | "merged" | "abandoned">; dependencyBlock; waitingForDeps: boolean; signals: readonly StatusReason[] }): DerivedStatus`.
- `scopeState(change, flow?: Flow): ScopeState`; `decideScope(state, cls: RequestClass): ScopeOutcome`.

- [ ] **Step 1:** Write `lifecycle.test.ts` for: Start refusals (`change-started`, `change-closed`, `actor-not-allowed`, `dependencies-not-merged` naming deps with `start`; allowed with `build`), Start result (pin, first phase iteration 1, `started` + `phase-entered` steps and events); pause/resume (no-op twice, `not-started`, `change-closed`); interrupt (`not-started`, `change-closed`, `no-main-session`, phase unchanged); abandon (not started or started; `change-closed`); context note (`change-started`, `change-closed`); priority (equal → no-op; closed refused); dependencies (equal → no-op; cycle → `dependency-cycle` with `details.cycle`; closed refused).
- [ ] **Step 2:** Write `phase-moves.test.ts` for: one-phase move with iteration numbering; `last-phase`; `change-paused`; no delta in `specify` skips gate but keeps check issues; delta + unapproved `human` gate → gate issue; `escalating` with `on-escalation` not escalated → no issue; with `always` → issue; **lists gate, findings and dependency issues together**; dependency rule (`build`: into/after first build phase; `start`: every move); merge needs ship kind (`not-in-ship-phase`) and ship exit issues; return validation (`invalid-return-target` for same/forward/unknown, `invalid-change` empty reason), iteration of re-entered phase, change-iteration counting only for `specify` after `leftPlan`, cap → `cap-reached`, `stuck: "allowing"` moves and resets count to 1, `pending`/`not-allowing` → `stuck-not-allowing`, `stuck` ignored within cap.
- [ ] **Step 3:** Write `status.test.ts` for every Status reasons / Derived status scenario (precedence; blocked beats paused; one-reason table; lower-status precedence; idle started → `running`/`in-progress`; abandoned dependency under `build` blocks; closed statuses; `main-session-missing`).
- [ ] **Step 4:** Write `scope.test.ts`: the 16-cell table literal from the spec; scope state along define → plan → build → return plan → return define (`define-approved`, `plan-approved`, `define-approved`, `before-define-approved`); not started → `before-define-approved`; closed → `closed`.
- [ ] **Step 5:** `bun test packages/changes/src/domain` → FAIL.
- [ ] **Step 6:** Implement the four modules; each decide function validates state first, then builds the new change (immutably), steps and events; `exitIssues` gathers all sources before returning.
- [ ] **Step 7:** `bun run typecheck && bun test packages/changes` → PASS.
- [ ] **Step 8:** Commit `feat(changes): add lifecycle, phase move, status and scope decisions`.

## Task 4: Persistence and fakes — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:** Create `packages/changes/src/store/schema.ts`, `store/migrations.ts`, `store/rows.ts`, `store/change-repository.ts`, `store/index.ts`, `store/repositories.test.ts`, `src/server/ports.ts`, `src/fakes/repository.ts`, `src/fakes/ports.ts`, `src/fakes/ports.test.ts`, `src/testing/repository-contract.ts`.

**Interfaces — Produces:** Contracts `changesMigrations`, `ChangesTables`, `ChangeRepository`, `ChangeRepositoryFactory`, `sqliteChangeRepositories` (factory), `inMemoryChangeRepositories()` (factory sharing one state), the nine port types, and fakes `FakePackFlows` (`setPin`, `setFlow`), `FakeProjectRules`, `FakeSpecDeltas`, `FakeGateStatus` (`approve(changeId, phaseId, iteration)`, `escalate(...)`), `FakeExitCheck` (`report(changeId, phaseId, issues)`), `FakeStatusSignals` (`set(projectId, changeId, reasons)`, `calls`), `FakeMainSessions` (`failNext()`, `opened`, `interrupts`, `closed`), `FakeInputSink` (keys idempotent, `inputs`), `FakeStuckRequests` (`raised`, `setAnswer(id, a)`), `InMemoryStuckRequests` (alias used as the production default).

- [ ] **Step 1:** Write `testing/repository-contract.ts` `describeChangeRepositoryContract(label, setup)` (CRUD only; transactions belong to the service): insert/get round trip (state JSON, dependencies, Dates); `byIds`; `names` includes closed changes; **unique index refuses a duplicate name** (insert rejects) and a duplicate key; `byKey`; `save` with a stale version returns `false`; `appendSteps` keeps seq order; `stepsOfKind`; `bumpBoard` starts at 1 from 0.
- [ ] **Step 2:** Write `store/repositories.test.ts` running the suite on `sqliteChangeRepositories` over `createTestStore({ modules: [storeMigrations, changesMigrations] })` and the in-memory one, plus "restart keeps the changes" (close, reopen, read back).
- [ ] **Step 3:** Write `fakes/ports.test.ts`: `FakeInputSink` same key twice → one input; `FakeMainSessions.failNext()` → `unavailable` once; `FakeMainSessions.open` same `(changeId, generation)` twice → same session; `FakeStuckRequests.raise` idempotent per `(changeId, iterations)`; `answer` for another change's request → `not-allowing`.
- [ ] **Step 4:** `bun test packages/changes/src/store packages/changes/src/fakes` → FAIL.
- [ ] **Step 5:** Implement migration (Contracts: `changesMigrations`), rows codec, both repositories, ports and fakes.
- [ ] **Step 6:** `bun run typecheck && bun test packages/changes` → PASS.
- [ ] **Step 7:** Commit `feat(changes): add changes store, repository contract and port fakes`.

## Task 5: Changes service — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 3, Task 4

**Files:** Modify `packages/packs/src/testing/holder-source-contract.ts` (Contracts: `describeHolderSourceContract` `kinds` option). Create `packages/changes/src/server/deps.ts`, `server/commands.ts` (create, context, priority, dependencies, pause, resume, interrupt, abandon), `server/start.ts` (start, ensureMainSession, replaceMainSession), `server/gather-exit-facts.ts`, `server/phases.ts` (nextPhase, merge, returnToPhase), `server/reads.ts` (get, listChanges, timeline, boardVersion, slotOrder, scopeOf), `server/run-command.ts`, `server/changes-service.ts`, `server/holder-source.ts`, `server/test-support.ts`, and tests `server/commands.test.ts`, `server/start.test.ts`, `server/phases.test.ts`, `server/reads.test.ts`, `server/holder-source.test.ts`.

**Interfaces — Consumes:** Task 3 decide functions, Task 4 repository and ports. **Produces:** Contracts `ChangesService`, `ChangesServiceDeps`, `createChangesService(deps)`, `createChangeHolderSource(repo)`, `ChangeRow`.

- [ ] **Step 1:** Write `test-support.ts`: builds deps over `createTestStore` with every fake, `ManualClock`, `SequentialIdGenerator`, `InMemoryEventBus`, a recording tracer.
- [ ] **Step 2:** Write `commands.test.ts`: every Creating a change scenario (+ `follow-up-not-found`, `follow-up-not-closed`, idempotent key, concurrent same base → distinct names); Context package scenarios; Pause/Resume; Interrupt; Abandon (name stays taken; dependent `dependency-abandoned`); Priority; Dependencies (cycle, self, unknown); **refusal table**: every refusal except a first dependency refusal leaves rows, board version and published events unchanged, including **gate-only refusal writes nothing**; a failing `MainSessions.open` logs through the `Logger` without the context summary text; rollback publishes nothing; traced refusal (`changes.nextPhase` with `error.code`).
- [ ] **Step 3:** Write `start.test.ts`: Start pins the current version; Only the user starts; dependency block `start`/`build`; session opened → `s-1` stored, one context Input with key `change:<id>:context` whose text holds summary, references and notes; failed open → `main-session-missing`, then `ensureMainSession` → stored, **ensureMainSession twice enqueues one Input**; `ensureMainSession` codes; replace → `s-2`, `session-replaced` row and event; `no-main-session`.
- [ ] **Step 4:** Write `phases.test.ts`: Moves exactly one phase; every missing condition listed; paused; last phase; fix without delta passes define in one call; delta needs gate; escalating with `on-escalation`/`always`; earlier-iteration approval does not count; exit-check finding blocks; a phase without a review passes; The flow decides where review happens; plan runs in parallel, build waits (`dependency-wait` row once, status clears after the dependency merges); return to any earlier phase; forward/same refused; cap raises Stuck (`stuck-raised`, row once, same id on repeat); allowing answer moves and resets; unanswered → `stuck-not-allowing`; started change keeps the flow of its pinned version (v2 `define, plan, build` vs v3 `define, build`); merge needs the Ship gate; merge satisfies dependents; merged change keeps its pin after a pack switch (switch simulated by `FakePackFlows.setPin`).
- [ ] **Step 5:** Write `reads.test.ts`: `listChanges` with 1 and 20 changes → same repository query count (count via a Kysely `log` hook) and exactly one call per signal source; every status scenario end to end; timeline repeated-phase row order; board version 0 → 4 scenario; slot order; `scopeOf`.
- [ ] **Step 6:** Add the `kinds` option to `describeHolderSourceContract` (the packs fake still runs with both kinds); write `holder-source.test.ts`: `describeHolderSourceContract("change holder source", setup, { kinds: ["change"] })` with `hold` inserting a started `Change` through the in-memory repository with the holder's id and name = `title ?? id` (the repository does not validate names); the source returns `{ kind: "change", id, title: name }`, so the contract's untitled holder in another project is never expected back; "Started changes hold the pack" scenario through the service.
- [ ] **Step 7:** `bun test packages/changes/src/server` → FAIL.
- [ ] **Step 8:** Implement `run-command.ts` with this order for every command: (1) read the change through `repos(db)` outside any unit; (2) gather facts through the ports (`gather-exit-facts.ts`: pin and flow, project rules, delta, gate approval and escalation for the current iteration, exit checks, dependency states, `waitRecorded`, Stuck answer and `stuckAlreadyRaised`) — never inside a unit, because the adapters use the same store connection; (3) `transact(db, clock, uow => …)` with `repos(uow.trx)`: reload, and when `version` differs from step 1 leave the unit and restart from step 1 (at most 3 times, then throw); decide; on ok/`moved` `save` + `appendSteps` (next seq) + `bumpBoard` when steps exist + `uow.recordEvent`; on `refused` with steps write only those steps, the bump and the event; (4) after commit `publishAfterCommit`, then post-commit port calls: on `cap-reached` call `StuckRequests.raise` (idempotent) and return `stuck-raised` with its id; after Start call `MainSessions.open(generation)`, then store the session in a second unit (`decideSessionOpened`: `session-opened` step, bump, `change.step-recorded`; on a version mismatch re-read and keep a session already stored), then enqueue the context Input; after abandon and merge call `MainSessions.close`; return the result or the refusal. A unit that still conflicts after 3 restarts throws `Error("change <id> kept changing")` (an infrastructure fault, not a domain code). Commands are wrapped in `traced(tracer, "changes.<name>", { "project.id", "change.id" })` with `error.code` on refusal; reads use `tracer.span` directly. Interrupt runs `decideInterrupt` on the step-1 read first (refusals return before any port call), then calls `MainSessions.interrupt`, then its unit with the version check; a port failure returns `session-unavailable` and writes nothing. `create` retries once on a unique-name conflict (defensive). Add test "a change saved between fact gathering and the unit gives a version conflict retry" (a fake port that saves the change while being asked).
- [ ] **Step 9:** Implement reads: `listChanges` loads `byProject`, dependency states (`byIds` of every dependency) and `stepsOfKind(projectId, "dependency-wait")` with one query each, then `Promise.all` over signal sources, then `deriveStatus` per change.
- [ ] **Step 10:** `bun run typecheck && bun test packages/changes` → PASS.
- [ ] **Step 11:** Commit `feat(changes): add the changes service, reads and holder source`.

## Task 6: Composition root — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 5

**Files:** Modify `apps/web/package.json` (dependency `@livespec/changes` `workspace:*`), `apps/web/src/lib/server/composition/compose.ts`, `wire.ts`, `tokens.ts` (`ChangesToken`, `AppDatabase & ChangesTables`); Create `apps/web/src/lib/server/composition/changes-adapters.ts` (port adapters and defaults); Modify `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`.

**Interfaces — Consumes:** `createChangesService`, `createChangeHolderSource`, `sqliteChangeRepositories`, `changesMigrations`. **Produces:** `ChangesToken`; `AppAdapters` additions (Contracts).

- [ ] **Step 1:** In `compose.test.ts` extend "Container from AppConfig" (the `changes` migrations applied, `ChangesToken` resolves) and add "Data directory from before the changes migrations" (style of the packs one: `change` table exists after build).
- [ ] **Step 2:** In `wire.test.ts` add "Started change holds the project's pack": create and start a change with fake main sessions, switch `workflowPack` → `pack-switch-refused` naming the change, and `packs.list(projectId).holders` names it; and "Start enqueues the context Input through the Input queue": after Start, `InputQueueToken.list({ sessionId })` holds one `instruction` Input with key `change:<id>:context`.
- [ ] **Step 3:** `bun test tests/web/composition` → FAIL.
- [ ] **Step 4:** Implement `changes-adapters.ts`: `PackFlows` over `PacksToken.resolvePin` and `packsRepo.version(id)` (`changeIterations = loops.change_iterations ?? 3`); `ProjectRules` over `ProjectsToken.get`; `SpecDeltas` over `DurableDocsToken.delta(id).length > 0`; `InputSink` over `InputQueueToken.enqueue({ projectId, sessionId, class: "instruction", text, idempotencyKey: key })` mapping `{ input, added }` to `ok(undefined)`; defaults: `unavailableMainSessions`, `noGateStatus` (false, false), `[]` exit checks and signals, `InMemoryStuckRequests`.
- [ ] **Step 5:** Add `changesMigrations` to the migration list in `compose.ts`; in `wire.ts` build `changeHolder = createChangeHolderSource(sqliteChangeRepositories(a.store))`, set `holderSources = [changeHolder, ...(a.holderSources ?? [])]`, bind `ChangesToken` with `createChangesService`.
- [ ] **Step 6:** `bun run typecheck && bun test tests/web/composition` → PASS.
- [ ] **Step 7:** Commit `feat(web): bind the changes service and the change holder source`.

## Task 7: Design docs for other changes — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `scripts/design/briefs.ts`, `docs/design/workbench/04-change-briefs.md`, `docs/design/workbench/01-workflow.md`.

- [ ] **Step 1:** Copy the added lines of the issue bodies of #23, #24, #25 (read with `gh issue view <n> -R ttdua/livespec --json body`) into the matching `scope` and `acceptance` arrays of `briefs.ts` and the rendered sections of `04-change-briefs.md`, word for word.
- [ ] **Step 2:** In the `change-lifecycle` brief replace "Kinds: normal, `spec-init`, fix without spec change." with "No change kinds: the flow follows the pinned pack and recorded facts; `nextPhase` validates and moves one phase, `returnToPhase` returns to any earlier phase." (both files); in `01-workflow.md` §5 add a "Moving between phases" paragraph with the same rule and the findings-closing rule, and note in §5 that advisory reviewers' findings must still be closed; in the `spec-init` and `fix-without-spec-change` briefs (both files) add "Builds on a change created by `change-lifecycle` with a base name and a context package; there is no change kind."
- [ ] **Step 3:** `bun test tests/repo` → PASS (design link checks, if any).
- [ ] **Step 4:** Commit `docs(design): record change-lifecycle decisions and findings rules in briefs`.

## Task 8: Final gate — implements 8

**Covers:** 8.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6, Task 7

**Files:** any file a failure points to.

- [ ] **Step 1:** `bun run check` → all five steps pass; fix failures in the owning task's files and commit `chore: fix check findings`.

---

## Scenario → test

change-lifecycle:
- Entries resolve → `tests/repo/changes-entries.test.ts`
- Domain stays pure → `tests/repo/changes-guard.test.ts`
- A change without a spec delta and one with a delta share the flow → `server/phases.test.ts`
- A taken name gets the next suffix; A long base is cut to fit the suffix → `domain/names.test.ts`
- Names of another project do not count; An invalid base is refused → `server/commands.test.ts`
- New change is not started; Repeated idempotency key; Unknown dependency → `server/commands.test.ts`
- Note added before Start is delivered → `server/start.test.ts`; Amending a started change is refused → `domain/lifecycle.test.ts`
- Start pins the current pack version; Only the user starts a change; Dependencies block Start; Build block lets the change start → `server/start.test.ts`
- A later project pack switch does not change the pin; A started change keeps the flow of its pinned version → `server/phases.test.ts`
- Start opens the session and delivers the package; A failed session open is retried; New main session → `server/start.test.ts`
- Pause and resume; Pausing twice records once; Interrupt keeps the phase; Abandoned name stays taken; Dependent of an abandoned change → `server/commands.test.ts`
- Merge needs the Ship gate; Merge satisfies dependents → `server/phases.test.ts`
- Started changes hold the pack → `server/holder-source.test.ts`
- Moves exactly one phase; Every missing condition is listed; Paused change cannot move; Last phase → `server/phases.test.ts`
- A fix without a spec change passes define in one call; A delta requires the Define gate → `server/phases.test.ts`
- Escalating gate with on-escalation; planGate always requires the escalating gate; Approval of an earlier iteration does not count → `domain/phase-moves.test.ts`, `server/phases.test.ts`
- Open findings of any severity block the phase; A phase without a review passes → `server/phases.test.ts`
- The flow decides where review happens → `server/phases.test.ts`
- Plan runs in parallel, build waits → `server/phases.test.ts`
- Back to any earlier phase; Forward or same phase is refused → `server/phases.test.ts`
- The cap raises Stuck; An allowing answer moves past the cap; An unanswered Stuck request does not move → `server/phases.test.ts`
- Slot order → `domain/slot-order.test.ts`, `server/reads.test.ts`
- A dependency cycle is refused; Self dependency is a cycle → `domain/dependencies.test.ts`, `server/commands.test.ts`
- Signals and the change both give reasons; Precedence and every reason; Blocked beats paused; Each status from its reason; Precedence of the lower statuses; Idle started change; Abandoned dependency under build; Closed changes → `domain/status.test.ts`, `server/reads.test.ts`
- Every cell of the table; Scope state follows the phases left → `domain/scope.test.ts`
- Repeated phase is a new row → `server/reads.test.ts`
- One call, every status → `server/reads.test.ts`
- Every change event bumps the version → `server/reads.test.ts`
- Restart keeps the changes → `store/repositories.test.ts`; Rollback publishes nothing → `server/commands.test.ts`
- Refused command is traced → `server/commands.test.ts`

domain-contracts:
- Catalog is closed and complete; Change lifecycle events → `packages/contracts/src/events/catalog.test.ts`
- Other scenarios of "Domain event catalog" (unchanged) → existing `catalog.test.ts`

composition-root:
- Container from AppConfig (with `changes`); Data directory from before the changes migrations → `tests/web/composition/compose.test.ts`
- Started change holds the project's pack → `tests/web/composition/wire.test.ts`
- Other scenarios of "Composition root" (unchanged) → existing composition tests

workflow-packs:
- Fake passes the contract (Holder source port, wording only) → existing `packages/packs/src/fakes/holder-source.test.ts`
