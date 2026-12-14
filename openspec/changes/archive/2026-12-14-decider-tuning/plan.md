# Decider Tuning Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Tune the stored effort cut points, tier cut points and `lowerMargin` per mode from recorded decisions, keeping the changes bounded, visible and reversible, as `specs/decider-tuning/spec.md` defines.

**Architecture:** The pure `packages/decider-system-one/src/domain/tuning/` turns decision records, history, targets, policy and quality signals into exactly one planned action per step (`planStep`). `server/tuning.ts` reads the store, runs the plan on its own queue, writes through the validated store methods, appends history and publishes `decider.tuned`. `usage-metrics` gains per-effort and per-tier builder groups, and the composition root adapts them to a `QualitySignals` port.

**Tech Stack:** TypeScript on Bun, `bun:test`, Kysely on SQLite (`@livespec/store` migrations), valibot-free validation via `Result`, `@livespec/di` composition.

## Global Constraints

- Bun only; exact versions; no new dependency.
- `domain/` imports only `@livespec/contracts`, `@livespec/decider` and relative paths. It makes no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.` call (guard `tests/repo/decider-system-one-guard.test.ts` scans `src/domain/` recursively).
- Instants come from the injected `Clock`, ids from the `IdGenerator`, logs and spans from `Logger` / `Tracer`.
- Tuned values are written only through the store's validated parameter writes (`saveParameters` / `saveTierParameters`, or `commitTuning`, which applies the same validation). Seeding never overwrites.
- Policy seed: `window` 500, `minWindow` 100, `cooldown` 100, `band` 5, `frontierBand` 1, `anchor` 0.75, `qualityGap` 10, `roundsGap` 0.5, `minUnits` 20, `raisedMax` 20, `flipFlopMax` 10, `marginStep` 0.05, `marginMax` 0.3.
- Effort target seed: 10/30/40/20 in every mode. Tier target seed: `budget` 50/40/10/0, `standard` 20/53/26/1, `premium` 0/50/47/3.
- Lint is strict for production code. Any suppression needs an owner-approved `lint/exceptions.json` entry, so ask first.
- English for code, comments and commits; TDD for every task.

## Review Focus

1. **Tied scores** (many identical Jev scores give equal cuts): expect no write, no crash, one warning per window content, and the next-ranked set still tuned. Tests: Task 5 `tied set does not starve others`, Task 7 `tied cuts log once`.
2. **A mode with no decisions, or `frontier` never offered:** expect no change, `frontierMin` kept, and an overview with zero-sized windows. Tests: Task 4 `Few frontier-offered samples`, Task 7 `overview of an empty mode`.
3. **Owner edit, or a change of the other parameter, between a lowering and its revert check:** expect the revert skipped only when the lowered parameter's own fields changed. A margin change never touches cuts. Tests: Task 5 `revert skipped after owner edit`, Task 7 `margin undo keeps cuts`.
4. **Floating-point cuts** (`0.03 × k`, `0.1 + 0.05`): expect cuts compared with `EPS = 1e-9` in the domain and stored rounded to 3 decimals, and the margin rounded to 2 decimals. Tests: Task 4 `Known window`, `margin rounding`.
5. **Disposal while a step is queued:** expect disposal to await `idle()` before the store closes, with no write after close. Test: Task 8 `disposal drains tuning`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppEventPayloads["decider.tuned"]` | new | `{ readonly parameter: TuningParameter; readonly mode: ProjectMode; readonly cause: TuningCause; readonly line: string }` | yes |
| `TuningParameter`, `TuningCause` (`@livespec/contracts`, next to the app catalog) | new | `"effort-cuts" \| "tier-cuts" \| "lower-margin"`; `"tune" \| "revert" \| "undo" \| "user" \| "drift"` | yes |
| `quantileAt`, `frontierCut` (`@livespec/decider`) | modified (exported) | `quantileAt(sorted: readonly number[], percent: number): number`; `frontierCut(sorted: readonly number[], broadMax: number, cap: number): number` | yes |
| `UnitMetrics` (`@livespec/usage`) | modified | adds `byBuilderEffort: readonly BuilderGroup<Effort>[]` and `byBuilderTier: readonly BuilderGroup<ModelTier>[]`. `byBuilder` is unchanged. `BuilderGroup<K> = { key: K \| null; units: number; firstAttemptGreenRate?: number; roundsPerUnit?: number; findingsPerUnitReview?: number; meanCostPerUnit: CostSummary \| "none" }` | yes |
| `DecisionRecord` | modified | adds `readonly mode?: ProjectMode; readonly role?: SessionRole; readonly milestoneKind?: "phase" \| "gate" \| "answer"` | yes |
| Migration `202612230000_deciders_tuning_columns` | new | `decider_decisions` gains `mode`, `role`, `milestone_kind` (text, nullable); indexes `decider_decisions_tuning (mode, occurred_at)` and `decider_decisions_session (session_id, occurred_at)` | no |
| Migration `202612230001_deciders_tuning_tables` | new | `decider_tuning_targets(mode, kind, shares json, set_at)` PK `(mode, kind)`; `decider_tuning_policy(id integer pk check (id = 1), policy json)`; `decider_tuning_state(parameter, mode, state json)` PK `(parameter, mode)`; `decider_tuning_history(id pk, parameter, mode, cause, applied integer, from_value json, to_value json, at, metrics json, reverts_id, line)` with index `(parameter, mode, at)` | no |
| `DeciderStore.listTuningDecisions` | new | `(mode: ProjectMode, limit: number) => Promise<readonly DecisionRecord[]>`: the latest `limit` session decisions of `mode` plus every effort decision of their sessions, in time order, in two SQL queries (the second filters by a subquery, never a bound id list) | yes |
| `DeciderStore` (tuning data) | new | `getTargets(): Promise<readonly TargetMix[]>`; `saveTargets(t: TargetMix): Promise<Result<void, DomainError<"invalid-targets">>>`; `getPolicy(): Promise<TuningPolicy>`; `savePolicy(p): Promise<Result<void, DomainError<"invalid-policy">>>`; `getTuningStates(): Promise<readonly TuningState[]>`; `listHistory(q: { mode?: ProjectMode; parameter?: TuningParameter; limit: number }): Promise<readonly TuningHistoryEntry[]>` (newest first); `findHistory(id: string): Promise<TuningHistoryEntry \| undefined>`; `commitTuning(w: TuningWrite): Promise<Result<void, DomainError<"invalid-parameters">>>`, one transaction that validates and saves `w.effort` / `w.tier` when present, appends `w.entries` and upserts `w.states`; nothing is written on `invalid-parameters`. `seed()` also writes missing targets and policy | yes |
| `TuningWrite` | new | `{ effort?: EffortParameters; tier?: TierParameters; entries: readonly TuningHistoryEntry[]; states: readonly TuningState[] }` (both parameter kinds may be written in one commit, for example an owner edit of cuts and margin) | yes |
| `domain/tuning/types.ts` (all below) | new | owned by Task 4 | — |
| `TargetMix`, `TargetDraft` | new | `TargetMix = { mode: ProjectMode; kind: "effort"; shares: Readonly<Record<"low"\|"medium"\|"high"\|"xhigh", number>>; setAt: Date } \| { mode; kind: "tier"; shares: Readonly<Record<"basic"\|"broad"\|"deep"\|"frontier", number>>; setAt: Date }`; `TargetDraft` = the same union without `setAt` (distributive) | yes |
| `TuningPolicy` | new | `{ window; minWindow; cooldown; band; frontierBand; anchor; qualityGap; roundsGap; minUnits; raisedMax; flipFlopMax; marginStep; marginMax }`, all `number` | yes |
| `TunedValue` | new | `{ lowMax: number; mediumMax: number; highMax: number } \| { basicMax?: number; broadMax: number; frontierMin?: number } \| { lowerMargin: number }`: only the parameter's own fields. `applyTunedValue(parameter, stored, value)` (in `types.ts`) replaces exactly that parameter's keys, so an absent `basicMax` / `frontierMin` in `value` makes it absent | yes |
| `TuningState` | new | `{ parameter: TuningParameter; mode: ProjectMode; lastChangeAt?: Date; pending?: { at: Date; reason?: string }; drift?: { reason: string }; awaitingCheck?: { entryId: string; at: Date }; rejectedMargin?: number; lastRefused?: string }` | yes |
| `TuningHistoryEntry` | new | `{ id: string; parameter: TuningParameter; mode: ProjectMode; cause: TuningCause; applied: boolean; from: TunedValue; to: TunedValue; at: Date; metrics: TuningMetrics; revertsId?: string; line: string }` | yes |
| `TuningMetrics`, `GuardSnapshot` | new | `TuningMetrics = { distance?: number; mix?: Readonly<Record<string, number>>; guard?: GuardSnapshot; flipFlopShare?: number; reason?: string }`; `GuardSnapshot = { pairs: readonly { lower: string; higher: string; lowerGreen?: number; higherGreen?: number; lowerRounds?: number; higherRounds?: number; lowerUnits: number; higherUnits: number }[]; raisedShare?: number }` | yes |
| `QualityReport`, `QualityGroup<K>` | new | `QualityGroup<K> = { key: K \| null; units: number; firstAttemptGreenRate?: number; roundsPerUnit?: number; findingsPerUnitReview?: number; meanCostNanoUsd?: number }`; `QualityReport = { byEffort: readonly QualityGroup<Effort>[]; byTier: readonly QualityGroup<ModelTier>[]; stuckCount: number; cacheLossesByModel: readonly { modelId: string; losses: number }[] }` (no import of `@livespec/usage`) | yes |
| `StepInput` | new | `{ now: Date; policy: TuningPolicy; seeds: { effort: readonly EffortParameters[]; tier: readonly TierParameters[] }; modes: readonly ModeInput[]; states: readonly TuningState[]; awaiting: readonly TuningHistoryEntry[]; quality?: { guard?: QualityReport; revert: Readonly<Record<string, QualityReport>> }; qualityFailed?: boolean }`; `ModeInput = { mode: ProjectMode; effort: EffortParameters; tier: TierParameters; targets: { effort: TargetMix; tier: TargetMix }; decisions: readonly DecisionRecord[] }` | no |
| `StepPlan` | new | `{ records: readonly StateAction[]; change?: ChangeAction; needQuality: boolean }`. `StateAction = { kind: "pending" \| "clear-pending" \| "drift" \| "refused" \| "checked"; parameter; mode; reason: string; key?: string; metrics?: TuningMetrics }`; `ChangeAction = { parameter; mode; to: TunedValue; cause: "tune" \| "revert"; revertsId?: string; metrics: TuningMetrics }` | no |
| `QualitySignals` (port, defined in `server/quality-signals.ts`, importing `QualityReport` from `domain/tuning/types.ts`), `InMemoryQualitySignals` (`fakes`) | new | `builderQuality(span: { from: Date; to: Date }): Promise<Result<QualityReport, DomainError<"unavailable">>>`; the fake class has `set(report)`, `fail()` and `calls` | yes |
| `TuningService` | new | `step(): Promise<void>`; `idle(): Promise<void>`; `attach(bus: EventBus): () => void`; `undo(id): Promise<Result<TuningHistoryEntry, DomainError<"not-latest" \| "not-found">>>`; `editEffortParameters(p: EffortParameters): Promise<Result<void, DomainError<"invalid-parameters">>>`; `editTierParameters(p: TierParameters): …same`; `setTargets(t: TargetDraft): Promise<Result<void, DomainError<"invalid-targets">>>`; `setPolicy(p): Promise<Result<void, DomainError<"invalid-policy">>>`; `history(q: { mode?: ProjectMode; limit: number }): Promise<readonly TuningHistoryEntry[]>`; `overview(): Promise<TuningOverview>` | yes |
| `TuningServiceDeps` | new | `{ store: DeciderStore; quality: QualitySignals; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer }` | yes |
| `TuningOverview` | new | `{ modes: readonly ModeOverview[]; quality?: QualityReport }`. `ModeOverview = { mode; effort: EffortParameters; tier: TierParameters; targets: { effort: TargetMix; tier: TargetMix }; windows: { effort: number; tier: number; frontierOffered: number }; mix: { effort: Readonly<Record<string, number>>; tier: Readonly<Record<string, number>>; tierByRole: Readonly<Partial<Record<SessionRole, Readonly<Record<string, number>>>>> }; states: readonly TuningState[]; shares: { rulesFallback: number; noop: number; flipFlop?: number; raisedAtNextMilestone?: number; loweredAtNextMilestone?: number }; creationGapByRole: Readonly<Partial<Record<SessionRole, number>>> }` | yes |
| `TuningServiceToken`, `TuningLifecycleToken` (`apps/web` composition) | new | `token<TuningService>("TuningService")`; `token<{ detach(): void }>("TuningLifecycle")` | no |

