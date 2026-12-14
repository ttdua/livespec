# Shaping Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`shaping`, `domain-contracts`, `workflow-packs`, `composition-root`) and `design.md`.

**Goal:** Add `@livespec/shapings`, the Shaping aggregate from sources to approved changes, with every command in one transaction (approval included: all or nothing), outbox forge effects, derived status, an app-wide active limit, a pinned pack and holder source, list reads, three catalog events and composition wiring with the first effects outbox dispatcher.

**Architecture:** A new package laid out like `packages/changes`: pure `domain/` (types, validation, decide functions), `store/` (`shapings` migrations, Kysely repository), `server/` (service running each command in exactly one `transact` unit, publishing after commit, ports in `server/ports.ts`, forge effect handlers, holder source), plus `fakes/` and `testing/`. Every module owned by another change is a port; ports that write (`ChangeCreator`, `ShapingReviews`) take the Shapings unit, so their writes share its transaction. `@livespec/changes` gains in-unit create/append/stage functions for that. `apps/web` composition adapts packs, changes, app settings and the project forge.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite` through `@livespec/store`, `bun test`.

## Global Constraints

- Bun only; exact versions; code, docs and commits in English; TDD (failing test first).
- `@livespec/shapings` runtime dependencies: only `@livespec/contracts`, `@livespec/store`, `kysely` (`0.29.9`); `@livespec/packs` only as a devDependency used by tests; never `@livespec/changes`, `@livespec/projects`, `@livespec/mcp`, `@livespec/di`.
- `domain/` is pure: imports only `@livespec/contracts` and relative paths; no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`.
- Migration names `<YYYYMMDDHHmm>_shapings_<description>`, module `shapings`, later than `202612200000` (use `202612210000_shapings_create_tables`).
- Base names: `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 41 characters.
- Idempotency keys: change `shaping:<id>:<round>:<index>`; review `shaping:<id>:review:<round>`; effects `shaping:<id>:label:<issue>:<label>`, `shaping:<id>:comment:<issue>`, `shaping:<id>:issue:<change id>`.
- Effect kinds: `shaping.issue-label`, `shaping.issue-comment`, `shaping.change-issue`. Label prefix `livespec:`, colour `LIVESPEC_LABEL_COLOR = "5319e7"`. Comment marker: `planEffects` ends the planned body with the line `<!-- livespec:<effect key> -->`; the handler skips an issue with a comment containing it (the forge adapter's own author marker is a separate leading line).
- Actor passed by the composition adapters to `ChangesService.create` / `appendContext`: `"user"` (the approval is the user's decision).
- Atomicity: one `transact` unit per command; writes into other modules only through the unit; forge only through outbox effects; events recorded on the unit and published after commit (changes' events first). No step state survives a refused command.
- No casts. The service is generic over the database: `createShapingsService<DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>)` with `dbOf: (db: Kysely<DB>) => Kysely<ShapingsDb>` for reads outside a unit and `unitOf: (unit: UnitOfWork<DB, DomainEvent>) => ShapingUnit` inside one; the app and the tests write `(x) => x` for both (verified with `tsc`: the generic body only touches Shapings tables through `dbOf(deps.db)` and `unitOf(u).trx`, and the app's unit is accepted where `ShapingUnit` or the changes unit is expected). The changes in-unit functions are non-generic (`ChangeUnit`).
- Board and version bumps: once per unit and project, whatever the number of writes; the changes board is bumped at the first change row of the unit, the Shapings version as the unit's last write.
- Refusal order for review decisions: `shaping-not-found`, `actor-not-allowed`, `shaping-closed`, `not-in-review`.
- `open` order: validate → key lookup (return the stored Shaping) → pin → unit (key lookup again, count, insert).
- Spans `shapings.<command>` with `project.id`, `shaping.id`, `error.code`; logs never carry brief, finding or source text.
- Follow `coding-standards` and `ddd-standards`; small files by responsibility (one decide module per command family).
- Gate per task: `bun run typecheck && bun test <paths of the task>`; final task: `bun run check`.

## Review Focus

- A refused or failing approval must leave no change, note, effect or event behind, so a later decline or request-changes is clean → Task 5 tests "a refused creation leaves nothing" (fake refuses creation 2 of 3; creator fake, outbox and bus empty) and "decline after a refused approval creates nothing"; Task 6 repeats it against the real changes service (failure after the changes were inserted).
- A thrown error in the middle of any command must roll back writes made through in-unit ports too → Task 5 test "in-unit writes roll back with the Shaping" and the "every command writes in one transaction" table (failing-write plugin).
- A forge effect run twice (at-least-once delivery, recovery after a crash) must not create a second issue or comment → Task 5 handler tests with marker and label checks, plus the dispatcher-with-recovery test.
- Concurrent opens at the limit must not exceed it, and a decline must activate the next queued Shaping in the same commit → Task 5 tests "two opens at limit 1 in parallel give one active, one queued" and "activation rolls back with its decline".
- A refused command must not bump the Shapings version or publish → Task 5 refusal table test asserts version and bus unchanged for each refusal code.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads` (contracts) | modified | adds `"shaping.activated": { shapingId: ShapingId }`, `"shaping.declined": { shapingId: ShapingId }`, `"shaping.step-recorded": { shapingId: ShapingId; step: ShapingStepEvent }`; `ShapingStepEvent` = `"sources-added" \| "related-issues-recorded" \| "findings-recorded" \| "brief-submitted" \| "changes-requested"`; the 3 keys follow `shaping.approved` in `EVENT_TYPE_KEYS` (41 types) | yes |
| `ShapingSource` | new | `{ kind: "issue"; number: number; version: string; title: string } \| { kind: "message"; messageId: string; version: string } \| { kind: "reference"; ref: string; version: string }`; stored rows add `seq: number; addedAt: Date` | yes |
| `RelatedIssue` | new | `{ number: number; title: string; state: "open" \| "closed"; reason: string }` | yes |
| `Evidence` | new | `{ kind: "file"; path: string; line: number } \| { kind: "command"; command: string; output: string } \| { kind: "link"; url: string }` | yes |
| `Finding` | new | `{ seq: number; claim: string; status: "confirmed" \| "refuted" \| "unclear"; evidence: readonly Evidence[]; round: number; recordedAt: Date }` | yes |
| `ProposedChange` | new | `{ base: string; intent: string; scope: string; outOfScope: string; affected: readonly string[]; constraints: readonly string[]; openQuestions: readonly string[]; priority: Priority; dependsOn: readonly ({ proposed: number } \| { change: ChangeId })[]; tags: readonly string[]; covers: readonly number[] }` | yes |
| `Amendment` | new | `{ changeId: ChangeId; note: string; covers: readonly number[] }` | yes |
| `Brief` | new | `{ decisions: readonly string[]; changes: readonly ProposedChange[]; amendments: readonly Amendment[]; noChangeReason?: string }` | yes |
| `ShapingPin` | new | `{ packId: string; versionId: string; number: number }` | yes |
| `ShapingStage` | new | `{ stage: "queued" } \| { stage: "active"; activatedAt: Date; review?: { requestId: RequestId } } \| { stage: "approved"; activatedAt: Date; closedAt: Date; outcome: ShapingOutcome } \| { stage: "declined"; activatedAt?: Date; closedAt: Date; reason: string }` | yes |
| `ShapingOutcome` | new | `{ created: readonly { id: ChangeId; name: string; index: number }[]; amended: readonly { id: ChangeId; name: string }[]; noChangeReason?: string }` | yes |
| `Shaping` | new | `{ id: ShapingId; projectId: ProjectId; title: string; openedAt: Date; updatedAt: Date; pin: ShapingPin; round: number; brief?: Brief; state: ShapingStage; version: number }` | yes |
| `ShapingStatus` | new | `"queued" \| "investigating" \| "discussing" \| "waiting-for-you" \| "approved" \| "declined"` | yes |
| `Actor` (shapings) | new | `"user" \| "agent" \| "application"` | yes |
| `ShapingStepKind` | new | `"opened" \| "activated" \| "sources-added" \| "related-issues-recorded" \| "findings-recorded" \| "brief-submitted" \| "changes-requested" \| "approved" \| "declined"` | yes |
| `ShapingStep` | new | `{ shapingId: ShapingId; seq: number; kind: ShapingStepKind; at: Date; actor: Actor; round: number; detail?: string }`; `detail`: `brief-submitted` request id, `changes-requested` note, `declined` reason, `*-recorded`/`sources-added` the count | yes |
| `ShapingErrorCode` | new | `"invalid-shaping" \| "invalid-brief" \| "shaping-not-found" \| "shaping-queued" \| "shaping-closed" \| "brief-in-review" \| "not-in-review" \| "actor-not-allowed" \| "review-unavailable" \| "amend-not-allowed" \| "change-refused" \| "project-not-found" \| "pack-not-installed"`; `invalid-*` carry `details.issues: readonly { path: string; message: string }[]`; `amend-not-allowed` `details.changeId`; `change-refused` `details: { step: string; code: string }` (`create:<index>` or `amend:<change id>`) | yes |
| `OpenShaping` (input) | new | `{ projectId: ProjectId; title: string; sources: readonly ShapingSource[]; key?: string }` (validated from `unknown`) | yes |
| `PackPins` (port) | new | `{ pin(projectId): Async<ShapingPin, "project-not-found" \| "pack-not-installed"> }` | yes |
| `ShapingLimit` (port) | new | `{ max(): Promise<number> }` | yes |
| `ShapingUnit` | new | `UnitOfWork<ShapingsDb, DomainEvent>` | yes |
| `ShapingReviews<U>` (port, in-unit) | new | `{ open(unit: U, req: { projectId; shapingId; round: number; key: string }): Async<RequestId, "unavailable"> }` | yes |
| `ShapingSignals` (port) | new | `{ pending(projectId): Promise<ReadonlySet<ShapingId>> }` | yes |
| `ChangeCreator<U>` (port, in-unit) | new | `{ stages(unit: U, projectId, ids: readonly ChangeId[]): Promise<ReadonlyMap<ChangeId, { name: string; stage: "not-started" \| "started" \| "closed" } \| "missing">>; create(unit, req: { projectId; base: string; priority: Priority; dependsOn: readonly ChangeId[]; shapingId: ShapingId; context: { summary: string; references: readonly string[] }; key: string }): Async<{ id: ChangeId; name: string }, string>; appendNote(unit, changeId, note: string): Async<void, string> }`; events go to `unit.recordEvent` | yes |
| `ShapingForge` (port) | new | `{ forProject(projectId): Async<{ forge: ForgePort; repo: RepoRef }, string> }` | yes |
| `ShapingRepository` | new | `get(id)`, `byKey(projectId, key)`, `byProject(projectId)`, `countActive()`, `queuedOldestFirst(limit)`, `insert(shaping, sources, key?)`, `save(shaping, expectedVersion): Promise<boolean>`, `addSources(rows)`, `sources(id)`, `sourcesOf(ids)`, `putRelated(id, rows)`, `related(id)`, `relatedCounts(ids)`, `addFindings(rows)`, `findings(id)`, `findingCounts(ids)`, `appendSteps(rows)`, `timeline(id)`, `bumpVersion(projectId): Promise<number>`, `version(projectId)`; factory `(db: Kysely<ShapingsDb>) => ShapingRepository` | yes |
| `ShapingsService` | new | `open(input: unknown, actor) → Async<Shaping>`; `addSources(id, sources: unknown, actor)`; `recordRelatedIssues(id, issues: unknown, actor)`; `recordFindings(id, findings: unknown, actor)`; `submitBrief(id, brief: unknown, actor)`; `requestChanges(id, note: string, actor)`; `approve(id, actor) → Async<Shaping>`; `decline(id, reason: string, actor)`; `activateQueued() → Promise<readonly ShapingId[]>`; `get(id) → Async<ShapingDetail, "shaping-not-found">`; `listShapings(projectId) → Promise<readonly ShapingRow[]>`; `timeline(id) → Promise<readonly ShapingStep[]>`; `shapingsVersion(projectId) → Promise<number>`; every command error is `DomainError<ShapingErrorCode>` | yes |
| `ShapingDetail` | new | `Shaping & { sources: readonly ShapingSource[] (latest version per source); related: readonly RelatedIssue[]; findings: readonly Finding[]; status: ShapingStatus }` | yes |
| `ShapingRow` | new | `Omit<Shaping, "brief"> & { status: ShapingStatus; sources: readonly ShapingSource[]; relatedCount: number; findingCounts: { confirmed: number; refuted: number; unclear: number } }` | yes |
| `createShapingsService<DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>): ShapingsService` | new | factory | yes |
| `ShapingRepositoryFactory` / `ShapingsDb` | new | `(db: Kysely<ShapingsDb>) => ShapingRepository` (fed through `dbOf` / `unitOf`) / `OutboxTables & ShapingsTables` | yes |
| `inMemoryShapingRepositories()` | new | returns `() => ShapingRepository` (one shared in-memory state, the executor ignored), as `inMemoryChangeRepositories()` | yes |
| `describeShapingRepositoryContract(label, setup)` | new | `setup: () => Promise<{ repo: ShapingRepository; close(): Promise<void> }>` | yes |
| `NewFinding` / `NewStep` / `Decision` / `Facts` | new | `Omit<Finding, "seq" \| "round" \| "recordedAt">` / `Omit<ShapingStep, "seq" \| "shapingId">` / `Result<{ shaping: Shaping; steps: readonly NewStep[]; events: readonly DomainEvent[] }, DomainError<ShapingErrorCode>>` / `{ now: Date; eventId: () => EventId; actor: Actor }` (every decide function takes `f: Facts`) | no |
| `PlannedEffect` / `ShapingEffectKind` / `LIVESPEC_LABEL_COLOR` / payload types | new | `{ kind: ShapingEffectKind; key: string; payload: IssueLabelPayload \| IssueCommentPayload \| ChangeIssuePayload }` (domain types in `domain/effects.ts`, re-exported; mapped to `uow.enqueueEffect` in the service; payload guards `isIssueLabelPayload` etc. there too) / `"shaping.issue-label" \| "shaping.issue-comment" \| "shaping.change-issue"` / `"5319e7"` | yes |
| `InvalidShaping` / `InvalidBrief` | new | `DomainError<"invalid-shaping">` / `DomainError<"invalid-brief">` with `details.issues` | yes |
| Fakes | new | `FakePackPins` (`set(projectId, pin \| code)`), `FakeShapingLimit` (`set(n)`), `FakeShapingReviews` (`fail(on: boolean)`, `opened(db)` reads `shapingfake_review`), `FakeShapingSignals` (`set(projectId, ids)`, `calls`), `FakeChangeCreator` (`seed(db, { projectId, id, name, stage })`, `refuseOn(n: number, code: string)`, `changes(db)`, `notes(db)`; writes through the unit to tables `shapingfake_change` and `shapingfake_note`; records a `change.created` event on the unit) and `shapingFakesMigrations` (module `shapingfakes`, migration `202612210001_shapingfakes_create_tables`, tables `shapingfake_change`, `shapingfake_note`, `shapingfake_review`; exported from `fakes` with `ShapingFakeTables`); the fakes are typed for `UnitOfWork<ShapingsDb & ShapingFakeTables, DomainEvent>`, `FakeShapingForge` (`set(projectId, { forge, repo })`) | yes |
| `ShapingsServiceDeps<DB>` | new | `{ db: Kysely<DB>; dbOf: (db: Kysely<DB>) => Kysely<ShapingsDb>; repos: ShapingRepositoryFactory; pins: PackPins; limit: ShapingLimit; unitOf: (unit: UnitOfWork<DB, DomainEvent>) => ShapingUnit; reviews: ShapingReviews<UnitOfWork<DB, DomainEvent>>; signals: ShapingSignals; changes: ChangeCreator<UnitOfWork<DB, DomainEvent>>; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer }` | yes |
| `shapingEffectHandlers(forge: ShapingForge)` | new | returns `Readonly<Record<"shaping.issue-label" \| "shaping.issue-comment" \| "shaping.change-issue", EffectHandler>>`; payloads `IssueLabelPayload = { projectId; issue: number; label: string }`, `IssueCommentPayload = { projectId; issue: number; body: string }` (body ends with the marker line; the handler builds the marker from `effect.idempotencyKey` and checks `getIssue().comments`), `ChangeIssuePayload = { projectId; label: string; title: string; body: string }` | yes |
| `describeHolderSourceContract` data (packs testing) | modified | the held shaping gains `title: "Shape y"` | no |
| `createShapingHolderSource(repo)` | new | returns `{ holders(projectId): Promise<readonly { kind: "shaping"; id: string; title: string }[]> }` | yes |
| `shapingsMigrations` / `ShapingsTables` / `sqliteShapingRepositories` | new | `ModuleMigrations` (module `shapings`); Kysely table interfaces for the 6 tables of design D2; repository factory | yes |
| `AppAdapters` (apps/web) | modified | adds optional `shapingReviews?: ShapingReviews<UnitOfWork<AppDatabase, DomainEvent>>`, `shapingSignals?: ShapingSignals` (the dispatcher uses the existing `scheduler`) | no |
| `ChangeUnit` (changes) | existing, now exported | `UnitOfWork<OutboxTables & ChangesTables, DomainEvent>` | yes |
| `createInUnit` (changes) | new | `(deps: ChangesServiceDeps, unit: ChangeUnit, input: unknown, actor: Actor) => Promise<ChangeResult<Change>>`; same validation, naming, key and `created` row; board bumped at most once per unit and project; records `change.created` on the unit; throws `InsertConflict` on a unique-index conflict | yes |
| `InsertConflict` (changes) | moved, exported | `class InsertConflict extends Error` (from `commands.ts` to `in-unit.ts`) | yes |
| `appendContextInUnit` (changes) | new | `(deps, unit, id: ChangeId, note: string, actor: Actor) => Promise<ChangeResult<Change>>`; same rules as `appendContext` | yes |
| `stagesInUnit` (changes) | new | `(deps, unit, projectId, ids: readonly ChangeId[]) => Promise<ReadonlyMap<ChangeId, { name: string; stage: "not-started" \| "started" \| "closed" } \| "missing">>` | yes |
| Apply deviations (internal) | modified | `decideOpen` ctx gains `queued: boolean` (open is active only when nothing is queued); `validateSources` and `validateRelated` validators added (inputs of `addSources` / `recordRelatedIssues`); extra type exports `NewChangeRequest`, `ChangeStageOf`, `FakeDb`, `FakeUnit`; `failOn` exported from `@livespec/shapings/testing` (shared by package and composition tests); `latestSources` exported from `domain/context.ts` (reused by the in-memory repository); `bindShapings` in `apps/web/.../wire-shapings.ts` keeps `wire.ts` small | no |
| `ShapingsToken`, `EffectDispatcherToken` (apps/web) | new | `token<ShapingsService>("Shapings")`, `token<EffectDispatcher>("EffectDispatcher")` | no |

