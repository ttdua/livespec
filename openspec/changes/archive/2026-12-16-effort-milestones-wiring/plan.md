# Effort Milestones Wiring Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Phase entries, gate decisions and Stuck/scope answers reach the main (or Shaping) session through `SessionPool.enqueue` with their milestone trigger, so the pool re-decides effort.

**Architecture:** The producing domains plan the trigger next to the Input they already send (`requests` in the domain, `changes` in its server layer after commit, design D1–D5). `changes` gets the rendered phase entry through a new `PhaseEntries` port so it keeps its dependency limit. The composition adapters send Inputs with a trigger through the pool and keep trigger-less ones on the Input queue (D6); a new `phaseEntriesOf` adapter renders the phase entry from the pinned pack (D7).

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely/SQLite, `@livespec/prompts` `renderPhaseEntry`, `@livespec/session-pool`.

## Global Constraints

- `@livespec/changes` runtime deps stay `@livespec/contracts`, `@livespec/store`, `kysely` only; `@livespec/requests` stays within its five; neither imports `@livespec/di`, `@livespec/session-pool` or `@livespec/prompts`.
- Domain modules stay pure (no clock, ids, Bun, process); the repository guard tests must keep passing.
- Logs carry ids and codes only, never Input or phase entry text.
- A post-commit render/enqueue failure never changes the command result.
- Exact versions, no new dependency, no migration. Use `#lib` imports in `apps/web`. TDD: failing test first.
- Gate: `bun run check` passes.

## Review Focus

- A change moved while its main session was missing → `ensureMainSession` sends the current phase (with `phase`), never the stale first one (Task 2, "Retry after the change moved delivers the current phase").
- The same phase entry or gate answer enqueued twice (retry, double click) → one Input, one trigger, one effort request (Task 2 "Repeated entry is enqueued once", Task 3 "Repeated phase entry asks once").
- A milestone for a session the pool does not know → logged, command succeeds (Task 3 "Pool refusal is the port's failure").
- A pack phase whose `main` skills name a skill missing from the version → skipped, not a render failure (Task 3, `phaseEntriesOf` test "unknown skill names are skipped", mirroring `createPackSkills`).
- A folder pack with no `owner/repo` → `local/<pack name>` so `renderPhaseEntry` accepts it (Task 3, `phaseEntriesOf` test "folder pack").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PlannedInput` (`packages/requests/src/domain/decision.ts`) | modified | `Readonly<{ class: "answer" \| "instruction"; key: string; text: string; trigger?: RequestTrigger }>` | yes (package root) |
| `RequestTrigger` (`packages/requests/src/domain/decision.ts`) | new | `Readonly<{ kind: "gate" \| "answer"; id: string }>` | yes |
| `requestTrigger` (`packages/requests/src/domain/milestone.ts`) | new | `(r: Request, round: number, outcome: "answered" \| "changes-requested") => RequestTrigger \| undefined`; gate kinds → `gate` for both outcomes; `stuck`/`scope-decision` → `answer` only when `answered`; everything else → `undefined` | no |
| `RequestInputs.enqueue` (`packages/requests/src/server/ports.ts`) | modified | `enqueue(req: { projectId; sessionId; class: "answer" \| "instruction"; key: string; text: string; trigger?: RequestTrigger }): Async<void, "invalid-input" \| "session-not-found">` | yes |
| `PhaseTrigger` (`packages/changes/src/server/ports.ts`) | new | `Readonly<{ kind: "phase"; id: string }>` | yes |
| `InputSink.enqueue` (`packages/changes/src/server/ports.ts`) | modified | `enqueue(req: { projectId; sessionId; key: string; text: string; trigger?: PhaseTrigger }): Async<void, "invalid-input" \| "session-not-found">` | yes |
| `PhaseEntries` (`packages/changes/src/server/ports.ts`) | new | `{ render(req: { change: Change; phase: PhasePosition; returnedFrom?: Readonly<{ phaseId: string; reason: string }> }): Async<string, "unavailable"> }` | yes |
| `ChangesServiceDeps.phaseEntries` | new field | `readonly phaseEntries: PhaseEntries` | yes |
| `phaseEntryKey` (`packages/changes/src/server/phase-entry.ts`) | new | `(id: ChangeId, phase: Pick<PhasePosition, "phaseId" \| "iteration">) => string` → `change:<id>:phase:<phaseId>:<iteration>` | no |
| `phaseTriggerOf` (`packages/changes/src/server/phase-entry.ts`) | new | `(key: string) => PhaseTrigger` → `{ kind: "phase", id: key }` | no |
| `deliverPhaseEntry` (`packages/changes/src/server/phase-entry.ts`) | new | `(deps: ChangesServiceDeps, change: Change, opts: { milestone: boolean; returnedFrom?: { phaseId: string; reason: string } }) => Promise<Result<void, DomainError<"unavailable" \| "no-main-session">>>`; `milestone` names whether the entry is an effort milestone; logs every failure | no |
| `FakePhaseEntries` (`@livespec/changes/fakes`) | new | `class implements PhaseEntries { calls: Parameters<PhaseEntries["render"]>[0][]; failNext(): void }`; text `phase:<phaseId>:<iteration>` | yes (fakes) |
| `FakeInputSink` | modified | records `trigger`; `failNext(): void` refuses the next enqueue with `invalid-input` | yes (fakes) |
| `inputSinkOf` (`composition/changes-adapters.ts`) | modified | `(queue: Pick<InputQueue, "enqueue">, pool: () => Pick<SessionPool, "enqueue">) => InputSink` | no |
| `requestInputsOf` (`composition/requests-adapters.ts`) | modified | `(queue: Pick<InputQueue, "enqueue">, pool: () => Pick<SessionPool, "enqueue">) => RequestInputs` | no |
| `phaseEntriesOf` (`composition/phase-entries.ts`) | new | `(d: { packs: Pick<PackRepository, "version" \| "findPack">; materialiser: Materialiser; codec: SkillCodec }) => PhaseEntries` | no |
| `packRepoOf` (`composition/phase-entries.ts`) | new | `(pack: PackRecord) => string` matching `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+# Effort Milestones Wiring Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Phase entries, gate decisions and Stuck/scope answers reach the main (or Shaping) session through `SessionPool.enqueue` with their milestone trigger, so the pool re-decides effort.