---

## Task 1: Contracts and shared helpers — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/app-catalog.ts`, `packages/contracts/src/index.ts`, `packages/decider/src/rules/cutpoints.ts`, `packages/decider/src/index.ts`
- Test: `packages/contracts/src/events/app-catalog.test.ts`, `packages/decider/src/rules/cutpoints.test.ts`

**Interfaces:**
- Produces: `TuningParameter`, `TuningCause`, the `decider.tuned` payload, and the exported `quantileAt` / `frontierCut`.

- [ ] **Step 1:** In `app-catalog.test.ts`:
  - update the closed-list assertion to `["app.settings-changed","pools.changed","forge.connection-changed","usage.settings-changed","decider.tuned"]`;
  - update the size check to 5;
  - add a `decider.tuned` case to the exhaustive switch;
  - add a sample `{ parameter: "effort-cuts", mode: "standard", cause: "tune", line: "x" }` typed as `AppEvent`.
- [ ] **Step 2:** Run `bun test packages/contracts`. Expected: FAIL.
- [ ] **Step 3:** Add the payload, the two types and the key in `APP_EVENT_TYPE_KEYS`, and export the types from the root. Run `bun run typecheck` and fix any other exhaustive switch.
- [ ] **Step 4:** In `cutpoints.test.ts`, add `quantileAt([0.1,0.2,0.3,0.4], 50)` → `0.2`, and `frontierCut` over the sorted 100 values `k / 100` for k = 1..100 with `broadMax` 0.5 and cap 3 → `0.98`. Add `export` to both functions in `cutpoints.ts` and re-export them from `index.ts`; the bodies stay unchanged.
- [ ] **Step 5:** Run `bun test packages/contracts packages/decider && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(contracts): add the decider.tuned app event and export the position helpers`.