---

## Task 1: Shaping event types in the domain catalog — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`, `packages/usage/src/store/facts-projector.ts`

**Interfaces:** Produces `EventPayloads` additions (Contracts).

- [ ] **Step 1:** In `catalog.test.ts`, add the three types to the type-checked `samples` record and the exhaustive `describeType` switch, change `toBe(38)` to `toBe(41)`, update "lists the 38 types…" to 41 with `shaping.activated`, `shaping.declined`, `shaping.step-recorded` after `shaping.approved`; add test "Shaping lifecycle events" sampling the three events (`shapingId`; `step: "findings-recorded"`) as `DomainEvent`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/events` → FAIL.
- [ ] **Step 3:** Add the payloads and keys in `catalog.ts`; add the three cases next to `shaping.opened` in `facts-projector.ts` (no-op).
- [ ] **Step 4:** Run `bun run typecheck && bun test packages/contracts packages/usage` → PASS.
- [ ] **Step 5:** Commit `feat(contracts): add Shaping lifecycle events`.

---

## Task 2: Change writes inside a caller's transaction — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/changes/src/server/in-unit.ts`, `packages/changes/src/server/in-unit.test.ts`
- Modify: `packages/changes/src/server/commands.ts` (`create`, `appendContext` delegate; `InsertConflict` moves out), `packages/changes/src/server/run-command.ts` (`recordSteps` bumps the board once per unit and project), `packages/changes/src/index.ts` (export the three functions, `ChangeUnit`, `InsertConflict`)