**Architecture:** The producing domains plan the trigger next to the Input they already send (`requests` in the domain, `changes` in its server layer after commit, design D1–D5). `changes` gets the rendered phase entry through a new `PhaseEntries` port so it keeps its dependency limit. The composition adapters send Inputs with a trigger through the pool and keep trigger-less ones on the Input queue (D6); a new `phaseEntriesOf` adapter renders the phase entry from the pinned pack (D7).

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely/SQLite, `@livespec/prompts` `renderPhaseEntry`, `@livespec/session-pool`.

## Global Constraints

- `@livespec/changes` runtime deps stay `@livespec/contracts`, `@livespec/store`, `kysely` only; `@livespec/requests` stays within its five; neither imports `@livespec/di`, `@livespec/session-pool` or `@livespec/prompts`.
- Domain modules stay pure (no clock, ids, Bun, process); the repository guard tests must keep passing.
- Logs carry ids and codes only, never Input or phase entry text.
- A post-commit render/enqueue failure never changes the command result.
- Exact versions, no new dependency, no migration. Use `#lib` imports in `apps/web`. TDD: failing test first.
- Gate: `bun run check` passes.

## Review Focus

- A change moved while its main session was missing → `ensureMainSession` sends the current phase (with `phase`), never the stale first one (Task 2, "Retry after the change moved delivers the current phase").
- The same phase entry or gate answer enqueued twice (retry, double click) → one Input, one trigger, one effort request (Task 2 "Repeated entry is enqueued once", Task 3 "Repeated phase entry asks once").
- A milestone for a session the pool does not know → logged, command succeeds (Task 3 "Pool refusal is the port's failure").
- A pack phase whose `main` skills name a skill missing from the version → skipped, not a render failure (Task 3, `phaseEntriesOf` test "unknown skill names are skipped", mirroring `createPackSkills`).
- A folder pack with no `owner/repo` → `local/<pack name>` so `renderPhaseEntry` accepts it (Task 3, `phaseEntriesOf` test "folder pack").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PlannedInput` (`packages/requests/src/domain/decision.ts`) | modified | `Readonly<{ class: "answer" \| "instruction"; key: string; text: string; trigger?: RequestTrigger }>` | yes (package root) |
| `RequestTrigger` (`packages/requests/src/domain/decision.ts`) | new | `Readonly<{ kind: "gate" \| "answer"; id: string }>` | yes |
| `requestTrigger` (`packages/requests/src/domain/milestone.ts`) | new | `(r: Request, round: number, outcome: "answered" \| "changes-requested") => RequestTrigger \| undefined`; gate kinds → `gate` for both outcomes; `stuck`/`scope-decision` → `answer` only when `answered`; everything else → `undefined` | no |
| `RequestInputs.enqueue` (`packages/requests/src/server/ports.ts`) | modified | `enqueue(req: { projectId; sessionId; class: "answer" \| "instruction"; key: string; text: string; trigger?: RequestTrigger }): Async<void, "invalid-input" \| "session-not-found">` | yes |
| `PhaseTrigger` (`packages/changes/src/server/ports.ts`) | new | `Readonly<{ kind: "phase"; id: string }>` | yes |
| `InputSink.enqueue` (`packages/changes/src/server/ports.ts`) | modified | `enqueue(req: { projectId; sessionId; key: string; text: string; trigger?: PhaseTrigger }): Async<void, "invalid-input" \| "session-not-found">` | yes |
| `PhaseEntries` (`packages/changes/src/server/ports.ts`) | new | `{ render(req: { change: Change; phase: PhasePosition; returnedFrom?: Readonly<{ phaseId: string; reason: string }> }): Async<string, "unavailable"> }` | yes |
| `ChangesServiceDeps.phaseEntries` | new field | `readonly phaseEntries: PhaseEntries` | yes |
| `phaseEntryKey` (`packages/changes/src/server/phase-entry.ts`) | new | `(id: ChangeId, phase: Pick<PhasePosition, "phaseId" \| "iteration">) => string` → `change:<id>:phase:<phaseId>:<iteration>` | no |
| `phaseTriggerOf` (`packages/changes/src/server/phase-entry.ts`) | new | `(key: string) => PhaseTrigger` → `{ kind: "phase", id: key }` | no |
| `deliverPhaseEntry` (`packages/changes/src/server/phase-entry.ts`) | new | `(deps: ChangesServiceDeps, change: Change, opts: { milestone: boolean; returnedFrom?: { phaseId: string; reason: string } }) => Promise<Result<void, DomainError<"unavailable" \| "no-main-session">>>`; `milestone` names whether the entry is an effort milestone; logs every failure | no |
| `FakePhaseEntries` (`@livespec/changes/fakes`) | new | `class implements PhaseEntries { calls: Parameters<PhaseEntries["render"]>[0][]; failNext(): void }`; text `phase:<phaseId>:<iteration>` | yes (fakes) |
| `FakeInputSink` | modified | records `trigger`; `failNext(): void` refuses the next enqueue with `invalid-input` | yes (fakes) |
| `inputSinkOf` (`composition/changes-adapters.ts`) | modified | `(queue: Pick<InputQueue, "enqueue">, pool: () => Pick<SessionPool, "enqueue">) => InputSink` | no |
| `requestInputsOf` (`composition/requests-adapters.ts`) | modified | `(queue: Pick<InputQueue, "enqueue">, pool: () => Pick<SessionPool, "enqueue">) => RequestInputs` | no |
: bundled → `addyosmani/agent-skills`; git (https or ssh) → last two segments of the URL path split on `/` or `:`, `.git` stripped; otherwise or folder → `local/<pack name>`; every char outside `[A-Za-z0-9._-]` in a segment → `-` | no |
| `AppAdapters.phaseEntries` (`composition/wire.ts`) | new optional | `phaseEntries?: PhaseEntries` (test override; absent → `phaseEntriesOf`) | no |
| `createMaterialiser` lost-race rule (`packages/skills/src/adapters/materialiser.ts`) | modified (deviation, Task 3) | a rename failing with `EACCES` while `<root>/v/<hash>` exists is a lost race, like `EEXIST`/`ENOTEMPTY`. Reason: phase entries materialise several pack skills; on macOS a rename onto an already locked winner folder fails with `EACCES`, so the second skill of a hash failed. Covered by `materialiser.test.ts` "a rename onto a locked winner folder returns the existing path" | no |

---

## Task 1: Requests plan and send milestone triggers — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/requests/src/domain/milestone.ts`, `packages/requests/src/domain/milestone.test.ts`
- Modify: `packages/requests/src/domain/decision.ts`, `domain/answer.ts`, `domain/rounds.ts`, `domain/answer.test.ts`, `domain/rounds.test.ts`, `server/ports.ts`, `server/effects.ts`, `server/effects.test.ts`, `user/answers.test.ts`, `fakes/ports.ts`, `src/index.ts` (export `RequestTrigger`)