---

## Task 2: Usage metrics per builder effort and tier — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/usage/src/domain/metrics/unit-rounds.ts`, `packages/usage/src/domain/metrics/index.ts`, `packages/usage/src/test-support/metrics-fixtures.ts`
- Test: `packages/usage/src/domain/metrics/unit-rounds.test.ts`

**Interfaces:**
- Consumes: `UsageRecord.effort` / `.tier`, `AttemptFact`, the `review.finished` facts of `WorkflowFacts`, and `costOf`.
- Produces: `UnitMetrics.byBuilderEffort` / `byBuilderTier` (contract). `byBuilder` is unchanged, so the existing `toEqual` tests stay as they are.

Rules:
- A unit's group is its round-1 builder's effort or tier (`null` when there is no builder).
- The units are those with a round-1 attempt fact in the window (the same set as the rates).
- `findingsPerUnitReview` is the mean `findings` of the `review.finished` facts with that `unitId`; it is absent when there are none.
- `meanCostPerUnit` is `sumCosts` over the group's units' window records, `nanoUsd / units` rounded half up as in `costPerMergedChange`, keeping `partial` / `unpriced`. It is `"none"` when the group has no record.

- [ ] **Step 1:** Add a `reviewFact` builder to `metrics-fixtures.ts`. Extend `run()` with an optional `reviews` argument (default `[]`).
- [ ] **Step 2:** Write the test `rates per builder effort and tier`:
  - U1 builder at `medium`/`broad`, green;
  - U2 at `high`/`deep`, red;
  - expect `byBuilderEffort` to equal `[{key:"medium",units:1,firstAttemptGreenRate:1,roundsPerUnit:1,meanCostPerUnit:…},{key:"high",units:1,firstAttemptGreenRate:0,…}]`, sorted by key, and `byBuilderTier` likewise.
- [ ] **Step 3:** Write the test `findings and cost per builder group`:
  - U1 and U2 both at `medium`;
  - reviews with 2 and 0 findings;
  - records costing 3 USD and 1 USD;
  - expect `{units:2, findingsPerUnitReview:1, meanCostPerUnit:{status:"priced", nanoUsd:2_000_000_000}}`;
  - add one unpriced record, then expect `status` `partial`.
- [ ] **Step 4:** Run `bun test packages/usage`. Expected: FAIL.
- [ ] **Step 5:** Implement:
  - add `effort` to the internal `Builder` (`byBuilder` output unchanged);
  - add a pure helper `groupsBy(stats, keyOf, reviews, costOf)` in `unit-rounds.ts`, so it is not inlined into `unitMetrics`;
  - pass `facts.reviews` from `computeWorkflowMetrics`.
- [ ] **Step 6:** Run `bun test packages/usage && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(usage): report unit rates, findings and cost per builder effort and tier`.

---

## Task 3: Decision records keep mode, role and milestone kind — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify:
  - `packages/decider-system-one/src/domain/records.ts`
  - `src/server/session-record.ts`, `src/server/effort-record.ts`
  - `src/store/migrations.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/parse-stored.ts`, `src/store/sqlite-store.ts`
  - `src/fakes/memory-store.ts`, `src/server/ports.ts`, `src/testing/store-contract.ts`
- Test: `src/server/decisions.test.ts`, `src/store/migrations.test.ts`, `src/store/sqlite-store.test.ts`

**Interfaces:**
- Produces: `DecisionRecord.mode/role/milestoneKind`, `DeciderStore.listTuningDecisions`, and migration `202612230000_deciders_tuning_columns`.

- [ ] **Step 1:** Write the test `records keep mode, role and milestone kind` in `decisions.test.ts`:
  - an implementer session decision with `ctx.mode` `budget` records `{mode:"budget", role:"implementer"}`;
  - an effort decision with `ctx.milestone.kind` `phase` and mode `standard` records `{mode:"standard", milestoneKind:"phase"}`.
- [ ] **Step 2:** Write the store contract test `tuning decisions of a mode`:
  - 2000 `standard` sessions (one session decision each; 3 effort decisions for the latest 600), plus 10 `budget` sessions, inserted in one transaction or batch insert to stay within the test timeout;
  - use an increasing instant per insert;
  - `listTuningDecisions("standard", 500)` returns the latest 500 sessions' session decisions with all their effort decisions, in time order, none from `budget`.