**Interfaces:**
- Produces: `createInUnit`, `appendContextInUnit`, `stagesInUnit`, `ChangeUnit`, `InsertConflict` (Contracts).
- Consumes: existing `decideCreate`, `decideAppendContext`, `validateNewChange`, `recordSteps`, `unitRepo`, `factsOf`.

- [ ] **Step 1:** Write `in-unit.test.ts` on a test store with `changesMigrations` plus a caller table (`create table caller_t (id text)` in a test migration set `callertest`): "created change rolls back with the caller" (unit creates `rate-limit`, inserts into `caller_t`, throws → no change, board 0, bus empty), "committed change publishes through the caller" (commit, `publishAfterCommit(bus, events)` → one `change.created`), "same rules as the service" (`Add_Login` → `invalid-change` at `name`; `appendContextInUnit` on a started change → `change-started`; nothing written), repeated key in one unit returns the same change, "several writes in one unit bump the board once" (two creates and one append in one unit → board +1), `stagesInUnit` returns names, stages and `missing` for another project's id; run → FAIL.
- [ ] **Step 2:** Implement `in-unit.ts` with non-generic `unit: ChangeUnit`: move `InsertConflict` and the body of `insertNew` (key lookup, names, decide, insert, `recordSteps`) into `createInUnit`, reading the dependencies and follow-up through `unitRepo(deps, unit)`; `appendContextInUnit` loads through the unit repo, decides, saves (version check) and records steps; `stagesInUnit` reads `byIds`. No `transact`, no publish. In `recordSteps`, bump the board only the first time per unit and project: keep a module-level `WeakMap<ChangeUnit, Set<ProjectId>>` keyed by the unit object.
- [ ] **Step 3:** Make `commands.create` call `transact` + `createInUnit` (keeping the single `InsertConflict` retry) and `appendContext` call `transact` + `appendContextInUnit`, publishing after commit.
- [ ] **Step 4:** Run `bun run typecheck && bun test packages/changes tests/repo/changes-*` → PASS (existing tests unchanged).
- [ ] **Step 5:** Commit `feat(changes): create and amend changes inside a caller's transaction`.