**Interfaces:** Produces `RequestTrigger`, `PlannedInput.trigger`, `RequestInputs.enqueue` with `trigger` (Contracts).

- [ ] **Step 1: Failing tests for `requestTrigger`** in `domain/milestone.test.ts`: for each of `define-gate`, `plan-gate`, `ship-gate`, `shaping-review` → `{ kind: "gate", id: "request:<id>:round:<round>" }` for both outcomes; `stuck`, `scope-decision` answered → `{ kind: "answer", id: "request:<id>:answer" }`; `question`, `amendment`, `new-dependency` → `undefined`; `stuck` with outcome `changes-requested` → `undefined`. Run `bun test packages/requests/src/domain/milestone.test.ts` → FAIL (module missing).
- [ ] **Step 2: Implement** `requestTrigger` (Contracts) with `isGateKind` from `domain/request.ts`; add `RequestTrigger` and `trigger?` to `PlannedInput`. Run → PASS.
- [ ] **Step 3: Failing domain tests** in `answer.test.ts` / `rounds.test.ts`: "Gate answer carries gate" (Define gate round 2 → `request:r-1:round:2`), "Request changes on a gate carries gate", "Stuck and scope answers carry answer", "Questions and discussion carry no trigger" (also assert the `decideDiscuss` Input has no `trigger`), "Each round of a gate is its own milestone" (Request changes round 1, revise, approve round 2 → two distinct ids). Run → FAIL.
- [ ] **Step 4: Set `trigger`** in `decideAnswer` and `decideRequestChanges` via `requestTrigger(r, r.round, …)`, spread only when defined. Run domain tests → PASS.
- [ ] **Step 5: Failing service tests** in `server/effects.test.ts`: "Application-raised request reaches the main session" now asserts the Input carries `trigger` `answer`; and in `packages/requests/src/user/answers.test.ts`: "Failed enqueue keeps the answer" (Ship gate, `h.inputs.failNext()`, command ok, one warning with `requestId` and `code`), "Shaping review answer carries gate" (asker `sh-1` receives `answer` with `gate`), and the existing "an application-raised Stuck answer reaches the main session" asserts `trigger` `answer`. Extend `RecordingRequestInputs` to keep `trigger`. Run → FAIL.
- [ ] **Step 6: Pass `trigger`** through `RequestInputs.enqueue` in `server/effects.ts` (spread when defined); widen the error union with `session-not-found`. Run `bun test packages/requests` → PASS.
- [ ] **Step 7: Commit** `feat(requests): plan gate and answer milestone triggers on request Inputs`

