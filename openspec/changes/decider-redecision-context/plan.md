# Decider Re-decision Context Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (decider-system-one, session-pool, decider-tuning) and `design.md`.

**Goal:** An effort re-decision is asked on the session's creation work block (profile, brief, facts, risk signals) plus a bounded timeline since creation and the batch triggers, under one Score scale (rubric v3), with no current effort in the state; tuning compares creation and re-decision scores within one rubric version.

**Architecture:** `EffortDecisionRequest` gains optional typed fields (D1). The pool fills its part (role, current phase, brief, facts, Input/attempt/review events) through a new `ChangeProgress` port and the Input queue (D3, D4); the decider service reads its own records, merges the timeline in a pure domain function and asks the shared Score question (D2, D7). Tuning filters pairs by rubric version and shares by trigger/policy (D10).

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely/SQLite, `@livespec/contracts`, `@livespec/decider-system-one`, `@livespec/session-pool`, `@livespec/usage`, `@livespec/inputs`.

## Global Constraints

- No DB migration, no new dependency, exact versions.
- Domain modules stay pure; `tests/repo/*-guard.test.ts` must pass; `session-pool` must not import `@livespec/usage` or `@livespec/changes`.
- Never store the brief, the timeline or Input texts on a decision record; logs carry ids, part names and error names only.
- Bounds: `TIMELINE_MAX_EVENTS = 20`, `TIMELINE_INPUT_MAX_CHARS = 500`, `WORK_CONTEXT_TIMEOUT_MS = 2000`; reads in parallel.
- `#lib` imports in `apps/web`. TDD: failing test first. Every commit keeps `bun test` of the touched package green. Gate: `bun run check` passes.

## Review Focus

- A main session opened before #171 (no stored brief) gets a milestone → `work: null`, decision proceeds (Task 4 "milestone without a brief sends work null").
- A session whose launch fell back to the rules (no tier score) → the timeline still starts with the creation decision holding the used tier and effort (Task 2 "creation event from a rules session decision").
- A replayed batch (all trigger ids decided) → no record read, no call (Task 2 "replayed batch reads no records").
- An Input whose text is 100 KB → cut to 500 characters before it leaves the pool (Task 4 "long Input text is cut in the pool").
- A port answer after the 2 s timeout → ignored; the request already went out (Task 4 "late progress answer is ignored").