---

## Task 3: Package scaffold, domain types and validation — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/shapings/package.json`, `packages/shapings/src/index.ts`, `packages/shapings/src/fakes/index.ts`, `packages/shapings/src/testing/index.ts`
- Create: `packages/shapings/src/domain/shaping.ts` (types), `validate-open.ts`, `validate-findings.ts`, `validate-brief.ts`, `names.ts`, `open.ts`, `review.ts` (submit, request changes, decline), `records.ts` (sources, related, findings), `approval.ts` (order, finalise, effects plan), `context.ts` (context package text), `status.ts`, `activation.ts`, with a `*.test.ts` beside each
- Create: `tests/repo/shapings-entries.test.ts`, `tests/repo/shapings-guard.test.ts`
- Modify: root `package.json` (devDependency `@livespec/shapings: workspace:*`, as `@livespec/changes`), `bun.lock` (via `bun install`)

**Interfaces:**
- Produces: types in Contracts (`Shaping`, `Brief`, `ShapingStep`, …); `validateOpen(raw: unknown): Result<OpenShaping, InvalidShaping>`; `validateFindings(raw: unknown): Result<readonly NewFinding[], InvalidShaping>`; `validateBrief(raw: unknown, ctx: { coverable: ReadonlySet<number> }): Result<Brief, InvalidBrief>`; decide functions returning `Decision`, each taking `f: Facts` last: `decideOpen(input, ctx: { id; pin; activeCount; limit }, f)`, `decideAddSources(shaping, stored, sources, f)`, `decideRecordRelated(shaping, issues, f)`, `decideRecordFindings(shaping, findings, f)`, `decideSubmitBrief(shaping, brief, requestId, f)`, `decideRequestChanges(shaping, note, f)`, `decideDecline(shaping, reason, f)`, `decideApproved(shaping, outcome, f)`, `decideActivate(shaping, f)`; `approvalOrder(changes: readonly ProposedChange[]): readonly number[]`; `planEffects(shaping, sources: readonly ShapingSource[], outcome: ShapingOutcome): readonly PlannedEffect[]` (covers read from `shaping.brief`; no `@livespec/store` type in the domain); `contextOf(shaping, index, sources, findings): { summary: string; references: readonly string[] }`; `deriveShapingStatus(shaping, facts: { findings: number; pending: boolean }): ShapingStatus`; `checkReviewDecision(shaping, actor, op: "approve" | "request-changes" | "decline")` applying the refusal order.