- [ ] **Step 3:** In `sqlite-store.test.ts`, add `two queries regardless of rows`: count queries with a Kysely `log` hook, and expect equal counts for 10 and for 2000 sessions with 10 effort decisions each (batch insert).
- [ ] **Step 4:** Run `bun test packages/decider-system-one`. Expected: FAIL.
- [ ] **Step 5:** Implement:
  - the record fields, and the drafts from `ctx.mode`, `req.role` and `ctx.milestone?.kind`;
  - the migration entry `202612230000_deciders_tuning_columns` (columns and both indexes);
  - rows and parse;
  - SQLite: a query for the latest `limit` session rows of the mode (`order by occurred_at desc, rowid desc`), then the effort rows `where kind = 'effort' and session_id in (select session_id from (<the first query>))`, merged by `occurred_at` then `rowid`;
  - the in-memory equivalent;
  - update the `migrations.test.ts` titles and expectations.
- [ ] **Step 6:** Run `bun test packages/decider-system-one && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS, with the existing decider-system-one › Recorded decisions and events tests still green.
- [ ] **Step 7:** Commit `feat(decider-system-one): record mode, role and milestone kind and read tuning decisions per mode`.

---

## Task 4: Tuning domain: types, samples, mixes and cut sets — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Create: in `packages/decider-system-one/src/domain/tuning/`:
  - `types.ts`, `index.ts`;
  - `targets.ts`, `policy.ts`, `samples.ts`, `creation.ts`, `mix.ts`, `position.ts`, `margin.ts`, each with a `.test.ts`.
- Modify: `src/domain/effort-level.ts` (export `effortBand`), `src/domain/session-choice.ts` (export `tierCutPointsOf`)

**Interfaces:**
- Consumes: `DecisionRecord` (Task 3), `quantileAt` / `frontierCut` (Task 1), `EFFORT_SEED`, `TIER_SEED`, `validateParameters`, `validateTierParameters` and `tierOf`.
- Produces, in `types.ts`, every domain type of the Contracts table (`TargetMix`, `TargetDraft`, `TuningPolicy`, `TunedValue`, `TuningState`, `TuningHistoryEntry`, `TuningMetrics`, `GuardSnapshot`, `QualityGroup`, `QualityReport`, `StepInput`, `ModeInput`, `StepPlan`, `StateAction`, `ChangeAction`), `applyTunedValue` and `ownValue(parameter, stored): TunedValue`, plus `EPS = 1e-9`.

  | File | Exports |
  |---|---|
  | `effort-level.ts` | `effortBand(score, params): RankedEffort` (the renamed private `band`, exported) |
  | `session-choice.ts` | `tierCutPointsOf(p, frontierAllowed): CutPoints` (the renamed private `cutPointsOf`, exported) |
  | `targets.ts` | `TARGET_SEED: readonly TargetDraft[]`; `validateTargets(t: TargetDraft): Result<TargetDraft, DomainError<"invalid-targets">>` (details: issues `{ path, message }`) |
  | `policy.ts` | `POLICY_SEED`; `validatePolicy` → `invalid-policy` |
  | `samples.ts` | `tierSamples(records, window): readonly TierSample[]` (`{ score; frontierOffered; role?; at }`); `effortSamples(records, window): readonly EffortSample[]` (`{ score; sessionId; segment; at }`) |
  | `creation.ts` | `creationPairs(records): readonly CreationPair[]` (`{ sessionId; role?; creationScore; creationLevel; firstScore; firstLevel }`, for main and Shaping sessions with a scored creation and a scored first milestone); `raisedShare(pairs): number \| undefined`; `loweredShare(pairs)`; `creationGapByRole(pairs)` |
  | `mix.ts` | `rulesFallbackShare(records)`, `noopShare(records)`; `effortMix(samples, p): Readonly<Record<RankedEffort, number>>`; `tierMix(samples, p): { shares: Readonly<Record<ModelTier, number>>; frontierOffered: number }`; `distance(mix, target, policy, kind): number` (0 when in band); `meanRank(mix): number`; `shiftedPairs(current, next, kind): readonly { lower: string; higher: string }[]` (adjacent pairs where share moves from the higher to the lower level) |
  | `position.ts` | `effortCuts(samples, target, current: EffortParameters): EffortParameters` (cuts rounded to 3 decimals; ±Infinity from the helpers maps to an absent tier key); `tierCuts(tierSamples, target, current, minWindow): TierParameters`; `withinAnchor(computed: TunedValue, seed: TunedValue, anchor): { ok: true } \| { ok: false; reason: string }`; `sameCuts(a, b): boolean` (EPS) |
  | `margin.ts` | `flipFlopShare(records, window): { share: number; count: number }` (milestone effort decisions with entry ≠ `rules`, triples per session); `flipFlopShareAfter(records, at)`; `nextMargin(current, policy): number` (rounded to 2 decimals) |

- [ ] **Step 1:** Write the tests for the `targets.ts` / `policy.ts` units:
  - seeds as in Global Constraints;
  - `10/30/40/30` gives `invalid-targets` with an issue at `shares`;
  - a tier mix with `broad` 0 is refused at `shares.broad`;
  - `minWindow` 600 with `window` 500 gives `invalid-policy`.

  Implement and pass. Rename and export `effortBand` / `tierCutPointsOf`; their existing tests stay green.
- [ ] **Step 2:** Write the `samples.test.ts` tests, named after the spec scenarios:

  | Test | Expected |
  |---|---|
  | `Reviewer decisions enter` | 110 |
  | `Rules decisions never enter` | |
  | `Answer without probabilities never enters` | |
  | `Tier down keeps Jev's score` | 1.9 |
  | `Rules after an empty tier` | tier gets 1.2, effort gets none |
  | `Window keeps the latest samples` | 620 sessions with 10 milestones each give 500 tier samples |
  | `Modes are not mixed` | inputs of 120 and 30 records give windows of 120 and 30 |
  | `Subagent gives its creation score` | |
  | `First milestone replaces the creation score` | |
  | `One sample per phase segment` | |
  | `Kept level gives no sample` | |

  Implement. Scored means `entry !== "rules"` with a score, or, for tier only, a rules entry with `answeredBy` and a tier score. Pass.
- [ ] **Step 3:** Write the `creation.test.ts` tests: a main session created at 0.2 (`low`) with its first milestone at 1.4 (`high`) counts as raised, with a gap of 1.2 for `main`. Subagents are excluded. Implement and pass.
- [ ] **Step 4:** Write the `mix.test.ts` tests:
  - `In band, no change`: 12/28/41/19 gives distance 0;
  - `Out of band`: 22/30/32/16 gives 12;
  - `Frontier over its band`: 10 of 200 frontier-offered against target 3 is out;
  - `shiftedPairs`: moving share from `medium` to `low` gives `[{lower:"low",higher:"medium"}]`.

  Map scores with `effortBand` and `tierOf(score, tierCutPointsOf(p, sample.frontierOffered))`. Implement and pass.