---

## Task 2: Changes send the phase entry Input — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/changes/src/server/phase-entry.ts`, `packages/changes/src/server/phase-entry.test.ts`
- Modify: `packages/changes/src/server/ports.ts`, `server/deps.ts`, `server/phases.ts`, `server/start.ts`, `server/phases.test.ts`, `server/start.test.ts`, `server/commands.test.ts` (line 162 counts Inputs after Start), `server/in-unit.test.ts` (builds `ChangesServiceDeps`), `server/test-support.ts`, `fakes/ports.ts`, `fakes/index.ts`, `fakes/ports.test.ts`, `tests/web/dev-fixture/board-seed.test.ts` (builds `ChangesServiceDeps`)
- Modify (deps field only, to keep compiling): `apps/web/src/lib/server/composition/wire.ts` (see Step 9)

**Interfaces:** Produces `PhaseEntries`, `PhaseTrigger`, `InputSink.enqueue` with `trigger`, `ChangesServiceDeps.phaseEntries`, `phaseEntryKey`, `deliverPhaseEntry`, `FakePhaseEntries` (Contracts).

- [ ] **Step 1: Ports and fakes.** Add `PhaseTrigger`, `PhaseEntries`, `trigger?` on `InputSink.enqueue` and widen its error to `"invalid-input" | "session-not-found"` (Contracts); `phaseEntries` on `ChangesServiceDeps`; `FakePhaseEntries` and `FakeInputSink.failNext`/`trigger` in `fakes/ports.ts`, exported from `fakes/index.ts`; wire `phaseEntries: new FakePhaseEntries()` in `server/test-support.ts` (expose as `h.phaseEntries`), `server/in-unit.test.ts` and `tests/web/dev-fixture/board-seed.test.ts`. Add a `fakes/ports.test.ts` case: `failNext` refuses once with `invalid-input`.
- [ ] **Step 2: Failing tests for `deliverPhaseEntry`** in `phase-entry.test.ts`: key `change:<id>:phase:build:1`; `milestone: true` → trigger `phaseTriggerOf(key)`, `false` → none; render `unavailable` → `err("unavailable")`, one warning with `changeId`, `projectId`, `code`, no Input; refused enqueue → same warning shape; no main session → `err("no-main-session")`, no render call, one warning; "Repeated entry is enqueued once" (deliver the same entry twice → `h.inputs.inputs` has one Input with that key). Run → FAIL.
- [ ] **Step 3: Implement** `phaseEntryKey`, `phaseTriggerOf` and `deliverPhaseEntry` in `server/phase-entry.ts` using `mainSessionOf`/`logPortFailure` from `port-effects.ts`; the position is `change.state.phase` (started only). Run → PASS.
- [ ] **Step 4: Failing phase tests** in `phases.test.ts`: "Next phase sends the phase entry with its milestone", "Return sends the phase entry with the return" (render call has `returnedFrom: { phaseId: "review", reason: "U3 needs a new unit" }`, key `…:plan:2`), "Stuck raised sends no phase entry", "Refused move sends nothing", "Merge sends no phase entry", "Failed render does not refuse the move", "Refused enqueue does not refuse the move", "Change without a main session". Run → FAIL.
- [ ] **Step 5: Call `deliverPhaseEntry`** after commit in `nextPhase` (on `ok`) and in `returnToPhase` when `afterReturn` gives `moved` (pass `returnedFrom` = phase id of `ran.before`, reason = `request.reason`), `milestone: true`; ignore its result. Do not touch `recordMerge`. Run → PASS.
- [ ] **Step 6: Failing Start tests** in `start.test.ts`: update "Start opens the session and delivers the package" (two Inputs in order, context then `change:<id>:phase:define:1`, no trigger on either); update "A failed session open is retried" (one context + one phase entry); "ensureMainSession twice enqueues one Input" → two Inputs total, unchanged on second call; `commands.test.ts:162` (context Input after Start) filters by key `change:<id>:context` instead of counting; add "A failed first phase entry is retried" (`h.phaseEntries.failNext()` on Start → one Input; after `ensureMainSession` two); add "Retry after the change moved delivers the current phase" (`h.sessions.failNext()`, Start, `nextPhase` to `plan`, `ensureMainSession` → Inputs are context and `…:phase:plan:1` with `phase` trigger, none for `define`). Run → FAIL.
- [ ] **Step 7: Implement** in `openAndDeliver` (`server/start.ts`) a parameter `atStart: boolean`: `start()` passes `true`; `ensureMainSession` passes `true` only when the timeline (`readRepo(deps).timeline(id)`) has exactly one `phase-entered` row and no `phase-returned` row, i.e. the change never moved, else `false`. After `deliverContext` succeeds, `deliverPhaseEntry(deps, current, { milestone: !atStart })`. Map its error to `unavailable()` so Start/`ensureMainSession` keep their current semantics. No flow read is added. A repeated `ensureMainSession` re-enqueues both Inputs with the same keys and trigger, which stores nothing new. Run `bun test packages/changes` → PASS.
- [ ] **Step 8: Repo guards.** Run `bun test tests/repo` → PASS (deps and domain purity unchanged).
- [ ] **Step 9: Keep the app compiling.** In `apps/web/src/lib/server/composition/wire.ts` add `AppAdapters.phaseEntries?: PhaseEntries` and set `phaseEntries: a.phaseEntries ?? unavailablePhaseEntries` in `changesDepsOf`, where `unavailablePhaseEntries` (same file, one line) always answers `unavailable`; Task 3 replaces it with `phaseEntriesOf`. Grep `packages tests apps` for `h.inputs.inputs` and `FakeInputSink` and fix any other count of Inputs after Start. Run `bun run typecheck` → PASS.
- [ ] **Step 10: Commit** `feat(changes): send the phase entry Input with its phase milestone`

