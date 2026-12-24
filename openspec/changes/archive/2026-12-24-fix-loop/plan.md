# Fix Loop Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The application dispatches implementers, reviewers and verifiers, and drives a failing unit through five rounds to green or a Stuck request.

**Architecture:** A new package `@livespec/fix-loop` holds pure rules, its own SQLite tables and a driver that performs the next step of each stored build. It reaches units, reviews, sessions, git and docs through ports bound in the composition root. Small additions to the decider rules, `GitPort`, reviews, units and the session pool give it what it needs.

**Tech Stack:** TypeScript, Bun, Kysely on SQLite, valibot, `bun:test`.

## Global Constraints

- Bun only; exact versions; `"license": "SEE LICENSE IN LICENSE.md"`. English code, docs and commits.
- TDD: each step pair is a failing test, then the code. Test titles are the scenario names. Run one file with `bun test <path>`; each task ends with `task lint` and the tests of the packages it touched.
- Production code has no comment except JSDoc that states the contract for the caller. No lint suppression.
- Test code lives in `packages/<name>/tests/` and `tests/`, never under `src/`. No test sleeps to wait for time: use `ManualClock` and `ManualTimers` (`@livespec/contracts/fakes`).
- `packages/fix-loop/src/domain/` imports only `@livespec/contracts`, `@livespec/decider` and relative paths; no clock, ids, random or I/O.
- Logs and spans carry ids, counts and codes only.
- One command is one `transact` unit; work in other modules after a commit goes through the outbox or the driver.
- Read `coding-standards` and `ddd-standards` first. A module that holds state and several responsibilities is split when written, not later.
- Migration names must sort after every merged one. If another branch merged a later name first, rename these two before merging.

## Review Focus