- [ ] **Step 5:** Write the `position.test.ts` tests:
  - `Known window`: scores `Math.round(k * 3) / 100` for k = 1..100 give cuts 0.3/1.2/2.4 and mix 10/30/40/20;
  - `Basic share zero`;
  - `Few frontier-offered samples`: 60 of 300 keep the stored `frontierMin`;
  - `Value outside the anchor`: `highMax` 2.70 against seed 1.83 is refused;
  - a none seed is bounded only by 0..3.

  Implement and pass.
- [ ] **Step 6:** Write the `margin.test.ts` tests:
  - `Flip-flops raise the margin`: a 14% share over 120 takes the margin from 0.1 to exactly 0.15;
  - `Margin cap`;
  - `margin rounding`;
  - a rules decision inside a session's sequence is skipped and does not break triples.

  Implement and pass.
- [ ] **Step 7:** Run `bun test packages/decider-system-one tests/repo/decider-system-one-guard.test.ts && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS, including `Tuning logic is pure`.
- [ ] **Step 8:** Commit `feat(decider-system-one): tuning types, samples, mixes, position cuts and margin rule`.

---

## Task 5: Tuning domain: guard and step plan — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Very Hard
**Blocked by:** Task 4

**Files:**
- Create: in `packages/decider-system-one/src/domain/tuning/`, `guard.ts`, `revert.ts`, `eligibility.ts`, `candidate.ts`, `margin-action.ts`, `step.ts` and `line.ts`, each with a `.test.ts`

**Interfaces:**
- Consumes: Task 4 exports and types.
- Produces:

  | File | Exports |
  |---|---|
  | `guard.ts` | `guard(pairs, groups: readonly QualityGroup<string>[], raised: number \| undefined, policy, kind): { holds: boolean; reason?: string; snapshot: GuardSnapshot }`. A missing rate or units below `minUnits` means it does not hold; no pairs means it holds. |
  | `revert.ts` | `revertDue(entry, current: TunedValue, groups, raised, policy): "revert" \| "keep" \| "wait" \| "skip"` (`skip` when the stored own fields differ from `entry.to`; `wait` when a group has fewer than `minUnits` units, leaving it awaiting); `marginRevertDue(entry, shareAfter, countAfter, policy)` |
  | `eligibility.ts` | `cooldownLeft(state, target, samples, policy): number` (samples after `lastChangeAt`, unless `target.setAt > lastChangeAt`) |
  | `candidate.ts` | `planCutSet(mode, kind, input): CutSetPlan`, where `CutSetPlan = { kind: "in-band"; clearPending: boolean } \| { kind: "held"; reason } \| { kind: "drift"; reason } \| { kind: "refused"; key } \| { kind: "raise"; to; metrics; distance } \| { kind: "lower-pending"; reason; metrics } \| { kind: "lower-due"; to; metrics; distance }` |
  | `margin-action.ts` | `planMargin(mode, input): { change?: ChangeAction; check?: … }` (rise, and the cooldown in milestone decisions; `rejectedMargin` is skipped; no rise while a rise awaits its check) |
  | `step.ts` | `planStep(input: StepInput): StepPlan`, composing the units below |
  | `line.ts` | `lineOf(entry: Omit<TuningHistoryEntry, "line">): string` |

`planStep` composition (each step is a call to one unit):
1. **Revert checks.** For each state with `awaitingCheck` whose check is due (cooldown samples after `at`; for the margin, `minWindow` milestone decisions after `at`; the margin check needs no quality):
   - if no `quality` and no `qualityFailed`, set `needQuality`;
   - if `qualityFailed`, skip the check;
   - otherwise add a `checked` record;
   - on `revert`, set `change` (cause `revert`) and stop looking for changes.
2. **Cut sets.** For each mode × kind, call `planCutSet`:
   - `drift` and `refused` go into `records`;
   - an `in-band` set with `clearPending` gives a `clear-pending` record;
   - `lower-pending` gives a `pending` record (keeping an existing `at`);
   - `lower-due` with no quality sets `needQuality`; with `qualityFailed`, or when the guard fails, it gives a `pending` record with the reason (`quality unavailable` or the guard reason) and `at` = now, so it is re-checked only after another cooldown.
3. **Value change.** If there is no `change` yet, pick the eligible `raise` / `lower-due` (guard held) with the largest distance (effort before tier, then `budget`, `standard`, `premium`).
4. **Margin.** If there is still no `change`, call `planMargin`.

When `needQuality` is set, the service reads quality and re-runs `planStep` before executing anything. `StepInput` carries two reports: `quality.guard` (span from the window's oldest sample to now) and `quality.revert` keyed by awaiting entry id (span from the change's instant to now); `qualityFailed` covers both.

- [ ] **Step 1:** Write the `guard.test.ts` tests:
  - `Lowering applied after the guard holds`: 80% at 1.3 rounds against 84% at 1.2, 30 units each;
  - `Quality blocks a lowering`: 65% against 84% gives reason `quality`;
  - `Too few units blocks a lowering`: 12 units gives reason `too few units`;
  - `Fake signals drive the guard`;
  - a raised share above 20 fails;
  - no pairs holds;
  - a missing rate fails.

  Implement and pass.
- [ ] **Step 2:** Write the `revert.test.ts` tests:
  - `Worse quality reverts`: 80 to 66;
  - `Stable quality keeps the lowering`: 80 to 78;
  - `revert skipped after owner edit`: own fields differ, giving `skip`;
  - a margin entry compared only on `lowerMargin`;
  - `No improvement reverts`: 14% to 15% over 100 post-rise decisions.

  Implement and pass.
- [ ] **Step 3:** Write the `eligibility.test.ts` and `candidate.test.ts` tests:

  | Test | Expected |
  |---|---|
  | `Cooldown holds` | 40 samples, held |
  | `Target edit lifts the cooldown` | |
  | `Too few decisions` | 99, held |
  | `Drift blocks later steps` | |
  | `Value outside the anchor` | `drift` |
  | equal cuts | `refused` with a stable key |
  | `Raise at once` | 0.32/0.90/1.75 |
  | `Lowering waits` | too many `xhigh`, `lower-pending` |
  | `Back in band clears the pending lowering` | |

  Implement and pass.
- [ ] **Step 4:** Write the `step.test.ts` tests:

  | Test | Expected |
  |---|---|
  | `Effort and tier are counted separately` | |
  | `One change per step` | tier at 12 beats effort at 8, and a pending effort record in the same plan |
  | `tied set does not starve others` | a refused top set, and the second set raised |
  | `Failing quality read blocks only lowering` | with `qualityFailed`, the `budget` effort lowering is skipped and the `standard` tier raise is the change |
  | `Only stored parameters change` | `change.to` has only the parameter's own fields |
  | due lowering without quality | `needQuality` true and no change |
  | revert first | |

  Implement `planStep` as a composition with no branching logic of its own beyond the ordering above. Pass.
- [ ] **Step 5:** Write the `line.test.ts` tests:
  - `Line of an applied change`: `decider tune: standard effort-cuts 0.38/0.98/1.83 → 0.32/0.9/1.75 (…) · undo`;
  - `Drift line has no undo`;
  - an `undo` entry has no suffix.

  Implement and pass.
- [ ] **Step 6:** Run `bun test packages/decider-system-one tests/repo/decider-system-one-guard.test.ts && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(decider-system-one): plan bounded tuning steps with guard, revert and margin`.

---

## Task 6: Tuning store — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:**
- Modify: `packages/decider-system-one/src/store/{migrations,schema,rows,parse-stored,sqlite-store}.ts`, `src/fakes/memory-store.ts`, `src/server/ports.ts`, `src/testing/store-contract.ts`
- Test: `src/store/migrations.test.ts`, `src/store/sqlite-store.test.ts`, `src/fakes/memory-store.test.ts` (the contract suite)

**Interfaces:**
- Consumes: `types.ts`, `TARGET_SEED`, `POLICY_SEED`, `validateTargets` and `validatePolicy` (Task 4).
- Produces: the `DeciderStore` tuning methods, `commitTuning` and `TuningWrite` (contract), and migration `202612230001_deciders_tuning_tables`.

- [ ] **Step 1:** Write the store contract tests:

  | Test | Expected |
  |---|---|
  | `Seed targets` | the targets read after seeding |
  | `Seed policy` | the policy read after seeding |
  | `Seeding keeps an edited mix` | |
  | `Mix not summing to 100` | `invalid-targets`, unchanged |
  | `Policy refused` | |
  | `Seeding keeps tuned values` | `highMax` 1.9 |
  | `History in one read` | 5 vs 500 entries; equal SQL query count in `sqlite-store.test.ts`; newest first; filtered by mode and parameter |
  | `commitTuning is atomic` | invalid parameters: no entry and no state written |
  | state round-trip | |

- [ ] **Step 2:** Run `bun test packages/decider-system-one`. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - the migration entry `202612230001_deciders_tuning_tables`;
  - rows;
  - JSON parse with validation on read (a corrupt row throws an error naming the table, as `parse-stored.ts` does);
  - `commitTuning` in one Kysely transaction, validating with `validateParameters` / `validateTierParameters` first;
  - the in-memory equivalent with copy-on-write.
- [ ] **Step 4:** Run `bun test packages/decider-system-one && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider-system-one): store tuning targets, policy, state and history`.

---

## Task 7: Tuning service — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5, 7.6
**Difficulty:** Hard
**Blocked by:** Task 2, Task 5, Task 6

Task 2 is carried over from tasks.md: the `QualityReport` groups mirror Task 2's groups, although this package does not import `@livespec/usage`.

**Files:**
- Create: in `packages/decider-system-one/src/server/`:
  - `quality-signals.ts` (defines the port; imports `QualityReport` from the domain types);
  - `tuning-queue.ts`, `tuning-step.ts`, `tuning-record.ts`, `tuning-edits.ts`, `tuning-overview.ts`;
  - `tuning.ts` (`createTuningService`, composing the files above);
  - `src/fakes/quality-signals.ts`.
- Modify: `src/server/index.ts`, `src/fakes/index.ts`
- Test: in `src/server/`, `tuning-step.test.ts`, `tuning-edits.test.ts`, `tuning-overview.test.ts` and `tuning-subscriber.test.ts`

**Interfaces:**
- Consumes: `planStep`, `lineOf`, the guard units and the store methods (Tasks 3–6); `publishAfterCommit` from `@livespec/contracts/app`; `ManualClock`, `SequentialIdGenerator`, `InMemoryEventBus` and `noopLogger` from `@livespec/contracts/fakes`; `memoryDeciderStore`.
- Produces: `createTuningService`, the `QualitySignals` port and `InMemoryQualitySignals`.

| File | Exports and responsibility |
|---|---|
| `tuning-queue.ts` | `createTuningQueue(): { enqueue(fn): void; idle(): Promise<void> }`. Built on `createSerial`; at most one waiting run (coalesced). A failing run is caught by the caller. |
| `tuning-step.ts` | `runStep(deps): Promise<void>`. Loads `StepInput`: policy, targets and states once; per mode, the parameters (a mode without parameters is skipped) and `listTuningDecisions(mode, policy.window)`; the awaiting entries by `findHistory(state.awaitingCheck.entryId)`. Then runs `planStep`. On `needQuality`, reads the guard span (window's oldest sample to now) and one revert span per due awaiting entry (its instant to now), and runs `planStep` again with them or with `qualityFailed` (warning logged). Then executes the plan through `tuning-record.ts`. Each step runs in span `deciders.tune`. |
| `tuning-record.ts` | `recordPlan(deps, plan, input)`. Turns the records and the change into one `commitTuning` (merging `TunedValue` onto the stored parameters, setting `lastChangeAt` / `awaitingCheck` / `rejectedMargin`, and clearing `pending` on apply). It logs a refused key once, by comparing with `lastRefused`. After the commit it publishes `decider.tuned` for an applied change or a drift through `publishAfterCommit`. |
| `tuning-edits.ts` | `undo`, `editEffortParameters`, `editTierParameters`, `setTargets` and `setPolicy`. Each is one `commitTuning` plus one event per entry. An owner edit writes one `user` entry per parameter whose own fields changed (cuts and margin may give two), sets its `lastChangeAt`, and clears its `drift`, `pending` and `awaitingCheck`. A target edit stores the mix and clears `pending` and `drift` of that mode and kind; an effort target edit also clears `rejectedMargin` of the mode. Undo uses `applyTunedValue` with the entry's `from`. |
| `tuning-overview.ts` | `overview(deps)`. Fixed reads: the policy, targets and states, the parameters per mode, `listTuningDecisions` per mode, and one quality read (a failure leaves `quality` undefined). |

- [ ] **Step 1:** Write the `tuning-step.test.ts` tests:

  | Test | Expected |
  |---|---|
  | `Tuning writes through the validated store` | equal cuts store nothing; one warning |
  | `tied cuts log once` | two steps, one warning |
  | `Change recorded` | one entry with metrics |
  | `Line of an applied change` | one `decider.tuned` |
  | `Worse quality reverts` | end to end, through the fake quality |
  | `Policy set` | band 3 used |
  | `Target edit lifts the cooldown` | end to end |
  | `failing bus` | does not fail `step()` |
  | `mode without parameters is skipped` | |

  Implement `tuning-queue.ts`, `tuning-step.ts` and `tuning-record.ts`. Pass.
- [ ] **Step 2:** Write the `tuning-edits.test.ts` tests:
  - `Undo restores`;
  - `Undo of an older change` → `not-latest`;
  - `Unknown entry` → `not-found`;
  - `Owner edit starts a cooldown`;
  - `Margin edit leaves the cuts free`;
  - `Owner edit clears drift`;
  - `margin undo keeps cuts`: undo a margin rise after a cut change, and the cuts stay;
  - `Cuts and margin edited together`: two `user` entries in one commit;
  - `Undo restores an absent cut`: `frontierMin` of `budget` is absent again;
  - `Target edit clears drift`.

  Implement and pass.
- [ ] **Step 3:** Write the `tuning-subscriber.test.ts` tests:
  - `Step after a decision`: publish a `decider.decided` `session` event, `await idle()`, expect one span `deciders.tune` from the recording tracer of `buildKit` in `src/testing/service-kit.ts` (which shares bus, tracer and store);
  - a `build-mode` event runs no step;
  - `Failing step`: a store whose `listTuningDecisions` waits on a deferred and then throws; `decideSession` (through `createDeciderList` sharing the bus) resolves while the deferred is open; after release and `idle()`, the error is logged;
  - `Failing quality read blocks only lowering`, through the service.

  Implement `attach(bus)` (subscribe, `enqueue`, return; the returned function unsubscribes). Pass.
- [ ] **Step 4:** Write the `tuning-overview.test.ts` tests:
  - `Overview of a mode`;
  - `overview of an empty mode`;
  - `Shown metrics do not tune`;
  - equal store call count for 10 and for 1000 decisions.

  Implement and pass.
- [ ] **Step 5:** Export from `server/index.ts` and `fakes/index.ts`. Run `bun test packages/decider-system-one && bun run typecheck && bun run lint && bun run format:check`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(decider-system-one): tuning service with queue, history, undo, owner edits and overview`.