---

## Task 3: Composition routes milestones through the session pool — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/server/composition/phase-entries.ts`, `tests/web/composition/phase-entries.test.ts`, `tests/web/composition/milestones.test.ts`
- Modify: `apps/web/src/lib/server/composition/changes-adapters.ts`, `requests-adapters.ts`, `wire.ts`, `wire-requests.ts`, `tests/web/composition/requests.test.ts`

**Interfaces:** Consumes `PhaseEntries`, `InputSink`, `RequestInputs` (Tasks 1–2). Produces `phaseEntriesOf`, the two-argument `inputSinkOf`/`requestInputsOf` (Contracts).

- [ ] **Step 1: Failing tests for `phaseEntriesOf`** in `phase-entries.test.ts` (`InMemoryPackRepository` from `@livespec/packs/fakes`, `createMaterialiser(tmp)`, `bunSkillCodec`): bundled pack `define` → text contains `<phase-entered`, `addyosmani/agent-skills:` and the absolute materialised path; git pack `https://example.test/acme/loop.git` → `acme/loop:`; ssh git pack `git@example.test:acme/loop.git` → `acme/loop:`; folder pack named `loop` → `local/loop:`; folder pack named `my pack` → `local/my-pack:`; `returnedFrom` → text contains `return-reason`; unknown version → `err("unavailable")`; unknown skill names are skipped. Run → FAIL.
- [ ] **Step 2: Implement `phaseEntriesOf`** (design D7): `packs.version(state.pin.versionId)`, `packs.findPack(version.packId)` and `packRepoOf` (Contracts), phase by `phase.phaseId`, `main` skills required then optional, `materialiser.ensure({ name, contentHash: contentHash(files, codec), files })`, `renderPhaseEntry({ phase, iteration, packRepo, role: "main", skills, returnedFrom })`; any render issue → `unavailable`. Run → PASS.
- [ ] **Step 3: Failing composition tests** in a new `tests/web/composition/milestones.test.ts` on the `tests/web/support/sessions.ts` world (`ScriptedAcpSessions`, a decider entry whose `systemOneTransport.fetch` counts calls and answers `500`, as in `sessions.test.ts` "Changed app setting reaches the next decision"):
  - "Phase entry reaches the pool as a milestone": start a change, idle the main session, `nextPhase` to `plan` (bundled pack, no delta) → `session_effort_triggers` has `phase` `change:<id>:phase:plan:1`, decider called once before the Input is delivered.
  - "Repeated phase entry asks once": build `inputSinkOf(app.resolve(InputQueueToken), () => app.resolve(SessionPoolToken))` and enqueue the same key and trigger twice for the main session → one Input, one trigger row, decider called once.
  - "Input without a trigger keeps the queue path": the context Input of the started change has no trigger row.
  - "Gate answer reaches the pool as a milestone": open a Define gate with `asker` = the main session, approve → trigger row `gate`.
  - "Stuck answer reaches the pool as a milestone": raise Stuck via the loop pack's cap (as in `requests.test.ts` "Iteration cap raises a stored Stuck request"), answer it → trigger row `answer` for the main session.
  - "Pool refusal is the port's failure": `requestInputsOf(queue, () => pool).enqueue` with a trigger for unknown session `s-x` → `err("session-not-found")`; through the requests service the answer succeeds.
  Run `bun test tests/web/composition/milestones.test.ts` → FAIL.