- [ ] **Step 1:** Write `tests/repo/shapings-entries.test.ts` first (it fails: the package does not exist), then copy `packages/sample` to `packages/shapings`, set name, exports (`.`, `./fakes`, `./testing`), dependencies `@livespec/contracts`, `@livespec/store` (`workspace:*`), `kysely` `0.29.9`, devDependency `@livespec/packs`; `bun install`.
- [ ] **Step 2:** Complete the entries test (three entries import; dependencies exactly the three; no non-test file imports `@livespec/packs`, `@livespec/changes`, `@livespec/projects`, `@livespec/mcp`, `@livespec/di`) and write `tests/repo/shapings-guard.test.ts` (copy of `changes-guard.test.ts` for `packages/shapings/src/domain/`); run → entries PASS after step 1, guard PASS on empty domain.
- [ ] **Step 3:** Tests for validation: "invalid input lists every issue" (`title`, `sources`), source versions non-empty, "a finding without evidence is refused" (`findings.1.evidence`), brief cases "missing no-change reason" (`noChangeReason`), "cover outside the sources" (`changes.0.covers.0`), "proposed dependency cycle" (`changes.0.dependsOn`), "invalid base name" (`changes.0.base`, `Add_Login`; 42-character base), duplicate bases, empty amendment note; run → FAIL.
- [ ] **Step 4:** Implement `names.ts` (pattern, 41) and the three validators.
- [ ] **Step 5:** Tests for decisions: open active vs queued (`activated` row and event only when active), version dedup of sources ("a new version of an issue is kept", "same source twice records once" → no steps), related replace by number, findings get the current round, submit refused in `queued` / review / closed with the right codes, request changes increments round and clears review, refusal order table for approve/request-changes/decline, decline from active-in-review, activation, `approvalOrder` topological with ties by index, `planEffects` for: covered created change, comment body ending with `<!-- livespec:shaping:<id>:comment:<issue> -->`, amendment label with existing name, uncovered created change → one `shaping.change-issue`, comment per source issue naming covering changes or all, no-change reason comment, message-only no-change → `[]`, uncovered related issue → nothing; `contextOf` contains intent, decisions, finding claims and `issue#12@v1`; `deriveShapingStatus` for the seven cases of "Each status from its facts"; run → FAIL.
- [ ] **Step 6:** Implement the decide modules (pure; time, ids and pin passed in).
- [ ] **Step 7:** Run `bun run typecheck && bun test packages/shapings tests/repo/shapings-*` → PASS.
- [ ] **Step 8:** Commit `feat(shapings): add the Shaping domain and validation`.

---

## Task 4: Persistence: migrations, SQLite and in-memory repositories — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Create: `packages/shapings/src/store/schema.ts`, `migrations.ts`, `rows.ts`, `shaping-repository.ts`, `index.ts`, `repositories.test.ts`
- Create: `packages/shapings/src/server/ports.ts` (repository types only in this task), `packages/shapings/src/fakes/repository.ts`, `packages/shapings/src/testing/repository-contract.ts`
- Modify: `packages/shapings/src/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts`

**Interfaces:**
- Consumes: domain types from Task 3.
- Produces: `ShapingRepository`, `ShapingRepositoryFactory`, `shapingsMigrations`, `ShapingsTables`, `ShapingsDb = OutboxTables & ShapingsTables`, `sqliteShapingRepositories`, `inMemoryShapingRepositories()`, `describeShapingRepositoryContract(name, make)`.

- [ ] **Step 1:** Write `describeShapingRepositoryContract`: insert/get round trip (pin, stage variants, brief JSON), `byKey`, unique key per project, optimistic `save` returns false on a stale version, sources keep every version and `sourcesOf` returns the latest per source, related replace, findings and counts by status, timeline order, `bumpVersion` from 0, `countActive` app-wide, `queuedOldestFirst`; run against the in-memory and SQLite factories in `repositories.test.ts` → FAIL.
- [ ] **Step 2:** Implement `202612210000_shapings_create_tables` (tables of design D2, unique `(project_id, idempotency_key)`, primary keys `(shaping_id, seq)`), the SQLite repository with one query per table for the batch reads (`where shaping_id in (…)`), and the in-memory repository.
- [ ] **Step 3:** Add a repository round trip on a file store (close, reopen, read back equal, `version(projectId)` kept); the spec scenario "Restart keeps the Shaping" through a new service is in Task 5.
- [ ] **Step 4:** Run `bun run typecheck && bun test packages/shapings/src/store` → PASS.
- [ ] **Step 5:** Commit `feat(shapings): store Shapings in SQLite and memory`.