---

## Task 8: Composition root — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Create: `apps/web/src/lib/server/composition/quality-signals.ts`
- Modify: `apps/web/src/lib/server/composition/{wire-deciders,tokens,compose,wire}.ts`
- Test: `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`

**Interfaces:**
- Consumes: `createTuningService`, `UsageReportsToken`, `UsageReports.workflow` (Task 2 groups) and `TracerToken`.
- Produces:
  - `TuningServiceToken`;
  - `TuningLifecycleToken`, mirroring `RequestLifecycleToken` in `wire-requests.ts`: a singleton `{ detach }` built from `attach(bus)`, whose dispose calls `detach()` and then awaits `idle()`;
  - `startTuning(r: Resolver): void`, which resolves the lifecycle;
  - `qualitySignalsOf(reports: UsageReports): QualitySignals`, which maps `units.byBuilderEffort` / `byBuilderTier`, `stuckCount` and `cache.byModel[].lossesAfterEffortChange`; `meanCostPerUnit` of `priced` / `partial` maps to `nanoUsd`; `invalid-query` maps to `unavailable`.

- [ ] **Step 1:** Write the `wire.test.ts` tests (`wireApp` with a recording tracer and fakes):
  - `Decision triggers a tuning step`: `startTuning(app)`, publish `decider.decided` on the app bus, `await app.resolve(TuningServiceToken).idle()`, expect one `deciders.tune` span;
  - `Disposal removes the subscription`: dispose, then publish on the retained bus; no new span;
  - `disposal drains tuning`: the injected tracer holds the step open (its `span("deciders.tune", fn)` awaits a deferred before calling `fn`); dispose is called, the deferred is released, and the step completes before the store is destroyed, with no error logged.

  Use `recordingTracer` from `@livespec/mcp/testing` (as `tests/web/mcp-route.test.ts` does), wrapped for the gate.