- [ ] **Step 4: Adapters.** `inputSinkOf(queue, pool)` and `requestInputsOf(queue, pool)`: with `trigger` → `pool().enqueue(sessionId, { projectId, class, text, idempotencyKey: key }, trigger)`; without → today's queue call. In `wire.ts` pass `() => r.resolve(SessionPoolToken)` and replace `unavailablePhaseEntries` with `a.phaseEntries ?? phaseEntriesOf({ packs: packsRepo, materialiser: createMaterialiser(a.skills.root), codec: bunSkillCodec })`; same pool getter in `wire-requests.ts`. Run milestones tests → PASS.
- [ ] **Step 5: Existing tests.** Tests that use `FakeMainSessions` ids the pool does not know (`tests/web/composition/requests.test.ts` and others under `tests/web`) now log `session-not-found` for milestone Inputs and still succeed, and every `nextPhase` now renders a real phase entry. Run `bun test tests/web` and fix only assertions that counted Inputs on the queue for milestone Inputs or asserted log output (assert via the pool or drop the count with a comment naming D6).
- [ ] **Step 6: Gate.** Run `bun run check` → all five steps pass.
- [ ] **Step 7: Commit** `feat(web): route phase, gate and answer milestones through the session pool`

---

## Scenario → test

**change-lifecycle**
- Next phase sends the phase entry with its milestone → `packages/changes/src/server/phases.test.ts` "Next phase sends the phase entry with its milestone"
- Return sends the phase entry with the return → `phases.test.ts` "Return sends the phase entry with the return"
- Stuck raised sends no phase entry → `phases.test.ts` "Stuck raised sends no phase entry"
- Refused move sends nothing → `phases.test.ts` "Refused move sends nothing"
- Merge sends no phase entry → `phases.test.ts` "Merge sends no phase entry"
- Failed render does not refuse the move → `phases.test.ts` "Failed render does not refuse the move"
- Refused enqueue does not refuse the move → `phases.test.ts` "Refused enqueue does not refuse the move"
- Change without a main session → `phases.test.ts` "Change without a main session"
- Repeated entry is enqueued once → `packages/changes/src/server/phase-entry.test.ts` "Repeated entry is enqueued once"
- Start opens the session and delivers the package → `packages/changes/src/server/start.test.ts` (updated)
- A failed session open is retried → `start.test.ts` (updated)
- A failed first phase entry is retried → `start.test.ts` "A failed first phase entry is retried"
- Retry after the change moved delivers the current phase → `start.test.ts` "Retry after the change moved delivers the current phase"
- New main session → `start.test.ts` existing "New main session" (unchanged)