Rubric v3 empties the tier and effort tuning windows until v3 sessions accumulate (samples count only the current version); intended, as for v2.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EffortDecisionRequest` (`packages/contracts/src/ports/decider/port.ts`) | modified | adds `readonly role?: SessionRole; readonly phaseKind?: PhaseKind; readonly brief?: WorkBrief; readonly facts?: WorkFacts; readonly events?: TimelineEvents; readonly timeline?: TimelineEvents` | yes |
| `TimelineEvent` | new | `{ readonly at: Date } & ({ readonly type: "decided"; readonly creation: true; readonly tier?: ModelTier; readonly level: Effort } \| { readonly type: "decided"; readonly creation: false; readonly level: Effort; readonly triggerKinds: readonly EffortTriggerKind[] } \| { readonly type: "attempt"; readonly round: number; readonly outcome: "green" \| "red" } \| { readonly type: "review"; readonly round: number; readonly findings: number } \| { readonly type: "input"; readonly inputClass: string; readonly text: string })` | yes |
| `TimelineEvents` | new | `{ readonly events: readonly TimelineEvent[]; readonly truncated: boolean }` | yes |
| `TIMELINE_MAX_EVENTS`, `TIMELINE_INPUT_MAX_CHARS` (`packages/contracts/src/ports/decider/port.ts`, next to `MAX_FACT_FILES`) | new | `20`, `500` | yes |
| `decidedEvents` (`domain/timeline.ts`) | new | `(session: DecisionRecord \| undefined, efforts: readonly DecisionRecord[]) => readonly TimelineEvent[]` | no |
| `mergeTimeline` (`domain/timeline.ts`) | new | `(decided: readonly TimelineEvent[], caller: TimelineEvents \| undefined, decidedTruncated: boolean) => TimelineEvents` — sort by `at` (stable, `decided` first on ties), creation first, latest `TIMELINE_MAX_EVENTS - 1` others, Input texts cut, `truncated` = any cut | no |
| `RUBRIC_VERSION` / `SESSION_RUBRIC.effortInstruction` (`domain/rubric.ts`) | modified | version `3`; effort `inspect` = `work`, `facts`, `workProfile`, `riskSignals`, `timeline`, `triggers`; focus adds "Judge the care the remaining work needs: let failures and findings in the timeline raise it, and lower it only when the timeline shows the work is simpler than judged." | no |
| Effort wire state (`domain/wire.ts` `effortWire`) | modified | `{ workProfile: { role, phaseKind } \| null, work, facts, riskSignals, timeline: { events (dates ISO), truncated }, triggers }`; question `effort`: Score, rubric levels; omitted below 2 levels | no (System One wire) |
| `DeciderStore.sessionRecords` (`server/ports.ts`) | new | `sessionRecords(sessionId: SessionId, limit: number): Promise<{ readonly session?: DecisionRecord; readonly efforts: readonly DecisionRecord[]; readonly truncated: boolean }>` | yes (store port) |
| `DecisionRecord.rubricVersion` | modified (meaning) | also set on effort records | no |
| `ModeOverview.creationGapByRole` → `creationGap` (`server/tuning-overview.ts`) | modified | `readonly creationGap: readonly { readonly rubricVersion: number; readonly byRole: Readonly<Partial<Record<SessionRole, number>>> }[]`, ordered by version | yes |
| `CreationPair` (`domain/tuning/creation.ts`) | modified | gains `readonly rubricVersion: number` | no |
| `creationGapByVersion` | new | `(pairs: readonly CreationPair[]) => ModeOverview["creationGap"]` | no |
| `isPolicyRecord` (`domain/tuning/triggered.ts`) | new | `(r: DecisionRecord) => boolean` — `kind === "effort" && entry === "rules" && answer !== null` | no |
| `ChangeProgress` (`packages/session-pool/src/server/deps.ts`) | new | `{ phase(changeId: ChangeId): Promise<PhaseKind \| undefined>; outcomes(changeId: ChangeId, since: Date, limit: number): Promise<TimelineEvents> }` (attempt and review events only) | yes |
| `SessionPoolDeps.progress` | new field | `readonly progress: ChangeProgress` | yes |
| `WORK_CONTEXT_TIMEOUT_MS` (`session-pool/src/server/effort-context.ts`) | new | `2000` | no |
| `effortContextOf` (`session-pool/src/server/effort-context.ts`) | new | `(core: PoolCore, rec: SessionRecord, batch: readonly StoredTrigger[], signals: readonly RiskSignal[]) => Promise<Pick<EffortDecisionRequest, "role" \| "phaseKind" \| "brief" \| "facts" \| "events">>` | no |
| `changeProgressOf` (`apps/web/.../composition/change-progress.ts`) | new | `(d: { changes: Pick<ChangeRepository, "get">; facts: Pick<FactRepository, "attemptsOfChange" \| "reviewsOfChange"> }) => ChangeProgress` (deviation, final review I1: narrow reads instead of `list`, which scanned every fact kind across projects; no clock needed) | no |
| `FactRepository.attemptsOfChange`, `FactRepository.reviewsOfChange` (`packages/usage/src/store/fact-repository.ts`) | new (deviation, final review I1) | `(changeId: ChangeId, since: Date, limit: number) => Promise<{ attempts \| reviews: readonly AttemptFact[] \| ReviewFact[]; truncated: boolean }>`, newest `limit` returned oldest first | yes (additive) |
| `DecisionContext` (`decider-system-one/src/server/types.ts`) | modified (deviation) | `Omit<RedecisionInput, "offered"> & …`; the service derives `offered` from `supportedEfforts`, so callers do not supply it | no |
| `effortRequestFor` | modified (deviation) | drops the caller's `events` from the sent request once merged into `timeline` | no |
| `isContextInputKey` (`session-pool/src/server/effort-context.ts`) | new (final review M5) | `(key: string) => boolean`, pinned against the producers by `tests/repo/context-keys.test.ts` | no |

---

## Task 1: Effort request context fields — implements 1

**Covers:** 1.1
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `packages/contracts/src/ports/decider/port.ts`, `packages/contracts/src/index.ts`; Test `packages/contracts/src/ports/decider/validate.test.ts`.

**Interfaces:** Produces `TimelineEvent`, `TimelineEvents`, `TIMELINE_MAX_EVENTS`, `TIMELINE_INPUT_MAX_CHARS`, the new optional request fields. The constants live in contracts because `session-pool` must not import the `@livespec/decider-system-one` root (`tests/repo/session-pool-guard.test.ts`).

- [ ] **Step 1:** Test "effort request with work context validates": `validateEffortDecision({ ...req, role: "main", phaseKind: "build", brief, events: { events: [{ type: "attempt", round: 1, outcome: "red", at }], truncated: false } }, { effort: "high", reason: "r" })` is ok; without the fields it is ok; `TIMELINE_MAX_EVENTS` is 20 and `TIMELINE_INPUT_MAX_CHARS` 500. Run `bun run typecheck` → FAIL (unknown fields and exports).
- [ ] **Step 2:** Add the types and fields; export them. Run the test → PASS; `bun run typecheck` → clean. Commit `feat(contracts): optional work context and timeline on the effort decision request`.

---

## Task 2: Decider rubric v3, timeline and Score effort question — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:** Modify `packages/decider-system-one/src/domain/rubric.ts`, `domain/rubric.test.ts`, `domain/wire.ts`, `domain/wire.test.ts`, `src/index.ts`, `server/ports.ts`, `store/sqlite-store.ts`, `fakes/memory-store.ts`, `testing/store-contract.ts`, `server/requests.ts`, `server/effort-decision.ts` (deps gain `logger`), `server/decider-list.ts`, `server/effort-decision.test.ts`, `server/effort-record.ts`, `server/decider-list.e2e.test.ts`, `server/system-one-client.test.ts`, `server/session-decision.test.ts` (line 329 `toBe(2)` → `RUBRIC_VERSION`), `domain/redecision.ts`, `domain/redecision.test.ts`, `server/types.ts` (check), `store/sqlite-store.test.ts` (counting variant); Create `domain/timeline.ts`, `domain/timeline.test.ts`.

**Interfaces:** Consumes Task 1 types and constants. Produces `decidedEvents`, `mergeTimeline`, `DeciderStore.sessionRecords`, rubric v3, effort records with `rubricVersion`, `effortRequestFor(req, ctx, timeline)`.

- [ ] **Step 1 (rubric):** `rubric.test.ts`: `version is 3`; add a verbatim `RUBRIC_V2` copy (as `RUBRIC_V1`) and tests "version 2 fingerprint stays pinned" (`sha(RUBRIC_V2) == FINGERPRINTS[2]`) and "version 2 and 3 keep the version 1 levels"; `FINGERPRINTS` adds v3; the `instructions inspect…` test expects effort `inspect` `work`, `facts`, `workProfile`, `riskSignals`, `timeline`, `triggers` and a focus containing "timeline"; tier `inspect` unchanged. In `server/session-decision.test.ts:329` use `RUBRIC_VERSION`; grep `tests/` and `packages/` for other rubric-version literals. Run → FAIL. Edit `rubric.ts`, pin v3. Run `bun test packages/decider-system-one` → PASS. Commit `feat(decider-system-one): rubric version 3 names the timeline`.
- [ ] **Step 2 (timeline):** `timeline.test.ts`: "orders decisions and outcomes" (spec times 09:00–09:41 → creation, attempt, input, review, gate decision); "bounded and keeps the creation decision" (creation + 14 decided + 12 caller → creation + latest 19, `truncated`); "caller truncation is kept" (5 caller cut + creation → 6, `truncated`); "input text is cut" (3000 → 500); "creation event from a rules session decision" (session record entry `rules`, tier used `deep`, effort `high` → creation event `deep`/`high`); "creation event falls back to the answer" (no effort block, answer effort `medium`, tier requested `broad` → `broad`/`medium`); "session record without effort or answer gives no creation event" (`noCandidateDraft` shape); "no session record, no creation event"; "decided truncation marks the timeline" (creation + 30 decided, `decidedTruncated` true → creation + latest 19, `truncated`). Run → FAIL. Implement `domain/timeline.ts`. Run → PASS. Commit.
- [ ] **Step 3 (wire):** In the same commit update the wire-level assertions on the old effort state and Choice effort answer (`wire.test.ts` ~lines 289–345 and 515–567, `system-one-client.test.ts`, `decider-list.e2e.test.ts`) to the Score shape; `DeciderPort`-level scripted answers (`answerNext("effort", …)`) stay. Loosen `effortLevels` to `(r: { offeredEfforts })`; `facts` is `null` when the request has none, else `factsState(r.facts)`; `workProfile` is `null` without a role, else `{ role, phaseKind: r.phaseKind ?? null }`; the session state gains `timeline: { events: [], truncated: false }` and `triggers: []`. New `wire.test.ts` tests: "effort request asks the rubric Score question" (same instruction and levels as a session request with the same offer); "effort state carries brief and profile, no target mix or current effort" (keys exactly `workProfile`, `work`, `facts`, `riskSignals`, `timeline`, `triggers`); "absent parts are null, empty timeline"; "one offerable level sends no effort question"; "effort answer read by level index"; "effort answer without probabilities is invalid"; "session state holds an empty timeline and no triggers" (replaces `wire.test.ts:321` "session state carries no triggers"; grep `session-decision.test.ts` and `decider-list.e2e.test.ts` for whole-state `toEqual` and adapt). Run → FAIL. Implement `effortWire`/`effortFrom` reusing `effortLevels`, `factsState`, `riskSignalState`, `readLevels`. Run `bun test packages/decider-system-one` → PASS. Commit.
- [ ] **Step 4 (store):** `testing/store-contract.ts`: "records of a session": 3 efforts → session + 3, not truncated; 25 with limit 20 → latest 20 in time order, truncated, triggers loaded; SQLite counting variant "same query count for 3 and 300". Run → FAIL. Implement (`limit + 1` on `decider_decisions_session`, triggers in one query). Run → PASS. Commit.
- [ ] **Step 5 (service):** `effort-decision.test.ts`: "timeline of decisions and caller events reaches the entry"; "failed record read does not block" (store throws → no `decided` events, caller events kept, warning with error name, decision recorded); "replayed batch reads no records"; "no session, no record read"; "effort record keeps the rubric version" (answered and kept → `RUBRIC_VERSION`); "risk floor still applies after the Score answer" (signal `migration`, answer maps to `low` → `high`). Run → FAIL. Also "fix round five reads no records". Implement: read in `askBatch` (not in `decideBatch`, so fix-round-5 and single-level paths read nothing) when `ctx.sessionId` is set; `effortRequestFor(req, ctx, timeline)` takes the merged timeline; `baseDraft` sets `rubricVersion`; a session record without effort data gives no creation event. Run → PASS. Commit.
- [ ] **Step 6 (single level):** Tests "single offered effort makes no call" (offer `high`, current `high`, `chat` → 0 calls, record entry `rules`, answer `{ effort: "high", reason: "single offered level" }`, no-op, trigger decided; repeat replays) and "single offered effort below the current level" (signal `migration`, current `xhigh`, offer `medium` → `medium`, no floor). Also "no offerable effort keeps the level" (offer `max` only → `keep` outcome with empty `recordId`, no call, no record) and "fix round five wins over a single offered level" (fix round 5, offer `high`, supports `max` → `max`). Run → FAIL. Implement as a pure rule in `domain/redecision.ts` (`decideRedecision` gains `offered: readonly Effort[]`, checked after fix round 5 and the eligibility keeps: none → `keep` "no offerable effort", one → `fixed` with that level and reason `single offered level`; the `fixed` outcome gains `reason`), tested in `domain/redecision.test.ts`; `decideBatch` passes the reason to `fixedBatch`. Run `bun test packages/decider-system-one` → PASS. Commit.

---

## Task 3: Tuning per rubric version and trigger-based shares — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 2

Runs after Task 2: its filters read `RUBRIC_VERSION` (3 after Task 2) and the `rubricVersion` that effort records carry only after Task 2.

**Files:** Modify `packages/decider-system-one/src/domain/tuning/creation.ts`, `creation.test.ts`, `triggered.ts`, `mix.ts`, `mix.test.ts`, `cut-set-step.ts`, `revert-check.ts`, `revert.test.ts`, `guard.test.ts`, `server/tuning-overview.ts`, `server/tuning-overview.test.ts`, `testing/tuning-records.ts` (`milestoneRecord` takes `rubricVersion?: number | null`, default `RUBRIC_VERSION`, `null` = absent).

**Interfaces:** Produces `creationGapByVersion`, `isPolicyRecord`, `ModeOverview.creationGap`. Tests use `RUBRIC_VERSION`, never a literal, for the current version; older fixtures pass `rubricVersion: null`.

- [ ] **Step 1:** In the same commit, `testing/tuning-records.ts` `milestoneRecord` defaults `rubricVersion` to `RUBRIC_VERSION` (`null` = absent), so existing `guard.test.ts`/`step.test.ts` pairs keep pairing. `creation.test.ts`: "pairs only within one rubric version" (session `null` + trigger current → no pair); "gap per rubric version" (version-0 pair 0.2→1.4, current pair 0.8→1.0 → `[{ rubricVersion: 0, byRole: { main: 1.2 } }, { rubricVersion: RUBRIC_VERSION, byRole: { main: 0.2 } }]`). Run → FAIL. Implement. Run → PASS. Commit.
- [ ] **Step 2:** `guard.test.ts`: "older rubric pairs do not count" (10 raised pairs, session and trigger `null`, lowering due → pair checks alone) and "current rubric pairs count" (10 current pairs, 4 raised, `raisedMax` 30 → blocked); `revert.test.ts` "no current-version pairs cause no revert" (lowering applied, quality unchanged, only version-0 pairs → cuts stay). Filter by `RUBRIC_VERSION` in `cut-set-step.ts`, `revert-check.ts` and the overview `sharesOf`. Run → PASS. Commit.
- [ ] **Step 3:** `mix.test.ts`: "shares ignore records without a trigger" and "policy decisions count in no share" (3 answered, one of them a no-op, + 1 kept + fix-round-5 with `chat` + single-level with `gate` → counted are the 3 answered and the kept one: rules-fallback effort part 1/4, no-op 2/4). Run → FAIL. Implement with `isTriggered` and `isPolicyRecord`. Run → PASS. Commit.
- [ ] **Step 4:** `tuning-overview.test.ts`: `creationGap` per version ("Overview of a mode", "Chat decision counts in the creation gap"). Run `bun test packages/decider-system-one` → PASS. Commit `feat(decider-system-one): tune on pairs of one rubric version`.

---

## Task 4: Session pool work context and events — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:** Modify `packages/session-pool/src/server/deps.ts`, `server/effort-ask.ts`, `server/index.ts`, `testing/testbed.ts`, `testing/index.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts` (a temporary `progress` that answers no phase and no outcomes, replaced in Task 5, so typecheck stays green); Create `server/effort-context.ts`, `server/effort-context.test.ts`, `testing/fake-change-progress.ts`; Test `server/milestones.test.ts`.

**Interfaces:** Consumes Task 1 types and `TIMELINE_MAX_EVENTS`, `TIMELINE_INPUT_MAX_CHARS` from Task 2. Produces `ChangeProgress`, `SessionPoolDeps.progress`, `effortContextOf`, `FakeChangeProgress` (`{ phaseOf: Map<ChangeId, PhaseKind>; outcomesOf: Map<ChangeId, TimelineEvents>; failNext(part: "phase" | "outcomes"): void; hangNext(part: "phase" | "outcomes"): void; calls: number }`).

- [ ] **Step 0:** Add the `ChangeProgress` type and the required `progress` dep, `FakeChangeProgress`, its testbed wiring (`bed.progress`) and the temporary binding in `wire-sessions.ts`. Run `bun run typecheck` → clean.
- [ ] **Step 1:** `effort-context.test.ts` for `effortContextOf`: "milestone request carries the launch brief" (opened in `define` with brief `B`, change now `build` → `B`, `main`, `build`); "milestone without a brief sends work null" (no `brief`); "outcomes since creation" (`since` = `rec.createdAt`, limit 20, events passed through); "inputs without the context and the batch" (context `instruction` key `change:<id>:context` from `contextKey`, a plain `instruction`, a queued undelivered `signal`, a `chat`-triggered one in the batch → only the plain one); "shaping context is left out" (key `shaping:<id>:context:<session>` from `shapingContextKey`); "facts as at launch" (implementer work with a migration file → `facts.risky` true, as `withRisk`); "long Input text is cut in the pool" (100 000 → 500); "shaping session sends inputs and no outcomes" (port calls 0, stored phase); "sources are bounded with a flag" (25 Inputs → latest 20, `truncated`); "excluded inputs do not count toward the bound" (context + 20 delivered + 1 batch Input → 20 events, not cut, exclusions applied before the cut); "failed progress read keeps the stored phase" (warning names `phase`); "failed input read keeps the decision" (queue `list` throws → no `input` events, warning names `inputs`); "hanging progress read is a failure" (advance the testbed `timers` by `WORK_CONTEXT_TIMEOUT_MS`); "late progress answer is ignored". Run → FAIL.
- [ ] **Step 2:** Implement `effortContextOf(core, rec, batch, signals)` (signals from `sessionRiskSignals`, already computed in `askEffort`): three reads in `Promise.all`, each raced against `deps.timers.after` (late → warning `timeout`); `facts: workFactsOf(withRisk(rec.work, signals), rec.priority)` as `launch-decision.ts` does; missing phase → stored phase without a warning; Input events from `deps.queue.list({ sessionId }, { states: ["delivered", "read", "acknowledged"] })` sorted by `enqueuedAt`, without the keys `contextKey`-shaped (`change:<id>:context`) and `shapingContextKey`-shaped (`shaping:<id>:context:<session>`) and without the `inputId`s of the sent triggers. Run → PASS.
- [ ] **Step 3:** In `effort-ask.ts`, hoist `sessionRiskSignals(core, rec)` into a local used for both `ctx.riskSignals` and `effortContextOf`, then spread the context into the request. Grep session-pool tests asserting whole effort requests (`effort-batch.test.ts`, `milestones.test.ts`) and adapt them. `milestones.test.ts`: "milestone of a main session sends the stored brief to the decider transport". Run `bun test packages/session-pool` → PASS. Commit `feat(session-pool): send the work context and events with effort requests`.

---

## Task 5: Composition binding and end-to-end check — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:** Create `apps/web/src/lib/server/composition/change-progress.ts`, `tests/web/composition/change-progress.test.ts`; Modify `apps/web/src/lib/server/composition/wire-sessions.ts`, `tests/web/composition/milestones.test.ts`.

**Interfaces:** Consumes `ChangeProgress` (Task 4), `createFactRepository` from `@livespec/usage`, `sqliteChangeRepositories` from `@livespec/changes`.

- [ ] **Step 1:** `change-progress.test.ts`: `phase` → kind of a `started` change's phase, `undefined` for not started or unknown; `outcomes` → attempt and review events of that change with `at >= since`, latest `limit`, `truncated` when 25 exist and limit is 20; other changes excluded. Run → FAIL. Implement with `FactRepository.list({ from: since, to: new Date(clock.now().getTime() + 1), changeId })`. Run → PASS.
- [ ] **Step 2:** Replace the temporary binding in `wire-sessions.ts` `poolOf`: `progress: changeProgressOf({ changes: sqliteChangeRepositories(r.resolve(StoreToken)), facts: createFactRepository(r.resolve(StoreToken)), clock: r.resolve(ClockToken) })`.
- [ ] **Step 3:** `milestones.test.ts` "phase milestone request carries the launch brief": keep `setup()` (the creation decision is a rules decision, since the entry is added after the session is idle); give that test its own `systemOneTransport.fetch` that records each request body and answers 500, so the effort decision is kept. After `plan` → `build`, the recorded effort request's state holds the launch `work` (as stored on the session), `workProfile.phaseKind` `build`, a `timeline` whose first event is the creation decision with the session's tier and effort, no `currentEffort`, and an `effort` question of type `score`. Run `bun test tests/web/composition` → PASS. Commit `feat(web): bind change progress for effort re-decisions`.
- [ ] **Step 4:** Run `bun run check` → all steps pass; fix and commit.

---

## Scenario → test

decider-system-one:
- Offered efforts end at xhigh, Candidates pass through unchanged, Three questions are asked, Risk questions are asked too, Signals are sent with their meaning, not their paths, Unknown signal name is dropped, Effort request carries signals and no risk question, Independence setting is sent as context, Context without the setting reads as off, Answer naming the implementer's model stays final, Probabilities are read from the answer, Brief and facts reach the entry, No brief is sent as null, Files are capped, Fix round sent in words, Target mix is not sent, Effort request carries the batch, Trigger text and count are bounded → existing `domain/wire.test.ts`, `domain/context.test.ts`, `server/decisions.test.ts` ("Offered efforts end at xhigh"), `server/session-decision.test.ts`, `server/effort-decision.test.ts` (wire-level effort ones updated in Task 2 Step 3)
- Re-decision carries the creation brief → Task 2 Step 3 "effort state carries brief and profile, no target mix or current effort"
- Timeline orders decisions and outcomes → Task 2 Step 2 "orders decisions and outcomes"
- Timeline is bounded and keeps the creation decision → Task 2 Step 2
- Caller truncation is kept → Task 2 Step 2
- Input text is cut → Task 2 Step 2
- Failed record read does not block → Task 2 Step 5
- Effort request without context parts → Task 2 Step 3 "absent parts are null, empty timeline"
- Effort request asks a Score question → Task 2 Step 3
- Effort answer without probabilities is invalid → Task 2 Step 3 "effort answer without probabilities is invalid"
- Older decisions cut by the read mark the timeline → Task 2 Step 2 "decided truncation marks the timeline"
- Decision recorded and published, Rules decision is published, Effort record keeps the data for tuning, Records keep mode, role and milestone kind, Records keep mode, role and trigger kinds, Stored milestone becomes a trigger, Decisions of a mode in one query, Failing bus does not fail the decision, Event without a tier move, Record without a brief, Record keeps the risk data → existing `server/session-decision.test.ts`; Older records read without risk data → existing `testing/store-contract.ts:413` "a risk block with and without a floor round trips and its absence stays absent" (the absent case); the others → existing `server/decisions.test.ts`, `server/decision-events.test.ts`, `server/session-decision.test.ts`, `testing/store-contract.ts`, `store/migrations.test.ts`
- Record keeps the rubric version and brief length → existing `server/session-decision.test.ts` (value `RUBRIC_VERSION`)
- Effort record keeps the rubric version → Task 2 Step 5
- Records of a session in fixed queries → Task 2 Step 4
- Tier and effort are Score questions, Version 1 is kept in the fingerprints → `domain/wire.test.ts`, `domain/rubric.test.ts` (Task 2 Step 1)
- Creation and re-decision share the effort question → Task 2 Step 3
- Effort instruction names the timeline → Task 2 Step 1
- Rubric version 1 anchors, Levels are anchored and ordered, Only offered levels are sent, Version 2 keeps the levels, Version 3 keeps the levels → `domain/rubric.test.ts`, `domain/wire.test.ts` (Task 2 Step 1)
- Single offered effort is not asked → existing `domain/wire.test.ts`
- Single offered effort at a re-decision, Single offered effort below the current level, No offerable effort keeps the level, Fix round five wins over a single offered level → Task 2 Step 6 (`domain/redecision.test.ts` and `server/effort-decision.test.ts`)
- Edit without a version bump fails → Task 2 Step 1

session-pool:
- Milestone request carries the launch brief → Task 4 Step 1 + Task 5 Step 3
- Inputs are sent without the context and the batch → Task 4 Step 1
- Outcomes since creation are sent → Task 4 Step 1 + Task 5 Step 1
- Shaping session sends Inputs and no outcomes → Task 4 Step 1
- Sources are bounded with a flag → Task 4 Step 1 + Task 5 Step 1
- Failed progress read keeps the decision → Task 4 Step 1
- Hanging progress read is a failure → Task 4 Step 1
- Failed Input read keeps the decision → Task 4 Step 1 "failed input read keeps the decision"
- Excluded Inputs do not count toward the bound → Task 4 Step 1 "excluded inputs do not count toward the bound"

decider-tuning:
- Lowering applied after the guard holds, Quality blocks a lowering, Too few units blocks a lowering → existing `domain/tuning/guard.test.ts`, `step.test.ts`
- Older rubric pairs do not count in the raised share, Current rubric pairs count in the raised share → Task 3 Step 2
- Overview of a mode, Chat decision counts in the creation gap → Task 3 Step 4
- Gap per rubric version, Versions are never paired across → Task 3 Step 1
- Shares ignore records without a trigger, Policy decisions count in no share → Task 3 Step 3
- Worse quality reverts, Stable quality keeps the lowering → existing `domain/tuning/revert.test.ts`
- No current-version pairs cause no revert → Task 3 Step 2 "no current-version pairs cause no revert" (`revert.test.ts`)