- [ ] **Step 2:** Write the `compose.test.ts` test `Seeded at start`: on an empty store, `DeciderStoreToken.getTargets()` / `getPolicy()` equal the seeds.
- [ ] **Step 3:** Run `bun test tests/web/composition`. Expected: FAIL.
- [ ] **Step 4:** Implement:
  - the bindings in `wire-deciders.ts`, with the `QualitySignals` adapter over `UsageReportsToken`;
  - `startTuning(scope)` in `compose.ts` after `DeciderStoreToken.seed()`;
  - registration order so that the lifecycle disposes before the store.
- [ ] **Step 5:** Run `bun run check`. Expected: PASS (typecheck, lint, format, test, build).
- [ ] **Step 6:** Commit `feat(web): wire decider tuning into the composition root`.

---

## Scenario → test

**decider-tuning**

| Scenario | Test |
|---|---|
| Tuning writes through the validated store | Task 7 `tuning-step.test.ts` |
| Tuning logic is pure | `tests/repo/decider-system-one-guard.test.ts` (scans `domain/tuning`) |
| Only stored parameters change | Task 5 `step.test.ts` |
| Reviewer decisions enter | Task 4 `samples.test.ts` |
| Rules decisions never enter | Task 4 `samples.test.ts` |
| Answer without probabilities never enters | Task 4 `samples.test.ts` |
| Tier down keeps Jev's score | Task 4 `samples.test.ts` |
| Rules after an empty tier | Task 4 `samples.test.ts` |
| Modes are not mixed | Task 4 `samples.test.ts`; Task 3 store contract › `tuning decisions of a mode` |
| Window keeps the latest samples | Task 4 `samples.test.ts` |
| Subagent gives its creation score | Task 4 `samples.test.ts` |
| First milestone replaces the creation score | Task 4 `samples.test.ts` |
| One sample per phase segment | Task 4 `samples.test.ts` |
| Kept level gives no sample | Task 4 `samples.test.ts` |
| Too few decisions | Task 5 `candidate.test.ts` |
| Effort and tier are counted separately | Task 5 `step.test.ts` |
| Seed targets | Task 4 `targets.test.ts`; Task 6 store contract |
| Mix not summing to 100 | Task 4 `targets.test.ts`; Task 6 store contract |
| Seeding keeps an edited mix | Task 6 store contract |
| Target edit clears drift | Task 7 `tuning-edits.test.ts` |
| Target edit lifts the cooldown | Task 5 `eligibility.test.ts`; Task 7 `tuning-step.test.ts` |
| Seed policy | Task 6 store contract |
| Policy refused | Task 4 `policy.test.ts`; Task 6 store contract |
| Policy set | Task 7 `tuning-step.test.ts` |
| In band, no change | Task 4 `mix.test.ts` |
| Out of band | Task 4 `mix.test.ts` |
| Frontier over its band | Task 4 `mix.test.ts` |
| Known window | Task 4 `position.test.ts` |
| Basic share zero | Task 4 `position.test.ts` |
| Few frontier-offered samples | Task 4 `position.test.ts` |
| Value outside the anchor | Task 4 `position.test.ts`; Task 5 `candidate.test.ts` |
| Drift blocks later steps | Task 5 `candidate.test.ts` |
| Owner edit clears drift | Task 7 `tuning-edits.test.ts` |
| Raise at once | Task 5 `candidate.test.ts` |
| Lowering waits | Task 5 `candidate.test.ts` |
| Back in band clears the pending lowering | Task 5 `candidate.test.ts` |
| Lowering applied after the guard holds | Task 5 `guard.test.ts` |
| Quality blocks a lowering | Task 5 `guard.test.ts` |
| Too few units blocks a lowering | Task 5 `guard.test.ts` |
| Worse quality reverts | Task 5 `revert.test.ts`; Task 7 `tuning-step.test.ts` |
| Stable quality keeps the lowering | Task 5 `revert.test.ts` |
| One change per step | Task 5 `step.test.ts` |
| Cooldown holds | Task 5 `eligibility.test.ts` |
| Flip-flops raise the margin | Task 4 `margin.test.ts` |
| Margin cap | Task 4 `margin.test.ts` |
| No improvement reverts | Task 5 `revert.test.ts` |
| Change recorded | Task 7 `tuning-step.test.ts` |
| History in one read | Task 6 store contract |
| Line of an applied change | Task 5 `line.test.ts`; Task 7 `tuning-step.test.ts` (event) |
| Drift line has no undo | Task 5 `line.test.ts` |
| Undo restores | Task 7 `tuning-edits.test.ts` |
| Undo of an older change | Task 7 `tuning-edits.test.ts` |
| Undo restores an absent cut | Task 7 `tuning-edits.test.ts` |
| Unknown entry | Task 7 `tuning-edits.test.ts` |
| Owner edit starts a cooldown | Task 7 `tuning-edits.test.ts` |
| Cuts and margin edited together | Task 7 `tuning-edits.test.ts` |
| Margin edit leaves the cuts free | Task 7 `tuning-edits.test.ts` |
| Seeding keeps tuned values | Task 6 store contract |
| Overview of a mode | Task 7 `tuning-overview.test.ts` |
| Shown metrics do not tune | Task 7 `tuning-overview.test.ts` |
| Step after a decision | Task 7 `tuning-subscriber.test.ts` |
| Failing step | Task 7 `tuning-subscriber.test.ts` |
| Failing quality read blocks only lowering | Task 5 `step.test.ts`; Task 7 `tuning-subscriber.test.ts` |
| Fake signals drive the guard | Task 5 `guard.test.ts` |