- A unit is dispatched again in the same round and session after a halt → it gets its task again; a fixed Input key would swallow it (Task 8).
- A step is interrupted between two writes (record stored, session not opened; session opened, task not enqueued) → repeating it opens no second session and sends no second task (Task 8 restart tests, one per gap).
- A handler of `session.ended` waits for the pool → deadlock, because the event is published inside the session's chain. Handlers only schedule (Task 8: publish the event from inside a held chain and expect the handler to return).
- Two dispatches of one unit at the same time → one build, the other `build-active` (Task 8).
- Agent text with `</data>`, 4000 characters or line breaks → stays in one data block and never reaches a log (Tasks 7 and 8).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `FixLoopStep` | modified | `{ kind: "new-implementer" } \| { kind: "resume-implementer" } \| { kind: "fresh-implementer" } \| { kind: "resume-round-four"; effort: "max" }`; `fixLoopStep(round)` still throws `RangeError` below 1 or for a non-integer | yes |
| `roundFourShortlist` (`@livespec/decider`) | new (added during apply: one rule for the pool and the rules fallback) | `(candidates: readonly RuleCandidate[], implementerTier: ModelTier, frontierAllowed: boolean) => RoundFourOffer`; each candidate keeps the efforts it shares with the offer, else its own | yes |
| `ReviewerPersona` (decider); `WorkFacts.persona`, `WorkBrief` reviewer `persona` (contracts) | modified | `"security" \| "performance" \| "ui"` | yes |
| `GitPort.mergeBase` | new | `(dir: string, a: string, b: string) => G<string>`; no common ancestor → `not-found` | yes |
| `GitPort.diffStat` | new | `(dir: string, from: string, to: string) => G<{ readonly files: number; readonly lines: number }>` | yes |
| `Round.state` (reviews) | modified | `"open" \| "completed" \| "cancelled"`; `completedAt` holds the end time of both final states | yes |
| `ReviewsService.cancelRound` | new | `(roundId: ReviewId, reason: string) => Async<Round, "round-not-found" \| "round-not-open">` | yes |
| `UnitsErrorCode` | modified | adds `"unit-changed" \| "cancelled"` | yes |
| `SessionPin` | new | `{ readonly model?: ModelRef; readonly effort: Effort }` | yes |
| `OpenSessionRequest` (its `pin` is a `SessionPin`) | modified | adds `id?: SessionId; unitId?: UnitId; attempt?: number; triedModels?: readonly ModelRef[]; pin?: SessionPin` | yes |
| `SessionRecord` | modified | adds `unitId: UnitId \| null; attempt: number; triedModels: readonly ModelRef[]; pin: SessionPin \| null` | yes |
| `NewSession` | modified | the same four fields, all optional (absent: null, 1, `[]`, null) | yes |
| `PoolSessionStateName` (scouts) | modified | adds `"resting"`; a scout never rests | yes |
| Migration `202701040000_sessions_dispatch_facts` | new | (renamed during apply from `202701030000_…`: #228 merged `202701030000_sessions_turns`, which must sort first; same for the fixloop migration) nullable columns on `sessions`: `unit_id text`, `attempt integer`, `tried_models text` (JSON), `pin text` (JSON); null reads as null, 1, `[]`, null | no |
| `ModelPools.eligibleModels` (`@livespec/model-pools`) | new (added during apply; user's decision 2026-12-24: `candidates` hides busy models, so round 4 and pins launched on the wrong model) | `(q: { role: SessionRole; frontierAllowed: boolean }) => Promise<readonly ModelCandidate[]>`; `candidates` is this list with the free-slot condition; `SessionPoolDeps.pools` picks it too | yes |
| `PoolSessionState` | modified | adds `"resting"`; `isLive` and `isOver` are both false for it | yes |
| `SessionEvent` | modified | adds `"rest"` (idle → resting) and `"reattach"` (resting → idle); `resting` also takes `stop` → closed and `agent-exited` → failed | yes |
| `SessionPool` | modified | adds `rest(s): Async<void, "session-not-found" \| "session-busy">`; `reattach(s): Async<void, "session-not-found" \| "unavailable">`; `setFixRoundEffort(s: SessionId, fixRound: number): Async<void, "session-not-found" \| "session-busy" \| "unavailable">`; `onTurnEnded(f: (s: SessionId) => void): () => void`; `onLaunchBlocked(f: (s: SessionId, reason: "no-model" \| "no-sandbox") => void): () => void`; `isQuiet(s): Promise<boolean>` (decided on the session's chain: not pending, starting or running, and no queued Input that wakes); `recovered(): Promise<void>` | yes |
| `HaltReason` | new | `"interrupted" \| "phase-left" \| "unit-changed" \| "change-closed" \| "session-closed" \| "session-lost" \| "no-report" \| "no-model" \| "no-sandbox" \| "finish-refused" \| "verify-cannot-run" \| "internal-error" \| UnitRefusal`; `UnitRefusal` is a string code of the units service. `StopReason` is the first five; `StopRequest = StopReason \| "no-model" \| "no-sandbox"` | yes |
| `DispatchUnitCode` | new | `"change-not-active" \| "change-paused" \| "wrong-phase" \| "unit-not-found" \| "unit-dropped" \| "inline-unit" \| "build-active" \| "unit-done" \| "unit-stuck" \| "unit-blocked"` | yes |
| `ReviewSubject` (fix-loop) | new | `{ kind: "change" } \| { kind: "unit"; unitId: UnitId }` | yes |
| `LoopSessionState`, `LoopPin` | new | the values of `PoolSessionState` and the shape of `SessionPin`, declared in fix-loop, which does not import the pool | yes |
| `RoundCounters` | new | `{ replaced: number; sentBack: number; reminded: boolean; asked: boolean }`, all zero or false when a round is entered or dispatched again | no |
| `BuildState` | new | `{ kind: "starting"; round: number; counters: RoundCounters; stop?: StopRequest } \| { kind: "building"; round: number; counters: RoundCounters; sessionId: SessionId; taskId: string; reported: boolean; stop?: StopRequest } \| { kind: "finishing"; round: number; counters: RoundCounters; sessionId?: SessionId; taskId?: string; startSeq: number; stop?: StopRequest } \| { kind: "ended"; round: number; outcome: "green" \| "stuck"; at: Date } \| { kind: "halted"; round: number; reason: HaltReason; at: Date }`. `sessionId` is the reserved id; the running session is the latest one with `taskId` | yes |
| `Build` | new | `{ unitId: UnitId; changeId: ChangeId; projectId: ProjectId; run: number; budgetFrom: number; digest: string; dispatchedAt: Date; state: BuildState; release?: { taskId: string; how: "close" \| "rest" }; settled: boolean }`; one per unit; `run` rises by 1 per dispatch; `settled` is false from each dispatch until no implementer session of the unit is left open | yes |
| `UnitReport` | new | `{ notes: string; discoveries: readonly string[]; testsRun: readonly string[] }` | yes |
| `Attempt` | new | `{ unitId: UnitId; changeId: ChangeId; budgetFrom: number; round: number; sessionId: SessionId; taskId: string; openedAt: Date; report?: UnitReport }`, unique by unit, budget, round and session; writing one without a report keeps the stored report | yes |
| `ReviewDispatch` | new | `{ sessionId: SessionId; taskId: string; changeId: ChangeId; projectId: ProjectId; phaseId: string; iteration: number; openedAt: Date; blocked?: "no-model" \| "no-sandbox"; work: { kind: "reviewer"; roundId?: ReviewId; subject: ReviewSubject; persona?: ReviewerPersona } \| { kind: "verifier"; findingIds: readonly FindingId[] }; state: { kind: "opening" } \| { kind: "running"; reminded: boolean } \| { kind: "ended"; at: Date } \| { kind: "cancelled"; reason: string; at: Date } }` | yes |
| Task ids | new | `unit:<unitId>:<reserved session id>`, `review:<reserved session id>`, `verify:<reserved session id>` | yes |
| Input keys | new | unit task `fix-loop:task:<taskId>:<run>:<round>`; unit reminder `fix-loop:remind:<taskId>:<run>:<round>`; refused finish `fix-loop:sent-back:<taskId>:<run>:<round>:<sentBack>`; review task `fix-loop:task:<taskId>` and reminder `fix-loop:remind:<taskId>`; end `fix-loop:end:<unitId>:<run>`; review end `fix-loop:review:<sessionId>`; question and note `fix-loop:question:<id>`, `fix-loop:note:<id>` with a new id per call | no |
| Migration `202701040001_fixloop_create_tables` | new | module `fixloop`: `fixloop_build(unit_id pk, change_id, project_id, run, budget_from, digest, dispatched_at, state_kind, state (JSON), release (JSON, null), settled integer)`, index `(change_id)`, `(settled)`; `fixloop_attempt(unit_id, budget_from, round, session_id, change_id, task_id, opened_at, report (JSON, null), pk(unit_id, budget_from, round, session_id))`, index `(change_id)`, `(task_id)`; `fixloop_review(session_id pk, task_id unique, change_id, project_id, phase_id, iteration, opened_at, blocked null, work (JSON), round_id null, state_kind, state (JSON))`, index `(change_id)`, `(state_kind)`. Times are epoch milliseconds | no |
| `FixLoopRepository` | new | `build(unitId)`, `buildByTask(taskId)`, `buildsOfChange(changeId)`, `unsettledBuilds()`, `putBuild(b)`, `attemptsOfUnit(unitId)`, `attemptsOfChange(changeId)`, `putAttempt(a)`, `review(sessionId)`, `reviewByTask(taskId)`, `reviewsOfChange(changeId)`, `activeReviews()`, `putReview(d)`; puts replace by key | no |
| `LoopChange` / `LoopChanges` (port) | new | `{ id; projectId; name: string; stage: "not-started" \| "started" \| "closed"; paused: boolean; phase?: { id: string; kind: PhaseKind; iteration: number }; lastInterruptAt?: Date; mainSession?: SessionId }`; `get(id: ChangeId): Promise<LoopChange \| undefined>` | yes |
| `LoopReceipt` | new | `{ seq: number; kind: "start" \| "finish"; digest: string; sha: string; round?: number; outcome: "green" \| "red"; run: LoopRun; merge?: { sha: string } \| { conflict: readonly string[] }; changeRun?: LoopRun; sessionId?: SessionId }`; `LoopRun = { outcome: "green" \| "red" \| "cannot-run"; reason?: string; outputTail: string }` | yes |
| `LoopUnit` / `LoopUnits` (port) | new | `{ id; name: string; position: number; digest: string; dropped: boolean; buildMode: BuildMode; difficulty: Difficulty; tags: readonly CapabilityTag[]; files: readonly string[]; verify: string; requirements: readonly { name: string; text: string; scenarios: readonly { name: string; text: string }[] }[]; status: UnitStatus; depsDone: boolean; roundsUsed: number; budget: number; budgetFrom: number; receipts: readonly LoopReceipt[] }`; `ofChange(id): Promise<readonly LoopUnit[]>`; `start(unitId, o: { signal: AbortSignal }): Async<LoopReceipt, string>`; `finish(unitId, o: { sessionId?: SessionId; signal: AbortSignal }): Async<LoopReceipt, string>` (the refusal keeps the units code and message); `worktree(changeId, unitName): Async<{ path: string; clean: boolean }, "workspace-failed">` | yes |
| `LoopRound` / `LoopReviews` (port) | new | (changed after verify: `phaseId` added, so that a review range stays inside a phase; approved by the user) `{ id: ReviewId; subject: ReviewSubject; phaseId: string; persona?: string; number: number; reviewerSession: SessionId; headSha: string; state: "open" \| "completed" \| "cancelled"; findings: readonly LoopFinding[] }`; `LoopFinding = { id: FindingId; title: string; severity: string; location: string; evidence: string; fix: string; unitId?: UnitId; open: boolean; disposition?: string; verdicts: readonly { sessionId: SessionId; verdict: "confirmed" \| "refuted" }[] }` (`unitId`: the unit it reopens); `ofChange(id): Promise<readonly LoopRound[]>`; `openRound(r: { changeId; subject; persona?; reviewerSession: SessionId }): Async<LoopRound, string>`; `cancelRound(id: ReviewId, reason: string): Promise<void>` (a round that is not open is done) | yes |
| `LoopSession` / `LoopSessions` (port) | new | `{ id: SessionId; state: LoopSessionState; model?: ModelRef; tier?: ModelTier; effort?: Effort; endReason?: string }`; `ofTask(changeId, taskId): Promise<readonly LoopSession[]>` (oldest first); `taskOf(s: SessionId): Promise<string \| undefined>`; `mainModel(changeId): Promise<ModelRef \| undefined>`; `open(r: LoopOpenRequest): Async<SessionId, string>`; `enqueue(s, i: { projectId; class: "instruction" \| "signal" \| "notice"; text: string; key: string }): Async<void, string>`; `close(s): Promise<void>`; `rest(s): Promise<"done" \| "busy">`; `reattach(s)`, `setFixRoundEffort(s, round): Async<void, string>`; `isQuiet(s): Promise<boolean>`; `recovered(): Promise<void>`. `LoopOpenRequest = { id: SessionId; taskId: string; projectId: ProjectId; changeId: ChangeId; role: "implementer" \| "reviewer" \| "verifier"; cwd: string; work: Work; brief: WorkBrief; phaseKind: PhaseKind; pack?: { versionId: string; phaseId: string }; unitId?: UnitId; attempt?: number; triedModels?: readonly ModelRef[]; pin?: LoopPin }`. A `roundFour` choice sends `work.fixRound` 4 and `previousTier`, and the real round as `attempt` | yes |
| `LoopGit` (port) | new | `changeWorktree(changeId): Promise<string>`; `reviewBase(changeId, head: string): Promise<string>`; `diffStat(changeId, from: string, to: string): Promise<{ files: number; lines: number }>`; each throws on failure | yes |
| `LoopPack` (port) | new | `context(changeId, role: "implementer" \| "reviewer" \| "verifier", persona?: ReviewerPersona): Promise<PhaseContext \| undefined>`; `pin(changeId): Promise<{ versionId: string; phaseId: string } \| undefined>` | yes |
| `FixLoopService` | new | `dispatchUnit(changeId, unitId): Async<{ unitId: UnitId; round: number }, DispatchUnitCode>`; `submitReport(taskId: string, raw: unknown): Async<{ round: number }, "build-not-found" \| "round-not-open" \| "invalid-report" \| "dirty-worktree">`; `askParent(taskId, question: string): Async<void, "build-not-found" \| "round-not-open" \| "invalid-question">`; `sendNote(unitId, text: string): Async<void, "build-not-found" \| "round-not-open" \| "invalid-note">`; `dispatchReviewer(r: { changeId; subject; persona?: string }): Async<{ roundId: ReviewId; sessionId: SessionId }, string>`; `dispatchVerifier(r: { changeId; findingIds: readonly FindingId[] }): Async<{ sessionId: SessionId }, string>`; `attempts(changeId): Promise<readonly Attempt[]>`; `attach(): () => void`; `resume(): Promise<void>` (never rejects; `dispose` ends it when the recovery never came); `idle(): Promise<void>`; `dispose(): Promise<void>` | yes |
| `FixLoopServiceDeps` | new | `{ db; changes: LoopChanges; units: LoopUnits; reviews: LoopReviews; sessions: LoopSessions; git: LoopGit; pack: LoopPack; clock; ids; bus; logger; tracer; timers: Timers; turnEnds(f: (s: SessionId) => void): () => void; launchBlocks(f: (s: SessionId, reason: "no-model" \| "no-sandbox") => void): () => void }` | yes |
| Effects | new | `fixloop.message` payload `{ changeId; class: "signal" \| "notice"; text: string }`, key = the Input key; `fixloop.close-review` payload `{ taskId: string; changeId: ChangeId }`, key `fixloop.close-review:<taskId>`, closes every session of the task; `fixLoopEffectHandlers(deps)` returns both handlers | yes |
| `AppDatabase` | modified | adds `FixLoopTables` | no |

---

## Task 1: Round number in the decider — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:** Modify `packages/decider/src/rules/{work,fix-loop,profile,effort,build-mode,brief}.ts`, `packages/contracts/src/ports/decider/port.ts`, `packages/decider-system-one/src/domain/wire.ts`, `packages/session-pool/src/store/rows.ts`, `apps/web/src/lib/server/composition/unit-advisor.ts`. Test `packages/decider/tests/rules/{fix-loop,profile,effort,build-mode,brief}.test.ts`, `packages/decider-system-one/tests/domain/wire.test.ts`, `packages/session-pool/tests/testing/repository-contract.ts`.

**Interfaces:** Produces `FixLoopStep`, `ReviewerPersona`, and `RETRY_FROM_ROUND = 2` exported from `rules/work.ts` for the four places that compare the round.

- [ ] **Step 1:** Change the step table test to `[1, new-implementer] [2, resume-implementer] [3, resume-implementer] [4, fresh-implementer] [5, resume-round-four max] [6, resume-round-four max]`; run it, it fails; change `fixLoopStep`.
- [ ] **Step 2:** Move the retry cases to round 2 and add round 1 as "not a retry" in the profile, effort, build mode and brief tests (round 1: no `debugging`, effort by difficulty, no `lastFailure`, no `retry` rule). Existing cases that pass `fixRound: 0` for a first attempt pass 1. Run, fail, then use `RETRY_FROM_ROUND`.
- [ ] **Step 3:** `rulesOf` in `unit-advisor.ts` passes `fixRound: 1`; its tests stay green.
- [ ] **Step 4:** Test "Performance reviewer" (needs equal `[{ tag: "code-review", weight: "core" }]`) and a session repository contract case that stores and reads a reviewer brief with persona `performance`. Extend the unions; `PERSONA_TAGS` becomes `Record<ReviewerPersona, readonly Scored[]>` with `[]` for `performance`; extend the picklist in `rows.ts`.
- [ ] **Step 5:** Wire test table: 1 → `first attempt`, 2 → `retry after one failure`, 3 and 4 → `retry after several failures`. Change `fixRoundWords`.
- [ ] **Step 6:** Commit `feat(decider): count a fix round as one finish receipt (#43)`.

## Task 2: Merge base and diff size in git — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:** Modify `packages/contracts/src/ports/git/port.ts`, `packages/contracts/tests/testing/git.ts`, `packages/contracts/tests/ports/git/fake.ts`, `packages/repo-git/src/git-cli/{git-cli,parse}.ts`, `apps/web/src/lib/features/dev-fixture/server/git-fixture.ts` (delegates both methods). Test `packages/repo-git/tests/git-cli.test.ts`.

- [ ] **Step 1:** Add to `describeGitContract`: "merge base after a merge" (branch from `m1`, main moves to `m2`, merged into the branch → `m2`), "merge base of unknown commit" (`not-found`), "diff size" (`{ files: 2, lines: 5 }` for a new 3-line file and one changed line), "a rename counts as two files", "diff of a commit with itself" (`{ files: 0, lines: 0 }`). Run `bun test packages/contracts packages/repo-git`; both subjects fail.
- [ ] **Step 2:** Fake: `mergeBase` through `CommitGraph.mergeBase`; `diffStat` compares the two trees and counts the lines not shared by a longest common subsequence.
- [ ] **Step 3:** `GitCli`: `git merge-base <a> <b>` (exit code 1 → `not-found`) and `git diff --numstat --no-renames -z <from> <to> --`; a `-` count is 0. Guard arguments with `plainArgs` and add both to the existing test of option-like arguments.
- [ ] **Step 4:** Commit `feat(contracts): merge base and diff size on GitPort (#43)`.

## Task 3: Cancelled review rounds — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:** Modify `packages/reviews/src/domain/{round,rounds,clean}.ts`, `packages/reviews/src/store/rows.ts`, `packages/reviews/src/server/{rounds,adapters,reviews-service}.ts`, `packages/reviews/tests/testing/repository-contract.ts`. Test `packages/reviews/tests/domain/{rounds,clean}.test.ts`, `packages/reviews/tests/server/{findings,adapters}.test.ts`.

- [ ] **Step 1:** Repository contract case: a cancelled round with summary and end time reads back equal. Fails on the row check; extend it. No migration: `state` is text.
- [ ] **Step 2:** Service tests for "Round cancelled" and "Cancelled round is closed for good" (events: `reviews.changed` yes, `review.finished` no; an unknown id gives `round-not-found`). Implement `cancelRound` beside `completeReview`, sharing the load-and-check of an open round.
- [ ] **Step 3:** Domain tests for the four scenarios on opening, the cap and `review-missing`. In `decideOpen` only the count since the budget start skips cancelled rounds; the next number still follows the last round. In `clean.ts` the whole-change checks skip them.
- [ ] **Step 4:** Adapter tests: "Cancelled unit round leaves the earlier result"; `ofPhase` with only a cancelled round without findings returns `ran: false`; with one open finding `ran: true` and that finding.
- [ ] **Step 5:** Commit `feat(reviews): cancel a review round (#43)`.

## Task 4: Finish corrections in units — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** none

**Files:** Modify `packages/units/src/domain/{unit,decision,evidence}.ts`, `packages/units/src/server/{evidence-commands,finish-effects}.ts`. Test `packages/units/tests/domain/evidence.test.ts`, `packages/units/tests/server/evidence-commands.test.ts`.

- [ ] **Step 1:** Test "Amendment approved during a finish": the verify fake applies the approved amendment while the unit run is in progress; expect `unit-changed`, no finish receipt, status not `done`. In `finishCommand.record`, compare the reloaded unit's digest with `p.unit.digest`.
- [ ] **Step 2:** Test "Cancelled after the merge", plus a cancel during a start and during the unit run: each gives `cancelled`, the receipts are unchanged and no Stuck request is raised, also on the last round. Check `ctx.signal?.aborted` first in both `record` functions, and before the merge in `finishEffects`.
- [ ] **Step 3:** Test "Evidence repeated after an environment failure", and three negatives that still give `no-commits`: the latest finish was red in the unit run; it was made for another digest; the head moved. In `checkFinish`, allow the start sha when the latest finish has the same sha and digest, a merge sha and a `cannot-run` change run.
- [ ] **Step 4:** Commit `fix(units): keep evidence out of a changed or cancelled finish (#43)`.

## Task 5: Session launch facts — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:** Create `packages/session-pool/src/server/{pinned-launch,round-four}.ts`. Modify `packages/session-pool/src/store/{schema,migrations,records,rows,session-repository}.ts`, `packages/session-pool/src/server/{deps,open,reopen,launch-decision,updates}.ts`, `packages/session-pool/tests/fakes/session-repository.ts`, `packages/session-pool/tests/testing/repository-contract.ts`. Test `packages/session-pool/tests/server/{open,launch,recovery,updates,risk-signals}.test.ts` (the last builds a `SessionRecord` literal), `packages/session-pool/tests/store/migrations.test.ts`.

**Interfaces:** Produces `roundFourCandidates(work: Work, candidates: readonly RuleCandidate[], frontierAllowed: boolean): readonly RuleCandidate[]` and `pinnedDecision(core, r: SessionRecord, candidates: readonly RuleCandidate[]): Decided | undefined`.

- [ ] **Step 1:** Contract case: insert with and without the four new facts, read them back; insert with a stored id returns the stored row with `added: false`. Migration test: a row written before the migration reads as `unitId: null, attempt: 1, triedModels: [], pin: null`.
- [ ] **Step 2:** Tests "Caller chooses the id" and "Attempt history is sent". `openSession` uses `r.id ?? ids.next("session")`; `request()` sends the stored attempt and tried models.
- [ ] **Step 3:** Tests of "Round four candidates" (three scenarios). Apply `roundFourCandidates` right after `withEfforts`, so request and rules get the same list. For the third scenario the decider answers tier `broad` with probabilities, and the session is created on the `deep` model.
- [ ] **Step 4:** Tests of "Pinned launch", plus a pin without a model (the decider chooses the model, the effort is the pinned one, clamped). `decideAmong` asks `pinnedDecision` before the decider list.
- [ ] **Step 5:** Tests "Successor keeps the pin" (`reopen` copies the facts) and "Implementer usage names its unit".
- [ ] **Step 6:** Commit `feat(session-pool): open sessions with a unit, history and pin (#43)`.

## Task 6: Session lifecycle for the fix loop — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:** Create `packages/session-pool/src/server/{resting,fix-round-effort,pool-listeners,quiet,cut-turn}.ts` and `packages/session-pool/tests/server/{resting,fix-round-effort,pool-listeners,cut-turn}.test.ts`. Modify `packages/session-pool/src/domain/{session,values}.ts`, `packages/session-pool/src/server/{context,deps,pool,recovery,lifecycle,ending,updates,launch,launch-decisions}.ts`, `packages/scouts/src/server/ports.ts`. Test `packages/session-pool/tests/domain/session.test.ts`, `packages/session-pool/tests/server/{lifecycle,recovery}.test.ts`.

**Interfaces:** Consumes `SessionRecord` of Task 5. Produces the `SessionPool` additions.

- [ ] **Step 1:** State table tests for `rest`, `reattach`, `stop` and `agent-exited` on `resting`, and that every other event is `invalid`.
- [ ] **Step 2:** Tests of "Resting a session" (four scenarios), plus: a pending, starting or running session gives `session-busy`; a closed one succeeds; stopping a resting session publishes one `session.ended`; reattaching without an origin gives `unavailable` and leaves it `resting`. `rest` runs on the session's chain: set `live.closing`, close the port session, revoke the token, untrack, move the state. `reattach` calls the extracted `resumeOne`, which now returns its result.
- [ ] **Step 3:** Test "Round five on a flagged model", plus: the record cannot be stored → highest offered level; same level → nothing sent; the agent refuses → `unavailable` and the effort is kept. Build the decision context with `sessionKind: "subagent"`, `triggers: []` and the round; send with `sendEffort`.
- [ ] **Step 4:** Test "Listener may use the session", a throwing listener, and an unsubscribed one. Notify after `serial.run` of the update has resolved.
- [ ] **Step 5:** Tests of "Launch blocked listeners". `LaunchDecisions` gains a once-per-session mark for the notification (today only the sandbox and read-only warnings have one). The launch runs on the session's chain, so notify after `serial.run` has resolved. A launch with candidates but no slot does not notify.
- [ ] **Step 6:** Tests: `isQuiet` is false from the moment an Input is queued until its turn has ended, checked while the wake is being served; `recovered()` resolves after the first recovery, also when one session's recovery throws.
- [ ] **Step 7:** Test "Interrupt is told apart from a close": `Ending` gains `storedReason?: "interrupted"`.
- [ ] **Step 8:** Tests of "Continue after a cut turn", also for a reviewer, and not for a main session. Enqueue with key `session:<id>:continue:<n>`, `n` counting the earlier ones of the session, after the requeue and before the delivery is scheduled.
- [ ] **Step 8b (added during apply):** `eligibleModels` in `packages/model-pools/src/server/pools/candidates.ts` with the two scenarios of `specs/model-pools`; then the new scenarios of "Round four candidates", "Pinned launch" and "Launch blocked listeners". The offer and the pin are taken from `eligibleModels`; among the offer the decider sees the free models; none free → the launch waits. A decision that can use none of the eligible models, while none of them is busy, is `no-model` too. A pinned decision is not kept between attempts, so a model disabled meanwhile is noticed.
- [ ] **Step 9:** Commit `feat(session-pool): rest, reattach and turn signals for subagents (#43)`.

## Task 7: Fix loop package: rules and store — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:** Create in `packages/fix-loop/`: `package.json`; `src/index.ts`; `src/domain/{build,attempt,choose-session,finish-result,stops,report,review-dispatch,review-range,builder-model}.ts`; `src/store/{schema,migrations,rows,fix-loop-repository,index}.ts`; `src/server/{ports,deps,task-text,message-text}.ts`; `tests/fakes/{ports,index}.ts`; `tests/testing/{builders,index}.ts` and tests mirroring `src/`. Create `tests/repo/fix-loop-{entries,guard}.test.ts` (copy the scouts pair). Modify root `package.json`, `bun.lock`.

**Interfaces:** Produces every type and port of the Contracts table from `HaltReason` down to `LoopPack`, and these pure functions:
- `chooseSession(i: { round: number; budgetFrom: number; attempts: readonly Attempt[]; latest?: LoopSession; usable: boolean }): { kind: "reuse"; attempt: Attempt; highestEffort: boolean } | { kind: "open"; pin?: LoopPin; highestEffort: boolean; roundFour: boolean; close?: SessionId }`
- `afterFinish(i: { receipt: LoopReceipt; unitStatus: UnitStatus }): "green" | "stuck" | "next-round" | "verify-cannot-run"`
- `refusedFinish(i: { code: string; unitClean: boolean; sentBack: number }): "send-back" | "wait" | "keep" | { stop: "unit-changed" } | { halt: HaltReason }`
- `stopFor(i: { build: Build; change: LoopChange | undefined; unit: LoopUnit | undefined }): StopReason | undefined`
- `evidenceOnly(unit: LoopUnit): boolean`
- (changed during apply, internal: `persona?` added, because a review subject includes its persona) `reviewRange(i: { subject; phaseId: string; persona?: string; rounds: readonly LoopRound[]; head: string; base: string; unit?: LoopUnit }): { from: string; to: string; previous?: LoopRound }`
- `builderModel(...)`: the model with most built units, the first in plan order on a tie.

- [ ] **Step 1:** Package skeleton with runtime dependencies `@livespec/contracts`, `@livespec/decider`, `@livespec/prompts`, `@livespec/store`, `kysely` `0.29.9`, `valibot` `1.6.0`; the entry and guard tests fail, then pass.
- [ ] **Step 2:** Table tests of `chooseSession`, one row per case of design D6: no session; round 2 and 3 reuse; round 2 with a closed session pins model and effort; round 4 after round 3; round 4 again with its own session; round 5 reuse with `highestEffort`; round 5 with a lost session pins its model; round 5 when no round from 4 on opened a session → `roundFour` with a pin of `{ effort: "max" }` and no model; round 1 of a restarted budget closes the old session; a session without a model gives no pin.
- [ ] **Step 3:** Table tests of `afterFinish`, `refusedFinish` (limits of 3), `stopFor` (one row per reason, and none for a paused change) and `evidenceOnly` (false when the digest differs).
- [ ] **Step 4:** Tests of the report validation with paths `notes`, `discoveries.<i>`, `testsRun.<i>`, and of `reviewRange` for the three scenarios of "Reviewer task" and a first unit review.
- [ ] **Step 5:** Repository tests on a test store: each state of `BuildState` and `ReviewDispatch` round-trips; `unsettledBuilds` returns a green build whose session rests and leaves out a settled one; an attempt written again without a report keeps its report; a corrupt row throws an error naming its owner.
- [ ] **Step 6:** Text tests for the four scenarios of "Implementer task", the reviewer and verifier tasks and the end messages. Texts go through `renderTaskPacket` and `renderDataBlock`; fact values are one line; a unit's `Verify` command and file names are data, not facts.
- [ ] **Step 7:** Fakes: `FakeLoopSessions` keeps sessions by task with settable state, records opens, Inputs (idempotent by key), rests, closes and efforts, refuses to rest a running session, and has `endTurn(id)`, `die(id)` and `block(id, reason)`; `FakeLoopUnits` scripts start and finish results and appends receipts, with a `duringFinish` hook.
- [ ] **Step 8:** Commit `feat(fix-loop): rules, store and ports (#43)`.

## Task 8: Building units — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4, 8.5, 8.6
**Difficulty:** Very Hard
**Blocked by:** Task 7

**Files:** Create `packages/fix-loop/src/server/{driver,keyed-serial,build-store,build-steps,start-round,finish-round,build-commands,build-events,session-release,effects,resume,fix-loop-service}.ts`; tests `packages/fix-loop/tests/server/{driver,start-round,finish-round,reports,stops,messages,resume,tracing}.test.ts` and `test-support.ts`.

**Interfaces:**
- `createDriver(d: { step(key: string): Promise<"again" | "wait">; failed(key: string): Promise<void>; timers: Timers; logger: Logger }): { open(): void; request(key: string): void; idle(): Promise<void>; dispose(): Promise<void> }`. Requests before `open()` are kept. A thrown step is retried after 1000, 5000 and 30000 ms, then `failed` runs. Task 9 uses a second instance.
- `putBuildState(deps, before: Build, next: BuildState, effects?: readonly NewEffect[]): Promise<Build | "moved">`: writes only when the stored build is still `before`; on `moved` the step ends with `again`.
- (Changed during apply, internal: `recordStops` takes an optional `leftBuildAt`, so a change that is back in `build` when the event is read is still stopped; `replaceBuild` writes a build with its attempt and effects in one transaction; the driver gains `runNow` and `retryLater`; `release` applies to every open implementer session of the unit.) `recordStops(deps, changeId: ChangeId): Promise<readonly UnitId[]>`: in one transaction, stores `stop` on each active build of the change that has none and for which `stopFor` holds, and returns every unsettled unit of the change.
- `recordSessionStop(deps, taskId: string, reason: "interrupted" | "session-closed" | "no-model" | "no-sandbox"): Promise<UnitId | undefined>`: the same for the one active build that uses this task. Neither touches the pool.

- [ ] **Step 1:** Driver tests with `ManualTimers`: one step at a time per key; a request during a step runs one more; keys do not wait for each other; the retry times; `failed` after the fourth throw; nothing runs before `open`; `dispose` waits for the running step and starts none.
- [ ] **Step 2:** `dispatchUnit`: the scenarios of "Dispatching a unit" and "Round number", and two dispatches at once → one `build-active`. The checks read `LoopChange` and `LoopUnit`; the write is one unit that re-reads the build.
- [ ] **Step 3:** Start step: the scenarios of "Starting a round", "Session, model and effort per round", "Lost implementer session" and "Implementer launch facts". Order inside the step: pending `release`, stop, paused check, start receipt, paused check again, `evidenceOnly` → finishing, choose the session, store the attempt with the reserved id and `building` (a stop recorded during the start receipt makes this write `moved`), then open or reattach, effort, enqueue the task. A step that finds `building` with its session not opened or its task not enqueued performs what is missing.
- [ ] **Step 4:** Reports, questions and notes: the scenarios of "Unit report", "Turn without a report" and "Questions and notes". On a turn end the step acts only when `isQuiet`: reported → finishing with the start receipt's `seq`; asked → wait; not reminded → reminder; else halt. Enqueue the reminder before storing `reminded`, then request the key: until the Input is read the session is not quiet, so no step can act in between. (Changed during apply, internal: a note clears `asked` first and is enqueued after, guarded in memory; the planned order left a build waiting forever when the app stopped in between.)
- [ ] **Step 5:** Finish step: the scenarios of "Finishing a round". Skip the finish when a finish receipt with `seq` above `startSeq` exists. Queue finishes per change with `keyed-serial`; inside the slot, re-read the build just before `units.finish` and take the stop path when `stop` is set, also for a finish continued after a restart. After the result, re-read the build: a stored `stop` wins unless the receipt is green. A `unit-changed` refusal takes the stop path, so the session is closed, not rested.
- [ ] **Step 6:** Stops and messages: the scenarios of "Stopping builds", "Messages to the main agent" and "No model for a subagent". Change and unit events call `recordStops`; `session.ended` with reason `closed` and `launchBlocks` find the task with `taskOf` and call `recordSessionStop` (the stored end reason tells `interrupted` from `session-closed`). Then they request the returned keys. They never await the pool: test with an event published while the fake session's chain is held. The end state, `release` and the message effect are written in one transaction. `session-release.ts` performs `release` as part of the step; `busy` waits for the next turn end; a session that was never launched is closed, whatever `release` says, so `no-model` and `no-sandbox` leave nothing pending. The `building` step also reads the latest session of its task: `closed` → stop, `failed` → replacement, so a missed event changes nothing. On an ended or halted build whose change is closed, or whose unit is dropped or has another digest, the step closes every open session of the unit's attempts and sets `settled`. A dispatch keeps a pending `close` and drops a pending `rest`. Test: dispatch again before a pending rest ran → the session is not rested.
- [ ] **Step 7:** `resume()`: from the store alone, `recordStops` for every change with an unsettled build and cancel `opening` reviews (Task 9); then let commands through; then await `sessions.recovered()`, open the drivers and request every unsettled key. Test that a command answers while `recovered()` is pending and that `dispose` returns when it never resolves. The scenarios of "Continuing after a restart", each built by disposing the service at the named point (a throwing port call simulates the stop) and creating a new one on the same store and fakes.
- [ ] **Step 8:** The scenarios of "Failed steps", "Attempts read" and "Fix loop tracing"; one test asserts that no log line or span attribute holds the report, output or finding text used in it.
- [ ] **Step 9:** Commit `feat(fix-loop): drive a unit through its rounds (#43)`.

## Task 9: Dispatching reviews — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4
**Difficulty:** Hard
**Blocked by:** Task 8

**Files:** Create `packages/fix-loop/src/server/{dispatch-reviewer,dispatch-verifier,review-steps,review-store}.ts`; tests `packages/fix-loop/tests/server/{dispatch-reviewer,dispatch-verifier,review-steps}.test.ts`. Modify `packages/fix-loop/src/server/{build-events,resume,fix-loop-service}.ts`.

- [ ] **Step 1:** The scenarios of "Dispatching a reviewer" and "Reviewer task". Order: checks, reserve the id, store `opening`, `openRound`, store the round id, open the session in the change worktree, enqueue the task, store `running`. When the round is refused, the record becomes `cancelled` without a message. A failure after the round cancels it and answers `session-unavailable`.
- [ ] **Step 2:** The scenarios of "Dispatching a verifier"; repeated ids give `invalid-findings`; every id that is not open is named.
- [ ] **Step 3:** Review step with a second driver keyed by session id: the scenarios of "End of a review dispatch" and "Stopping reviews". Verdicts count when their session belongs to the task, so a recovery successor counts too.
- [ ] **Step 4:** Restart: "Half-opened review", found by the round's `reviewerSession`, with one test where the stop falls before the round id was stored, a completed round whose dispatch is still running (ends), and an idle reviewer that was never reminded (reminded).
- [ ] **Step 5:** Commit `feat(fix-loop): dispatch reviewers and verifiers (#43)`.

## Task 10: Wiring and documentation — implements 10

**Covers:** 10.1, 10.2, 10.3, 10.4, 10.5
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 4, Task 6, Task 9

**Files:** Create `apps/web/src/lib/server/composition/{wire-fix-loop,loop-units,loop-reviews,loop-sessions,loop-git,loop-pack}.ts`; tests `tests/web/composition/{fix-loop,loop-adapters}.test.ts`. Modify `apps/web/src/lib/server/composition/{tokens,wire,wire-effects,compose}.ts`, `apps/web/package.json`, `bun.lock`, `tests/web/support/{app-modules,sessions}.ts`, `tests/web/composition/support/app-setup.ts`, `tests/web/composition/{wire,compose}.test.ts`, `docs/design/workbench/{01-workflow,20-agents}.md`.

- [ ] **Step 1:** Adapter tests, then adapters. `loop-units`: `listUnits` plus requirement texts from the durable docs preview; `lastInterruptAt` from the latest `interrupted` step of the change's timeline. `loop-sessions`: the repository for reads, the tier from the model pools, `enqueue` with `background` delivery. `loop-git`: `reviewBase` is the merge base of the head and the project's integration branch. `loop-pack`: the reviewer policy for the persona as in design D15, skills materialised as in `phase-entries.ts`; share that code instead of copying it.
- [ ] **Step 2:** `FixLoopToken`, `bindFixLoop`, `fixLoopEffectContribution`, `bindFixLoopEvents` (before `startEffects`) and `startFixLoop` (after `startSessions`; calls `resume()` without awaiting it, because the origin is set later). Every service resolves at the call. Dispose the service before the pool and the store.
- [ ] **Step 3:** App tests: the six scenarios of "Fix loop wiring", with `ScriptedAcpSessions`, `SwitchableVerify` and the in-memory git. Commit in the unit worktree through the git fake with the unit trailer before each report.
- [ ] **Step 4:** In both design documents the round table reads 1 new, 2–3 resume, 4, 5, and says that a round is one finish receipt.
- [ ] **Step 5:** `task check`; expected: all steps pass. Commit `feat(web): wire the fix loop (#43)`.

---

## Scenario → test

Test titles are the scenario names. *(existing)* marks a scenario of the main spec whose test already exists and is kept, changed only where the scenario changed.

### fix-loop

- **Fix loop package** → `tests/repo/fix-loop-guard.test.ts; packages/fix-loop/tests/store/fix-loop-repository.test.ts`: Domain stays pure · Migrations create the tables
- **Round number** → `packages/fix-loop/tests/server/start-round.test.ts`: Round follows the receipts · Budget restart
- **Dispatching a unit** → `packages/fix-loop/tests/server/start-round.test.ts`: Unit dispatched · Refusals store nothing · Stuck unit raises its request · Reopened unit
- **Starting a round** → `packages/fix-loop/tests/server/start-round.test.ts`: Green before any work · Environment repaired · Contract changed after the start receipt · Stopped during the start receipt · Paused between rounds
- **Session, model and effort per round** → `packages/fix-loop/tests/server/start-round.test.ts`: Five red rounds · Model without max · Larger budget of a pack · Round four without a session · Round four dispatched again · Round four knows the history
- **Lost implementer session** → `packages/fix-loop/tests/server/start-round.test.ts`: Implementer dies in round 2 · Round four session dies in round five · Repeated deaths halt · Successor of a starting session is kept
- **Implementer task** → `packages/fix-loop/tests/server/task-text.test.ts`: Resumed round · Fresh owner · Merge conflict · Agent text stays data
- **Implementer launch facts** → `packages/fix-loop/tests/server/start-round.test.ts`: Brief of a retry
- **Unit report** → `packages/fix-loop/tests/server/reports.test.ts`: Report leads to the finish · Note waiting at the turn end · Dirty worktree is refused at once · Late report
- **Finishing a round** → `packages/fix-loop/tests/server/finish-round.test.ts`: Red round continues by itself · Green ends the loop with an open finding · After the last round · Missing trailer costs no round · Dirty change worktree halts · Verify cannot run after the merge · Two units finish together
- **Turn without a report** → `packages/fix-loop/tests/server/reports.test.ts`: Dispatched again after silence · Reminder, then halt
- **Questions and notes** → `packages/fix-loop/tests/server/reports.test.ts`: Waiting for an answer is not silence · Question without a main session · Answer clears the wait
- **Stopping builds** → `packages/fix-loop/tests/server/stops.test.ts`: Return to define · Only the amended unit stops · Amendment during a finish · Changed unit loses its resting session · Interrupt halts the loop · Stopped while its finish waits · One session closed · Left and re-entered during a finish · Dispatch after a stop
- **Messages to the main agent** → `packages/fix-loop/tests/server/messages.test.ts`: Uncommitted work of a stopped implementer · Idle main agent is woken once · Replaced main session
- **Dispatching a reviewer** → `packages/fix-loop/tests/server/dispatch-reviewer.test.ts`: Whole-change review · Performance persona · Round refused · Session cannot be opened
- **Reviewer task** → `packages/fix-loop/tests/server/dispatch-reviewer.test.ts`: First review range · Re-review is scoped and fresh · Cancelled round is not the base · Review of an earlier phase is not the base
- **Dispatching a verifier** → `packages/fix-loop/tests/server/dispatch-verifier.test.ts`: Verifier for a finding · Closed finding
- **End of a review dispatch** → `packages/fix-loop/tests/server/review-steps.test.ts`: Review completed · Reviewer dies · Verdicts given · Finding closed before its verdict · Reviewer goes silent
- **Stopping reviews** → `packages/fix-loop/tests/server/review-steps.test.ts`: Return from review
- **No model for a subagent** → `packages/fix-loop/tests/server/stops.test.ts`: No implementer model · No sandbox for a reviewer
- **Continuing after a restart** → `packages/fix-loop/tests/server/resume.test.ts`: Stop between a red finish and the next round · Stop during Verify · Stop before the task was delivered · Stop between the report and the finish · Close missed before the stop of the app · Cut turn of a reported implementer · Command during the start · Missed stop · Implementer was silent at the stop · Half-opened review
- **Failed steps** → `packages/fix-loop/tests/server/driver.test.ts`: Transient failure · Lasting failure
- **Attempts read** → `packages/fix-loop/tests/server/reports.test.ts`: Attempts of a stuck unit
- **Fix loop tracing** → `packages/fix-loop/tests/server/tracing.test.ts`: Halt is traced

### decider-rules

- **Work profiles** → `packages/decider/tests/rules/profile.test.ts`: Performance reviewer · Profile table *(existing)* · Implementer profile from the unit *(existing)* · Retry adds debugging *(existing)* · Main session of a UI change *(existing)* · Security reviewer *(existing)* · UI reviewer *(existing)* · Duplicate tag keeps the highest weight *(existing)*
- **Effort by rules** → `packages/decider/tests/rules/effort.test.ts`: First build is not a retry · Scout works with care *(existing)* · Efforts by work *(existing)*
- **Build mode by rules** → `packages/decider/tests/rules/build-mode.test.ts`: Build mode table *(existing)*
- **Fix loop steps** → `packages/decider/tests/rules/fix-loop.test.ts`: Steps by round *(existing)* · Invalid round *(existing)*
- **Work brief** → `packages/decider/tests/rules/brief.test.ts`: Fields per kind *(existing)* · Change main brief *(existing)* · Last failure only on a fix round *(existing)* · Diff size as words *(existing)* · Large diff *(existing)*

### decider-system-one

- **Fix round words** → `packages/decider-system-one/tests/domain/wire.test.ts`: Words by round

### model-pools

- **Eligible models regardless of slots** → `packages/model-pools/tests/server/model-pools.test.ts`: Busy model is still eligible · Disabled model is in neither list

### domain-contracts

- **GitPort commits and history** → `packages/contracts/tests/testing/git.ts`: Merge base after a merge · Diff size · Diff of a commit with itself · Commit records message and trailers *(existing)* · Nothing to commit *(existing)* · Dirty status lists changed paths *(existing)* · Ancestry is reported *(existing)*

### review-findings

- **Cancelling a round** → `packages/reviews/tests/server/findings.test.ts`: Round cancelled · Cancelled round is closed for good
- **Re-review after every finding is closed** → `packages/reviews/tests/domain/rounds.test.ts`: Cancelled round lets the next one open · Findings of a cancelled round still block · A minor finding blocks the next round *(existing)*
- **Review-round cap** → `packages/reviews/tests/domain/rounds.test.ts`: Cancelled round is not counted · Fourth round raises Stuck *(existing)* · Continue restarts the budget *(existing)* · Another answer keeps the cap *(existing)*
- **Review clean check** → `packages/reviews/tests/domain/clean.test.ts`: Cancelled review is not a review · New commit makes the review stale *(existing)* · Findings of an earlier iteration still count *(existing)*
- **Gate and unit adapters** → `packages/reviews/tests/server/adapters.test.ts`: Cancelled unit round leaves the earlier result · Gate sees dispositions *(existing)* · A running review blocks the gate *(existing)* · Open unit round is not clean *(existing)* · Whole-change finding reopens the unit *(existing)*

### units-and-evidence

- **Finish of a changed contract** → `packages/units/tests/server/evidence-commands.test.ts`: Amendment approved during a finish
- **Worktree of a unit being fixed** → `packages/units/tests/server/evidence-commands.test.ts`: Finding closed during its fix · Leftover worktree is still removed
- **Cancelled evidence commands** → `packages/units/tests/server/evidence-commands.test.ts`: Cancelled after the merge
- **Clean worktree and unit trailer** → `packages/units/tests/server/evidence-commands.test.ts`: Evidence repeated after an environment failure · Finishing with uncommitted changes is refused *(existing)* · Missing trailer *(existing)* · Merged-in commits are not the unit's *(existing)* · Conflict resolved by a merge only *(existing)*

### session-pool

- **Round four candidates** → `packages/session-pool/tests/server/launch.test.ts`: Decider sees higher tiers only · Already at the highest tier · Unusable tier answer stays inside the offer · Busy higher tier is waited for
- **Pinned launch** → `packages/session-pool/tests/server/launch.test.ts`: Pin is used · Busy pinned model is waited for · Pinned model disabled while waiting · Pinned model is gone
- **Dispatch facts survive** → `packages/session-pool/tests/server/recovery.test.ts`: Successor keeps the pin
- **Resting a session** → `packages/session-pool/tests/server/resting.test.ts`: Rest and reattach · Restart leaves it resting · Input waits for the reattach · Reattach fails
- **Fix round effort** → `packages/session-pool/tests/server/fix-round-effort.test.ts`: Round five on a flagged model
- **Turn end listeners** → `packages/session-pool/tests/server/pool-listeners.test.ts`: Listener may use the session
- **Launch blocked listeners** → `packages/session-pool/tests/server/pool-listeners.test.ts`: No model for the role · No model while the pool is busy · Eligible models that cannot be used · Unusable while another model is busy · Full slots are not a block
- **Recovery is awaitable** → `packages/session-pool/tests/server/recovery.test.ts`: Waiting for the recovery
- **Interrupted subagents** → `packages/session-pool/tests/server/lifecycle.test.ts`: Interrupt is told apart from a close
- **Continue after a cut turn** → `packages/session-pool/tests/server/cut-turn.test.ts`: Cut turn continues · Idle session is left alone
- **Opening a session** → `packages/session-pool/tests/server/open.test.ts`: Caller chooses the id · Open is idempotent per generation *(existing)* · Orchestrator is refused *(existing)* · Brief is stored bounded *(existing)*
- **Session decision** → `packages/session-pool/tests/server/launch.test.ts`: Attempt history is sent · Decider picks the model *(existing)* · Decision is linked to the session *(existing)* · Every decider fails *(existing)* · No candidate keeps the session pending *(existing)* · Effort is clamped *(existing)* · Unknown agent is not offered for a reviewer *(existing)* · Only unknown agents keep a reviewer pending *(existing)* · Unknown agent still serves writing roles *(existing)* · Next decision uses the changed independence setting *(existing)* · Failed setting read counts as off *(existing)* · Rules fallback honours the setting *(existing)* · Launch request carries the brief and facts *(existing)* · Each candidate carries its own efforts *(existing)* · Launch without a brief *(existing)* · Launch sends the derived signal *(existing)* · Rules fallback sees the risk *(existing)* · Host without a sandbox keeps a reviewer pending *(existing)* · Host without a sandbox still runs writing roles *(existing)*
- **Effort changes at milestones** → `packages/session-pool/tests/server/milestones.test.ts, effort-batch.test.ts`: Milestone waits for the turn boundary *(existing)* · Flagged model is never changed *(existing)* · Chat message never asks *(existing)* · Chat trigger is delivered at once and decided at the step boundary *(existing)* · Triggers of one step make one request *(existing)* · Triggers during a running decision wait for the next boundary *(existing)* · Milestone absorbs pending triggers *(existing)* · Idle session decides at the first boundary of its turn *(existing)* · Failed batch keeps the effort *(existing)* · Subagent triggers are settled as kept *(existing)* · Repeated trigger id makes no request *(existing)* · Undecided trigger after a restart *(existing)* · Same effort sends nothing *(existing)* · Cache loss is measured *(existing)*
- **Usage capture** → `packages/session-pool/tests/server/updates.test.ts`: Implementer usage names its unit · Turn records usage *(existing)*
- **Session lifecycle states and events** → `packages/session-pool/tests/server/lifecycle.test.ts`: Created and failed sessions publish events *(existing)* · Agent exits *(existing)*

### composition-root

- **Fix loop wiring** → `tests/web/composition/fix-loop.test.ts`: Unit built through the app · Five rounds through the app · Loop continues in a new container · Stopped while finishing · Review through the app · Data directory from before the fixloop migrations