**requests**
- Gate answer carries gate → `packages/requests/src/domain/answer.test.ts` "Gate answer carries gate"
- Request changes on a gate carries gate → `packages/requests/src/domain/rounds.test.ts` "Request changes on a gate carries gate"
- Each round of a gate is its own milestone → `rounds.test.ts` "Each round of a gate is its own milestone"
- Shaping review answer carries gate → `packages/requests/src/user/answers.test.ts` "Shaping review answer carries gate"
- Stuck and scope answers carry answer → `answer.test.ts` "Stuck and scope answers carry answer"
- Questions and discussion carry no trigger → `answer.test.ts` "Questions carry no trigger" + `packages/requests/src/domain/thread.test.ts` (`decideDiscuss` Input has no `trigger`) + `milestone.test.ts` "%s carries no trigger"
- Application-raised request reaches the main session → `packages/requests/src/user/answers.test.ts` "an application-raised Stuck answer reaches the main session" (asserts trigger `answer`)
- Failed enqueue keeps the answer → `packages/requests/src/user/answers.test.ts` "Failed enqueue keeps the answer"

**session-pool**
- Input reaches a running session at its next step → `tests/web/session-pool-acceptance.test.ts` (unchanged)
- Trigger is recorded with the Input → existing session-pool enqueue test (unchanged)
- Phase entry reaches the pool as a milestone → `tests/web/composition/milestones.test.ts`
- Repeated phase entry asks once → `milestones.test.ts`
- Input without a trigger keeps the queue path → `milestones.test.ts`
- Pool refusal is the port's failure → `milestones.test.ts`
- Gate answer reaches the pool as a milestone → `milestones.test.ts`
- Stuck answer reaches the pool as a milestone → `milestones.test.ts`