---

## Task 5: Shapings service: commands, approval, effects and reads — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Very Hard
**Blocked by:** Task 4

**Files:**
- Modify: `packages/shapings/src/server/ports.ts`
- Create: `packages/shapings/src/server/deps.ts`, `run-command.ts` (load, decide, save in `transact`, steps, version bump, publish after commit, retry on stale version, max 3), `commands.ts` (open, addSources, recordRelatedIssues, recordFindings, submitBrief, requestChanges, decline, activateQueued), `approve.ts`, `reads.ts`, `shapings-service.ts` (spans), `effect-handlers.ts`, `holder-source.ts`, `test-support.ts`, and tests `commands.test.ts`, `approve.test.ts`, `effect-handlers.test.ts`, `reads.test.ts`, `holder-source.test.ts`
- Create: `packages/shapings/src/fakes/ports.ts`, `fakes/migrations.ts` (`shapingFakesMigrations`), `ports.test.ts`
- Modify: `packages/shapings/src/index.ts`, `src/fakes/index.ts`, `packages/packs/src/testing/holder-source-contract.ts` (held shaping gains `title: "Shape y"`)

**Interfaces:**
- Consumes: Task 3 decide functions, Task 4 repository.
- Produces: `createShapingsService<DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>): ShapingsService`; `shapingEffectHandlers(forge: ShapingForge)`; `createShapingHolderSource(repo)`; fakes `FakePackPins`, `FakeShapingLimit`, `FakeShapingReviews`, `FakeShapingSignals`, `FakeChangeCreator` (in-unit over `shapingfake_*` tables: `refuseOn(n, code)`, `seed(db, { projectId, id, name, stage })`, name allocation `<base>`, `<base>-2`… per project, idempotent by key, records `change.created` on the unit), `FakeShapingReviews` (in-unit, idempotent by key), `FakeShapingForge` (over `InMemoryForge`).

- [ ] **Step 1:** `test-support.ts` builds `createTestStore<ShapingsDb & ShapingFakeTables>({ modules: [shapingsMigrations, shapingFakesMigrations] })` (the store adds its own migrations) and a service with `dbOf: (x) => x`, `unitOf: (x) => x`. Fake tests: "change creator fake is idempotent per key", name suffix, `refuseOn`; reviews fake idempotent per key; "in-unit writes roll back with the Shaping" (a `transact` unit that creates a change and opens a review through the fakes, then throws → both tables empty, no event); run → FAIL; implement `fakes/ports.ts` and `fakes/migrations.ts` → PASS.
- [ ] **Step 2:** Command tests on a test store (`createTestStore` with `shapingsMigrations`): "open from issues", "open from a routed message", "repeated idempotency key", pin failures store nothing, "a later pack switch does not change the pin", "the third Shaping is queued", "two opens at limit 1 in parallel give one active, one queued", "declining frees a place" (same commit; `shaping.declined` then `shaping.activated`), "activation rolls back with its decline" (same plugin), "activation in another project" (each project version +1), "a new Shaping does not overtake a queued one", "blank decline reason", "blank change-request note", "late review answer after decline", "lowering the limit keeps active Shapings", "raising the limit activates queued Shapings", sources, related issues, findings, "unknown Shaping", "brief opens the review", "unavailable review stores nothing" (no brief, no request row), "request changes starts a new round", "findings are refused during review", "an agent cannot approve", "decline ends the Shaping", "decline during review", "refusals keep the version", refusal table (version and bus unchanged), "rows in order", "rollback publishes nothing", "every command writes in one transaction" (the service gets `db: ts.db.withPlugin(failOn("shaping_board"))`, a `KyselyPlugin` whose `transformQuery` throws on an update or insert of `shaping_board`; the version bump is always each command's last write, so all earlier writes of the unit, outbox and fake tables included, must roll back; each command gets a fixture where it writes, `activateQueued` with a queued Shaping and a free place; assert they are unchanged and the bus is empty), "refused command is traced"; run → FAIL.
- [ ] **Step 3:** Implement ports, deps, `run-command.ts`, `commands.ts`, `shapings-service.ts`. `open` resolves the pin and reads `limit.max()` before the unit and counts active inside it. `run-command` reloads and retries when `save` finds a stale version, at most 3 times, then throws (a programming error, not a refusal). `appendSteps` numbers rows after the Shaping's last `seq` inside the unit. Activation is a unit-level helper `activateInUnit(repo, limit, f): Promise<{ events; projects: ReadonlySet<ProjectId> }>` that recounts `countActive()` inside the unit and activates oldest first (open time, then id); `decline` and `approve` call it before their version bump, `activateQueued` runs it in one unit; the command then bumps the version once per project in the union of its own project and the returned set, as its last write. Every decide call gets `Facts` from `factsOf(deps, actor)` (event ids from `deps.ids`). `open` looks the key up again inside the unit. `submitBrief` calls `reviews.open(unit, …)` inside the unit and throws a typed rollback on `unavailable`. Add "restart keeps the Shaping" (close and reopen the file store, new service, read back Shaping, pin, sources, findings, brief, timeline and version).
- [ ] **Step 4:** Approval tests: "approval creates every proposed change with its dependencies", "final names come from the changes service" (`rate-limit-2`), "amending a started change is refused" (creator holds nothing new), "approval with an activation bumps once", "unknown existing dependency is refused" (issue at `changes.0.dependsOn.0`), "a refused creation leaves nothing" (`refuseOn(1, "invalid-change")`; result `change-refused` with step `create:1`; creator tables, outbox and bus empty; Shaping in review), "decline after a refused approval creates nothing", "request changes after a refused approval" (round + 1, no change), "amendment of a not-started change", "context package carries the brief", "a whole Shaping before approval leaves the forge untouched" (outbox empty, forge fake no writes), "declined Shaping writes nothing", "no-change outcome comments the reason", "covered related issue and amendment", "message-only Shaping with no change"; run → FAIL.
- [ ] **Step 5:** Implement `approve.ts` per design D6: one unit with reload, `stages`, ordered `create`, `appendNote`, `decideApproved`, `uow.enqueueEffect` for each `planEffects` entry, `activateInUnit`, version bump; a port refusal throws `ApprovalRefused` (caught outside `transact` and returned as `change-refused`); an `InsertConflict` from the changes module propagates as an error (it means a concurrent writer outside the unit, a defect); after commit publish the unit's events in recording order (changes' events are recorded first).
- [ ] **Step 6:** Effect handler tests with `InMemoryForge`: label handler ensures label (`LIVESPEC_LABEL_COLOR`) then adds it; comment handler posts the planned body and "skips an existing comment" containing `<!-- livespec:<idempotency key> -->`; change-issue handler creates a labelled issue and "skips when an open issue already has the label"; forge error makes the handler throw; a malformed payload fails the handler (guard per kind); then "a change without a related issue gets exactly one new issue" through `createEffectDispatcher` on the test store with `runDue`, `recover` (after marking effects running) and `runDue` again; run → FAIL; implement `effect-handlers.ts` → PASS.
- [ ] **Step 7:** Reads and holder tests: "one call, every status" (count queries with a Kysely plugin as in `packages/changes/src/server/reads.test.ts`; signals fake call count 1), "each status from its facts", `get` detail, `timeline`, "an open Shaping holds the pack", and `describeHolderSourceContract` from `@livespec/packs/testing` against the Shaping holder source (harness `hold` inserts an active Shaping through the repository with `idOf("shaping", holder.id)` and title `holder.title`, as `packages/changes/src/server/holder-source.test.ts` does; first update the contract data, and re-run `bun test packages/packs packages/changes` for the existing sources); run → FAIL; implement `reads.ts`, `holder-source.ts` → PASS.
- [ ] **Step 8:** Run `bun run typecheck && bun test packages/shapings` → PASS.
- [ ] **Step 9:** Commit `feat(shapings): add the Shapings service with atomic commands and forge effects`.