**decider-system-one**

| Scenario | Test |
|---|---|
| Decision recorded and published | existing `decision-events.test.ts` (kept green) |
| Rules decision is published | existing `decision-events.test.ts` |
| Effort record keeps the data for tuning | existing `effort-decision.test.ts` |
| Records keep mode, role and milestone kind | Task 3 `decisions.test.ts` |
| Decisions of a mode in one query | Task 3 store contract › `tuning decisions of a mode` |
| Failing bus does not fail the decision | existing `decision-events.test.ts` |
| Event without a tier move | existing `session-decision.test.ts` |

**usage-metrics**

| Scenario | Test |
|---|---|
| First attempt green rate | existing `unit-rounds.test.ts` |
| Rates per builder model | existing `unit-rounds.test.ts` |
| Rates per builder effort and tier | Task 2 `unit-rounds.test.ts` |
| Findings and cost per builder group | Task 2 `unit-rounds.test.ts` |

**domain-contracts**

| Scenario | Test |
|---|---|
| App payloads | Task 1 catalog test (`decider.tuned` sample) |
| App events carry no project | existing catalog type test |
| Project and app events are not interchangeable | existing catalog type test |
| App catalog is closed and complete | Task 1 catalog test |
| App handlers switch exhaustively | existing exhaustiveness type test |

**composition-root**

| Scenario | Test |
|---|---|
| Decision triggers a tuning step | Task 8 `wire.test.ts` |
| Seeded at start | Task 8 `compose.test.ts` |
| Disposal removes the subscription | Task 8 `wire.test.ts` |

---

## Contract deviations recorded during apply

- `StateAction` (internal): gains `at?: Date` for the instant of a `pending` record (Task 5).
- Domain guard/revert units (internal): `guard` returns `{ holds, reason?, snapshot }`; `cooldownLeft` takes instants; `planMarginCheck` is separate from `planMargin` and may return `skip`; `lower-due` carries `pairs`; `stateOf` lives in `domain/tuning/state.ts`; extra files `revert-check.ts`, `cut-set-step.ts` keep `planStep` composition-only (Task 5).
- Tuning queue (internal): adds `run(fn)` so `undo`, owner edits and `setTargets` run serialised with steps; extra server files `tuning-types.ts`, `tuning-entries.ts`, `tuning-state-book.ts` (Task 7).
- `TuningLifecycleToken` (internal): `{ detach(): void; idle(): Promise<void> }` instead of `{ detach }`, so disposal can drain the queue (Task 8).
- `TuningOverview` (public, additive): each `ModeOverview.states` element gains optional `blocked?: { reason: string }` to show the cooldown block the spec requires (final review fix). Additive optional field; no consumer exists yet (#58).