---

## Task 6: Composition root wiring — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 2, Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/shapings-adapters.ts` (`packPinsOf(packs)`, `changeCreatorOf(changesDeps: ChangesServiceDeps)` over `createInUnit` / `appendContextInUnit` / `stagesInUnit`, `shapingLimitOf(appSettings)`, `shapingForgeOf(projectForge)`, `statelessShapingReviews` (request id `idOf("request", key)`: deterministic and idempotent, nothing to roll back), `noShapingSignals`)
- Modify: `apps/web/src/lib/server/composition/wire.ts` (extract the changes service deps into a `changesDepsOf(r)` helper shared by `ChangesToken` and the change creator), `tokens.ts` (`AppDatabase` gains `ShapingsTables`; two tokens), `compose.ts`, `apps/web/package.json` (`@livespec/shapings: workspace:*`)
- Test: `tests/web/composition/wire.test.ts` (also add `shapingsMigrations` to `MODULES`), `tests/web/composition/compose.test.ts`, `tests/web/support/sessions.ts` (add `shapingsMigrations` to its module list)

**Interfaces:**
- Consumes: `createShapingsService`, `shapingEffectHandlers`, `createShapingHolderSource`, `sqliteShapingRepositories`, `shapingsMigrations`; `createInUnit`, `appendContextInUnit`, `stagesInUnit` (Task 2); `PacksService.resolvePin`; `AppSettingsService.get` (`limits.shapingSessions`); `ProjectForge.forProject`; `createEffectDispatcher`.
- Produces: `ShapingsToken`, `EffectDispatcherToken`.

- [ ] **Step 1:** Tests in `wire.test.ts` (`describe("wireApp shapings")`, setup like `wireApp changes`, with `projectForge: fakeProjectForge({ [projectId]: { forge, repo } })` over `InMemoryForge`): "open Shaping holds the project's pack" (`pack-switch-refused` naming the Shaping id), "approved Shaping reaches the forge through the outbox" (issue #1 created in the fake; open from #1, brief covering #1, approve as `user`; `listChanges` shows the change with `shapingId`; `await EffectDispatcherToken.runDue()`; #1 has label `livespec:<name>` and one comment), "effects dispatcher stops on dispose" (stop before store close, as the retention sweep test), "failed forge effects are retried at the next start" (first container with `unavailableProjectForge`, run due effects three times past the backoff until `failed`; dispose; reopen the file with `openStore<AppDatabase>(ts.path)` for a second container with the forge fake; its start retries every `failed` effect; `runDue`; label and comment present), "settings change activates queued Shapings" (limit 1, two opens, raise to 2 via `AppSettingsToken.change`, second becomes active), "a failed approval leaves no change in the changes service" (`wireApp` with `store: ts.db.withPlugin(failOn("shaping_board"))`, the approval's last write, after both changes were inserted in the same unit; then `listChanges(projectId)` is empty, `boardVersion(projectId)` is unchanged, the outbox is empty and no `change.created` was published; then decline → still no change). In `compose.test.ts`: "data directory from before the shapings migrations" and the container test lists the `shapings` migrations and the two new tokens. Run → FAIL.
- [ ] **Step 2:** Implement the adapters (`changeCreatorOf` calls the in-unit functions with the Shapings unit, actor `"user"`, and maps `ChangeErrorCode` to its code string; `shapingForgeOf(a.projectForge ?? unavailableProjectForge)`), migrations entry, `ShapingsToken` binding, holder list `[change, shaping, ...adapters]`, `EffectDispatcherToken` singleton (`onFailed` logs `shaping effect failed` with kind and key, `onError` logs; disposal `stop()`), the `EffectDispatcherToken` binding subscribes its `wake` to `shaping.approved`, and the `ShapingsToken` binding subscribes `activateQueued` to `app.settings-changed`, each unsubscribed in its binding's dispose; the wire test drives effects with an explicit `runDue()` only; add and export `startEffects(scope)` from `apps/web/src/lib/server/composition/wire.ts` that reads the ids of `failed` effects from `store_effects`, calls `retryFailed(id)` for each, then `await dispatcher.start()`; in `composeApp` call `await startEffects(scope)` and `await activateQueued()` after `RetentionSweepToken.start()`; the failure-injection test passes `store: ts.db.withPlugin(...)` to `wireApp`.
- [ ] **Step 3:** Run `bun run typecheck && bun test tests/web/composition` → PASS.
- [ ] **Step 4:** Run `bun run check` → PASS (typecheck, lint, format, test, build).
- [ ] **Step 5:** Commit `feat(web): wire Shapings and the effects outbox dispatcher`.

---

## Scenario → test

**shaping**
- Entries resolve → `tests/repo/shapings-entries.test.ts`
- Domain stays pure → `tests/repo/shapings-guard.test.ts`
- Unknown Shaping → `packages/shapings/src/server/commands.test.ts` "unknown Shaping"
- Blank decline reason → `commands.test.ts`
- Blank change-request note → `commands.test.ts`
- Change creator fake is idempotent per key → `packages/shapings/src/fakes/ports.test.ts`
- In-unit writes roll back with the Shaping → `fakes/ports.test.ts`
- Open from issues → `commands.test.ts` "open from issues"
- Open from a routed message → `commands.test.ts` "open from a routed message"
- Invalid input lists every issue → `packages/shapings/src/domain/validate-open.test.ts`
- Repeated idempotency key → `commands.test.ts` "repeated idempotency key"
- A later pack switch does not change the pin → `commands.test.ts`
- The third Shaping is queued → `commands.test.ts`
- Lowering the limit keeps active Shapings → `commands.test.ts`
- Declining frees a place → `commands.test.ts`
- Activation rolls back with its decline → `commands.test.ts`
- Activation in another project → `commands.test.ts`
- Raising the limit activates queued Shapings → `commands.test.ts`
- A new version of an issue is kept → `commands.test.ts` and `domain/records.test.ts`
- Same source twice records once → `commands.test.ts`
- Related issues are kept apart from sources → `commands.test.ts`
- Findings with evidence → `commands.test.ts`
- A finding without evidence is refused → `domain/validate-findings.test.ts`
- Missing no-change reason → `domain/validate-brief.test.ts`
- Cover outside the sources → `domain/validate-brief.test.ts`
- Proposed dependency cycle → `domain/validate-brief.test.ts`
- Invalid base name → `domain/validate-brief.test.ts`
- Brief opens the review → `commands.test.ts`
- Unavailable review stores nothing → `commands.test.ts`
- Request changes starts a new round → `commands.test.ts`
- Findings are refused during review → `commands.test.ts`
- An agent cannot approve → `commands.test.ts`
- Approval creates every proposed change with its dependencies → `server/approve.test.ts`
- Final names come from the changes service → `approve.test.ts`
- Amending a started change is refused → `approve.test.ts`
- Amendment of a not-started change → `approve.test.ts`
- Context package carries the brief → `approve.test.ts` and `domain/context.test.ts`
- Unknown existing dependency is refused → `approve.test.ts`
- A refused creation leaves nothing → `approve.test.ts`; real changes service in `tests/web/composition/wire.test.ts`
- Decline after a refused approval creates nothing → `approve.test.ts`
- Request changes after a refused approval → `approve.test.ts`
- A whole Shaping before approval leaves the forge untouched → `approve.test.ts`
- A change without a related issue gets exactly one new issue → `server/effect-handlers.test.ts` (dispatcher with recovery)
- Covered related issue and amendment → `approve.test.ts` and `domain/approval.test.ts`
- Message-only Shaping with no change → `approve.test.ts`
- Declined Shaping writes nothing → `approve.test.ts`
- No-change outcome comments the reason → `approve.test.ts`
- Decline ends the Shaping → `commands.test.ts`
- Decline during review → `commands.test.ts`
- Late review answer after decline → `commands.test.ts`
- Each status from its facts → `domain/status.test.ts` and `server/reads.test.ts`
- An open Shaping holds the pack → `server/holder-source.test.ts`
- One call, every status → `reads.test.ts`
- Approval with an activation bumps once → `approve.test.ts`
- A new Shaping does not overtake a queued one → `commands.test.ts`
- Refusals keep the version → `commands.test.ts`
- Rows in order → `commands.test.ts`
- Restart keeps the Shaping → `commands.test.ts` "restart keeps the Shaping" (repository round trip also in `store/repositories.test.ts`)
- Rollback publishes nothing → `commands.test.ts`
- Every command writes in one transaction → `commands.test.ts` and `approve.test.ts`
- Refused command is traced → `commands.test.ts`

**change-lifecycle**
- Created change rolls back with the caller → `packages/changes/src/server/in-unit.test.ts`
- Committed change publishes through the caller → `in-unit.test.ts`
- Several writes in one unit bump the board once → `in-unit.test.ts`
- Same rules as the service → `in-unit.test.ts`

**domain-contracts**
- Catalog is closed and complete; Payloads carry their subjects; Shaping lifecycle events (and the unchanged scenarios) → `packages/contracts/src/events/catalog.test.ts`

**workflow-packs**
- Fake passes the contract → existing `packages/packs` contract run (data gains a shaping title); the Shaping source run is in `holder-source.test.ts`

**composition-root**
- Existing scenarios → existing tests in `tests/web/composition/wire.test.ts` and `compose.test.ts`, with "Container from AppConfig" extended for `shapings` and the new tokens
- Data directory from before the shapings migrations → `compose.test.ts`
- Open Shaping holds the project's pack → `wire.test.ts` "wireApp shapings"
- Approved Shaping reaches the forge through the outbox → `wire.test.ts`
- (Review Focus) A failed approval leaves no change in the changes service → `wire.test.ts`
- Failed forge effects are retried at the next start → `wire.test.ts`
- Effects dispatcher stops on dispose → `wire.test.ts`
