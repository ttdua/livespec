# Usage Metrics Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/usage-metrics/spec.md`, `specs/domain-contracts/spec.md`, `specs/composition-root/spec.md`) and `design.md`.

**Goal:** Ship `@livespec/usage`: a SQLite `UsagePort`, prices from pi's registry with overrides and aliases, exact cost aggregates, workflow metrics from projected facts, usage settings and the retention sweep, plus three catalog events, wired into the composition root.

**Architecture:** Same layering as `@livespec/projects` and `@livespec/inputs`: pure `src/domain/` (pricing, cost, aggregation, metrics), Kysely `src/store/` with migration module `usage` (records adapter, fact projector, price and settings repositories), `src/server/` services wrapped in `traced`. Records and facts are stored; costs and metrics are computed on read (design D2–D7).

**Tech Stack:** Bun 1.4, TypeScript (strict), Kysely 0.29.9 on `bun:sqlite` via `@livespec/store`, `@earendil-works/pi-ai` 1.8.0 (`providers/all` › `builtinModels`), `bun:test`, fakes from `@livespec/contracts/fakes`.

## Global Constraints

- Bun only; exact versions; `"license": "SEE LICENSE IN LICENSE.md"`; English code, comments and commits.
- `src/domain/` imports only `@livespec/contracts` and relative paths; no `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`, `node:` imports.
- Migration name: `202612100100_usage_create_tables` (module `usage`), after the latest existing `202612100000_pools_create_tables` (renumbered at apply: `model-pools` #91 merged first and took `202612100000`).
- Money: integer nano-USD (1e-9 USD); per token kind `round half up (ratePerMillion × tokens × 1000)`; `CostSummary` never carries a value when `unpriced`.
- Retention: integer days 1–3650, default 92; sweep every 24 h (`86_400_000` ms).
- Times are epoch milliseconds from `Clock`; event ids are the fact keys.
- Every task ends with `bun test` green for the touched packages and `tests/repo`, `bun run typecheck && bun run lint && bun run format:check`, and a commit.
- Coding standards: `coding-standards` + `ddd-standards`; one responsibility per file; metrics split into one file per metric family, no god `metrics.ts`.

## Review Focus

1. **Float drift in money** → a total must equal its rows exactly. Pin: Task 3 property test over 1,000 generated records with rates like `0.011` and `0.2`.
2. **A record whose model resolves through an alias to a model with all-zero registry rates and no override** → `unpriced`, not `$0`. Pin: Task 2 test "alias onto a zero-rate registry model is unpriced".
3. **Projector receives events of many types in one unit (including unrelated ones)** → only the seven fact kinds write rows, others are ignored without error. Pin: Task 6 test "unrelated events write nothing".
4. **`request.answered` projected twice, or before its `request.opened` in the same unit** → `answered_at` set once from the first answer; an answer recorded earlier in the same unit than its opening is ignored. Pin: Task 6 tests "second answer keeps the first time" and "answer before open in one unit is ignored".
5. **Sweep timer fires while a run is still in progress** → runs do not overlap; the next run is scheduled only after the current one settles. Pin: Task 7 test "a slow run delays the next schedule".

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["review.finished"]` | modified (catalog) | `{ readonly changeId: ChangeId; readonly unitId?: UnitId; readonly phaseKind: PhaseKind; readonly persona?: string; readonly round: number; readonly findings: number }` | yes |
| `EventPayloads["unit.attempt-finished"]` | modified (catalog) | `{ readonly changeId: ChangeId; readonly unitId: UnitId; readonly round: number; readonly outcome: "green" \| "red" }` | yes |
| `EventPayloads["decider.decided"]` | modified (catalog) | `{ readonly decision: "session" \| "effort" \| "build-mode" \| "scoring"; readonly entry: string; readonly failedEntries: readonly string[] }` | yes |
| `EVENT_TYPES` | modified | 23 types; the three above appended in that order | yes |
| `@livespec/usage` package | new | entries `.` → `src/index.ts`, `./testing` → `src/testing.ts`; deps `@livespec/contracts`, `@livespec/store` (workspace), `kysely` `0.29.9`, `@earendil-works/pi-ai` `1.8.0` | yes |
| `ModelRates` | new | `{ readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number; readonly tiers?: readonly (ModelRateTier)[] }` (USD per million tokens) | yes |
| `ModelRateTier` | new | `{ readonly inputTokensAbove: number; readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number }` | yes |
| `PriceCatalog` | new | `interface { rates(provider: string \| undefined, modelId: string): ModelRates \| undefined }` (bare id: `provider` undefined; returns `undefined` when absent or ambiguous) | yes |
| `ModelIdParts` / `parseModelId` | new | `(id: string) => { provider?: string; model: string }` (split at first `/`) | yes |
| `PriceOverride` | new | `{ readonly modelId: string; readonly rates: Omit<ModelRates, "tiers"> }` | yes |
| `ModelAlias` | new | `{ readonly from: string; readonly to: string }` | yes |
| `PriceBook` | new | `{ readonly overrides: ReadonlyMap<string, Omit<ModelRates,"tiers">>; readonly aliases: ReadonlyMap<string, string> }` | no |
| `ResolvedPrice` | new | `{ kind: "priced"; rates: ModelRates; source: "registry" \| "override" } \| { kind: "unpriced" }` | yes |
| `resolvePrice` | new | `(modelId: string, book: PriceBook, catalog: PriceCatalog) => ResolvedPrice` | no |
| `validateOverride` / `validateAlias` | new | `(raw: unknown) => Result<PriceOverride, DomainError<"invalid-price">>`; `(raw: unknown) => Result<ModelAlias, DomainError<"invalid-price">>` | no |
| `RecordCost` | new | `{ kind: "priced"; nanoUsd: number; source: "registry" \| "override" } \| { kind: "unpriced" }` | yes |
| `costOf` | new | `(tokens: TokenUsage, price: ResolvedPrice) => RecordCost` | no |
| `CostSummary` | new | `{ status: "priced"; nanoUsd: number } \| { status: "partial"; nanoUsd: number; unpricedRecords: number } \| { status: "unpriced"; unpricedRecords: number }` | yes |
| `sumCosts` | new | `(costs: Iterable<RecordCost>) => CostSummary` (empty → `{ status: "priced", nanoUsd: 0 }`) | yes |
| `USAGE_GROUPINGS` / `UsageGrouping` | new | `readonly ["day","provider","model","tier","role","project","change","phase"]`; union | yes |
| `UsageRow` | new | `{ readonly key: string \| null; readonly cost: CostSummary; readonly tokens: TokenUsage; readonly records: number; readonly cacheHitRate?: number }` | yes |
| `UsageAggregate` | new | `{ readonly rows: readonly UsageRow[]; readonly total: Omit<UsageRow, "key"> }` (rows sorted by key, `null` last) | yes |
| `aggregate` | new | `(records: readonly UsageRecord[], costOf: (r: UsageRecord) => RecordCost, groupBy: UsageGrouping, timeZone: string) => UsageAggregate` | no |
| `ChangeFact` | new | `{ eventId: EventId; projectId: ProjectId; changeId: ChangeId; kind: "created" \| "phase-entered" \| "merged" \| "abandoned"; phaseKind?: PhaseKind; at: Date }` | yes |
| `RequestFact` | new | `{ requestId: RequestId; projectId: ProjectId; changeId?: ChangeId; kind: RequestKind; openedAt: Date; answeredAt?: Date }` | yes |
| `ReviewFact` | new | `{ eventId: EventId; projectId: ProjectId; changeId: ChangeId; unitId?: UnitId; phaseKind: PhaseKind; persona?: string; round: number; findings: number; at: Date }` | yes |
| `AttemptFact` | new | `{ eventId: EventId; projectId: ProjectId; changeId: ChangeId; unitId: UnitId; round: number; outcome: "green" \| "red"; at: Date }` | yes |
| `DecisionFact` | new | `{ eventId: EventId; projectId: ProjectId; decision: "session" \| "effort" \| "build-mode" \| "scoring"; entry: string; failedEntries: readonly string[]; at: Date }` | yes |
| `WorkflowFacts` | new | `{ changes: readonly ChangeFact[]; requests: readonly RequestFact[]; reviews: readonly ReviewFact[]; attempts: readonly AttemptFact[]; decisions: readonly DecisionFact[] }` | yes |
| `TierShares` | new | `Readonly<Partial<Record<ModelTier \| "none", number>>>` (percent, 0–100) | yes |
| `WorkflowMetrics` | new | in `domain/metrics/index.ts` (`TierShares` in `domain/metrics/tier-mix.ts`): `{ costPerChange: readonly { changeId: ChangeId; cost: CostSummary }[]; costPerPhase: readonly { phaseKind: PhaseKind \| null; cost: CostSummary }[]; costPerMergedChange: CostSummary \| "none"; units: { costPerUnit: readonly { unitId: UnitId; cost: CostSummary }[]; costPerRound: readonly { unitId: UnitId; round: number \| "after-last-attempt"; cost: CostSummary }[]; firstAttemptGreenRate?: number; roundsPerUnit?: number; byBuilder: readonly { modelId: string \| null; tier: ModelTier \| null; firstAttemptGreenRate?: number; roundsPerUnit?: number }[] }; stuckCount: number; findingsPerReview?: number; findingsPerPersona: readonly { persona: string \| null; findingsPerReview: number }[]; decider: readonly { decision: DecisionFact["decision"]; answersByEntry: Readonly<Record<string, number>>; fallbacks: number; failuresByEntry: Readonly<Record<string, number>> }[]; cache: { byRole: readonly { role: UsageRecord["role"]; hitRate?: number }[]; byModel: readonly { modelId: string; hitRate?: number; lossesAfterEffortChange: number }[] }; tierMix: { actual: TierShares; target?: TierShares }; timePerPhaseMs: readonly { phaseKind: PhaseKind; ms: number }[]; waiting: { answeredMs: number; answered: number; open: readonly { requestId: RequestId; ageMs: number }[] } }` | yes |
| `computeWorkflowMetrics` | new | `(input: { records: readonly UsageRecord[]; mergedChangeRecords: readonly UsageRecord[]; facts: WorkflowFacts /* window facts: rates, rounds per unit, builder rates */; unitAttempts: readonly AttemptFact[] /* all retained attempts of the window records' units: round attribution and after-last-attempt only */; costOf: (r: UsageRecord) => RecordCost; targetMix?: TierShares; now: Date }) => WorkflowMetrics` (composes the per-family functions) | yes |
| `UsageSettings` (value) | new | in `domain/settings.ts`: `{ readonly retentionDays: number }`; `DEFAULT_USAGE_SETTINGS = { retentionDays: 92 }`; `Versioned<T> = Readonly<{ version: number; value: T }>` (local copy of the `projects` shape) | yes |
| `validateUsageSettings` | new | `(raw: unknown) => Result<UsageSettings, DomainError<"invalid-settings">>` (integer 1–3650) | no |
| SQL `usage_records` | new | `id text primary key, at integer not null, project_id text not null, shaping_id text, change_id text, unit_id text, session_id text, role text not null, phase_kind text, agent_id text, model_id text not null, tier text, effort text, input integer not null check (input >= 0), output integer not null check (output >= 0), cache_read integer not null check (cache_read >= 0), cache_write integer not null check (cache_write >= 0), duration_ms integer not null check (duration_ms >= 0), decider_entry text`; indexes `(project_id, at)`, `(change_id, at)`, `(session_id, at)`, `(at)` | no |
| SQL `usage_change_events` | new | `event_id text primary key, project_id text not null, change_id text not null, kind text not null, phase_kind text, at integer not null`; index `(project_id, at)`, `(change_id)` | no |
| SQL `usage_requests` | new | `request_id text primary key, opened_event_id text not null, project_id text not null, change_id text, kind text not null, opened_at integer not null, answered_at integer`; index `(project_id, opened_at)` | no |
| SQL `usage_reviews` | new | `event_id text primary key, project_id text not null, change_id text not null, unit_id text, phase_kind text not null, persona text, round integer not null, findings integer not null, at integer not null`; index `(project_id, at)` | no |
| SQL `usage_unit_attempts` | new | `event_id text primary key, project_id text not null, change_id text not null, unit_id text not null, round integer not null, outcome text not null, at integer not null`; index `(project_id, at)`, `(unit_id)` | no |
| SQL `usage_decisions` | new | `event_id text primary key, project_id text not null, decision text not null, entry text not null, failed_entries text not null /* JSON array */, at integer not null`; index `(project_id, at)` | no |
| SQL `usage_prices` | new | `model_id text primary key, input real not null, output real not null, cache_read real not null, cache_write real not null, updated_at integer not null` | no |
| SQL `usage_aliases` | new | `from_model_id text primary key, to_model_id text not null, updated_at integer not null` | no |
| SQL `usage_settings` | new | `id integer primary key check (id = 1), retention_days integer not null, version integer not null, updated_at integer not null` | no |
| `UsageTables` | new | Kysely table interfaces for the nine tables | yes |
| `usageMigrations` | new | `ModuleMigrations` `{ module: "usage", migrations: { "202612100000_usage_create_tables": … } }` | yes |
| `SqliteUsage` | new | `class implements UsagePort` — `constructor(db: Kysely<UsageTables>)`; `record` throws `RangeError` on a negative or non-integer count or duration | yes |
| `FactRepository` | new | (apply: also exported `FactQuery` type) `createFactRepository(db: Kysely<UsageTables>)` (works on a handle or a transaction) → `list(q: { from: Date; to: Date; projectId?: ProjectId; changeId?: ChangeId }) => Promise<WorkflowFacts>` (all facts by instant, attempts included); `attemptsOfUnits(ids: readonly UnitId[]) => Promise<readonly AttemptFact[]>` (all retained, no window; used only for round attribution); `mergedChangeIds(q) => Promise<readonly ChangeId[]>`; `deleteBefore(cutoff: Date) => Promise<number>` | no |
| `PriceRepository` | new | `book() => Promise<PriceBook>`; `setOverride(o: PriceOverride, at: Date)`; `removeOverride(modelId: string) => Promise<boolean>`; `setAlias(a: ModelAlias, at: Date)`; `removeAlias(from: string) => Promise<boolean>` | no |
| `SettingsRepository` | new | `get(at: Date) => Promise<Versioned<UsageSettings>>` (`insert … on conflict (id) do nothing` with the default at version 1, then select); `update(expectedVersion: number, s: UsageSettings, at: Date) => Promise<Versioned<UsageSettings> \| undefined>` (`undefined` on version mismatch) | no |
| `createUsageFactsProjector` | new | `<DB extends UsageTables>() => Projector<DB, DomainEvent>` (name `usage-facts`) | yes |
| `UsageDeps` | new | `{ db: Kysely<OutboxTables & UsageTables>; catalog: PriceCatalog; clock: Clock; logger: Logger; tracer: Tracer }` | yes |
| `CostsQuery` / `WorkflowQuery` | new | `CostsQuery = { from: Date; to: Date; projectId?: ProjectId; changeId?: ChangeId; groupBy: UsageGrouping; timeZone?: string }`; `WorkflowQuery = { from: Date; to: Date; projectId?: ProjectId; changeId?: ChangeId; targetMix?: TierShares }` (`now` is `deps.clock.now()`) | yes |
| `UsageReports` | new | `costs(q: CostsQuery): Async<UsageAggregate, "invalid-query">` (`invalid-query`: `from >= to` or unknown time zone); `workflow(q: WorkflowQuery): Async<WorkflowMetrics, "invalid-query">` | yes |
| `createUsageReports` | new | `(deps: UsageDeps) => UsageReports` | yes |
| `UsagePrices` | new | `list(): Promise<{ overrides: readonly PriceOverride[]; aliases: readonly ModelAlias[] }>`; `setOverride(raw: unknown): Async<PriceOverride, "invalid-price">`; `removeOverride(modelId: string): Promise<boolean>`; `setAlias(raw: unknown): Async<ModelAlias, "invalid-price">`; `removeAlias(from: string): Promise<boolean>` | yes |
| `createUsagePrices` | new | `(deps: UsageDeps) => UsagePrices` | yes |
| `UsageSettingsService` | new | `get(): Promise<Versioned<UsageSettings>>`; `update(expectedVersion: number, raw: unknown): Async<Versioned<UsageSettings>, "settings-conflict" \| "invalid-settings">` | yes |
| `createUsageSettings` | new | `(deps: UsageDeps) => UsageSettingsService` | yes |
| `RetentionSweep` | new | `run(): Promise<{ records: number; facts: number }>` (one `db.transaction()`; `SqliteUsage` and the fact repository built on the trx); `start(): void` (marks a run in progress synchronously, then runs; each run's `finally` schedules the next run 24 h later before the in-progress promise resolves; the scheduler callback likewise marks the run synchronously); `stop(): Promise<void>` (cancels the timer, sets `stopped` so `finally` never reschedules, resolves after a run in progress settles); `settled(): Promise<void>` (resolves when no run is in progress, after the next timer is scheduled) | yes |
| `createRetentionSweep` | new | `(deps: UsageDeps & { scheduler?: Scheduler; beforeDelete?: () => Promise<void> }) => RetentionSweep` (default scheduler `setTimeout`; `beforeDelete` is a `/** test hook */`, run after the settings read and before the transaction opens, used to hold or fail a run; as `DispatchLoop.onRun`). Apply deviation: also `settings?: Pick<SettingsRepository, "get">` (test hook, final review: the new `retention_days` CHECK makes an invalid row impossible to insert, so the sweep's refusal of an invalid stored retention is tested by injection); `run()` refuses to delete and logs `warn` when the stored retention fails `validateUsageSettings` | yes |
| `piPriceCatalog` | new | `() => PriceCatalog` over pi-ai's built-in catalog (`getBuiltinProviders`/`getBuiltinModels`, as `model-pools`' `piModelRegistry`; apply deviation from `builtinModels()`: same data without constructing providers) | yes |
| `@livespec/usage/testing` | new | `StaticPriceCatalog` (`new StaticPriceCatalog(entries: readonly { provider: string; modelId: string; rates: ModelRates }[])`); `ManualScheduler implements Scheduler` (`advance(ms): void` fires due callbacks synchronously, `pending(): number`); `recordingLogger(): Logger & { entries: RecordedEntry[] }` (apply: `RecordedEntry` and `StaticPriceEntry`, `UsageTestbed` types exported); `usageRecord(overrides?: Partial<UsageRecord>): UsageRecord`; `setupUsage(opts?: { catalog?: PriceCatalog; start?: Date }) => Promise<{ store: TestStore<OutboxTables & UsageTables>; db; deps: UsageDeps; clock: ManualClock; logger; scheduler: ManualScheduler; usage: SqliteUsage; reports: UsageReports; prices: UsagePrices; settings: UsageSettingsService; sweep: RetentionSweep; emit(events: readonly DomainEvent[]): Promise<void> /* one transact recording them */; dispose(): Promise<void> }>` | yes |
| `AppDatabase` (web) | modified | `... & InputsTables & PoolsTables & McpTables & UsageTables` (apply: `mcp-server` #94 merged first) | no |
| `UsageToken`, `UsageReportsToken`, `UsagePricesToken`, `UsageSettingsToken`, `RetentionSweepToken` (web) | new | `token<UsagePort>("Usage")`, `token<UsageReports>("UsageReports")`, `token<UsagePrices>("UsagePrices")`, `token<UsageSettingsService>("UsageSettings")`, `token<RetentionSweep>("RetentionSweep")` | no |
| `AppAdapters.priceCatalog` / `AppAdapters.scheduler` (web) | modified | `priceCatalog?: PriceCatalog` (absent → `piPriceCatalog()`); `scheduler?: Scheduler` (absent → default) | no |

---

## Task 1: Catalog events — implements 1

**Covers:** 1.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`

**Interfaces:** Produces the three payloads and the 23-type `EVENT_TYPES` (Contracts).

- [ ] **Step 1:** In `catalog.test.ts`, add samples for the three types (`review.finished` with and without `unitId`, `unit.attempt-finished { round: 1, outcome: "green" }`, `decider.decided { decision: "session", entry: "jev", failedEntries: [] }`), extend the ordered list to 23 types and the size check to 23, and add test "workflow outcome events": a unit review event has `unitId`, a whole-change one has none, and all three type-check as `DomainEvent`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/events` → FAIL.
- [ ] **Step 3:** Add the payloads to `EventPayloads` and the keys to `EVENT_TYPE_KEYS` after `project.settings-changed`; import `UnitId` and `PhaseKind` already present.
- [ ] **Step 4:** Run `bun test packages/contracts` and `bun run typecheck` → PASS (the exhaustiveness scenario keeps working through `satisfies Record<EventType, true>`).
- [ ] **Step 5:** Commit `feat(contracts): review.finished, unit.attempt-finished and decider.decided events`.

---

## Task 2: Package scaffold and pricing domain — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/usage/package.json`, `packages/usage/src/index.ts`, `packages/usage/src/testing.ts`, `packages/usage/src/domain/{model-id.ts,prices.ts,price-validation.ts,cost.ts}` with `*.test.ts` beside each
- Create: `tests/repo/usage-entries.test.ts`, `tests/repo/usage-guard.test.ts`
- Modify: root `package.json` (`devDependencies` `"@livespec/usage": "workspace:*"`), `bun.lock`

**Interfaces:** Produces `ModelRates`, `ModelRateTier`, `PriceCatalog`, `parseModelId`, `PriceOverride`, `ModelAlias`, `PriceBook`, `ResolvedPrice`, `resolvePrice`, `validateOverride`, `validateAlias`, `RecordCost`, `costOf`, `CostSummary`, `sumCosts`, `StaticPriceCatalog`, `usageRecord` (Contracts).

- [ ] **Step 1:** Copy `packages/sample` to `packages/usage`, rename, set entries, `bun add -E kysely@0.29.9 @earendil-works/pi-ai@1.8.0` and workspace deps as in `packages/inputs/package.json`; add to root `devDependencies`; `bun install`.
- [ ] **Step 2:** Write `tests/repo/usage-guard.test.ts` from `projects-guard.test.ts` with `SRC = "packages/usage/src/"` and an extra rule rejecting `node:` and `bun:` imports in `domain/` (tests: invariant holds; `Date.now()`, `process.env`, `kysely` and `node:fs` in a fixture domain file are each reported). Write `tests/repo/usage-entries.test.ts`: `.` exports `createUsageReports` (placeholder until Task 7: assert `sumCosts`), `./testing` exports `StaticPriceCatalog`.
- [ ] **Step 3:** Failing domain tests:
  - `model-id.test.ts`: `anthropic/claude-x` → `{ provider: "anthropic", model: "claude-x" }`; `a/b/c` → provider `a`, model `b/c`; `gpt-y` → no provider.
  - `prices.test.ts` (with `StaticPriceCatalog`): registry price; all-zero registry rates → unpriced; unknown → unpriced; override wins (`source: "override"`); all-zero override → priced 0; alias to priced model; alias once (`a/x→b/y`, `b/y→a/x`, override on `b/y` only: `a/x` priced by `b/y` override, `b/y` resolves to `a/x` registry/unpriced without following); "alias onto a zero-rate registry model is unpriced"; ambiguous bare id unpriced and unambiguous bare id priced (the catalog fake implements the bare-id rule).
  - `price-validation.test.ts`: self alias, rate `-1`, `NaN`, `Infinity`, missing field → `invalid-price`; valid override passes.
  - `cost.test.ts`: opus scenario 1M each at 4/20/0.2/5 → `29_200_000_000` nano-USD; tier scenario 150,000 input at base 0.11, tier above 100,000 at 0.55 → `82_500_000`; tier chosen on `input + cacheRead + cacheWrite`; half-up rounding (`0.0005` nano → 1); `sumCosts` of [] → priced 0, of [priced 2, unpriced] → partial 2 with 1, of [unpriced, unpriced] → unpriced 2 with no `nanoUsd` key.
- [ ] **Step 4:** Run `bun test packages/usage tests/repo/usage-*` → FAIL.
- [ ] **Step 5:** Implement per Contracts. `costOf`: rate per token kind × tokens × 1000, `Math.floor(x + 0.5)` per kind, sum; tier = max `inputTokensAbove` below the input sum. `StaticPriceCatalog` applies the bare-id rule over its entries.
- [ ] **Step 6:** Run tests, typecheck, lint, format → PASS.
- [ ] **Step 7:** Commit `feat(usage): package scaffold, prices and cost`.

---

## Task 3: Aggregates domain — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/usage/src/domain/{aggregate.ts,group-key.ts}`, `packages/usage/src/domain/{aggregate.test.ts,aggregate-sum.test.ts}`

**Interfaces:** Consumes `RecordCost`, `sumCosts`, `parseModelId`. Produces `USAGE_GROUPINGS`, `UsageGrouping`, `UsageRow`, `UsageAggregate`, `aggregate` (Contracts).

- [ ] **Step 1:** Failing `aggregate.test.ts`: all unpriced total (every record unpriced → total `unpriced`, no `nanoUsd`); day in `Asia/Ho_Chi_Minh` for `2026-01-01T23:30Z` → `2026-01-02`; tier grouping keeps untiered records in a `null` row, rows add up; provider rows `anthropic` and `codex` (bare `gpt-y`, agent `codex`); cache hit rate 300/700 → 0.7, none when input and cache read are 0; mixed row `partial`; all-unpriced model row `unpriced`; steps of one session keep their phase and unit (grouping by `phase`).
- [ ] **Step 2:** Failing `aggregate-sum.test.ts` ("Totals equal the sum of their rows"): deterministic generator (seeded LCG in the test) of 1,000 records over 5 models with rates including `0.011`, `0.2`, one unpriced; for every grouping, `total.cost` equals `sumCosts` of the row costs re-expanded, token totals and `records` equal row sums, `unpricedRecords` equal.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement `groupKey(record, groupBy, timeZone)` (day via a cached `Intl.DateTimeFormat("en-CA", { timeZone, year, month, day })`) and `aggregate` (one pass, `Map<key, accumulator>`, sort keys with `null` last).
- [ ] **Step 5:** Run tests, typecheck, lint, format → PASS.
- [ ] **Step 6:** Commit `feat(usage): cost and token aggregates`.

---

## Task 4: Workflow metrics domain — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/usage/src/domain/facts.ts`, `packages/usage/src/domain/metrics/{change-costs.ts,unit-rounds.ts,reviews-decider.ts,cache.ts,tier-mix.ts,time.ts,index.ts}` with `*.test.ts` beside each

**Interfaces:** Consumes `RecordCost`, `sumCosts`. Produces `ChangeFact`, `RequestFact`, `ReviewFact`, `AttemptFact`, `DecisionFact`, `WorkflowFacts`, `TierShares`, `WorkflowMetrics`, `computeWorkflowMetrics` (Contracts). Each metric file exports one pure function over records and facts; `index.ts` composes them.

- [ ] **Step 1:** Failing `change-costs.test.ts`: cost per merged change A 4 + B 2 (merged), C 10 (open) → priced 3 USD; no merged → `"none"`; mean rounds half up (`(1+2)/2` nano → 2); a `partial` sum keeps its `unpricedRecords` and an `unpriced` sum is returned unchanged; per change and per phase use window records.
- [ ] **Step 2:** Failing `unit-rounds.test.ts`: first attempt green rate (U1 round 1 green, U2 red then green → 0.5 and 1.5); rates per builder model (M1 → 1, M2 → 0, reviewer M3 absent); cost per fix round (record before, at the same instant as, and after round 1 → rounds 1, 1, 2); after-last-attempt bucket; round attribution uses `unitAttempts` (an attempt before the window still counts) while rates and rounds per unit use the window `facts.attempts` only (a unit with a window attempt and no window record is counted; an attempt after `to` is not); cost per unit 1 + 2 = 3 USD; builder pick by instant then id.
- [ ] **Step 3:** Failing `reviews-decider.test.ts`: stuck count 2 of (2 stuck, 1 question); findings per review (4, 0) → 2, per persona; decider fallbacks (2 by `jev`, 1 `rules` after `jev` failed → answers `{ jev: 2 }`, fallbacks 1, failures `{ jev: 1 }`).
- [ ] **Step 4:** Failing `cache.test.ts`: hit rate per role (implementer 0.9, reviewer 0.5); loss after effort change (10,000 → 1,000 with `medium` → `high` → 1); same effort → 0; ordering by instant then id.
- [ ] **Step 5:** Failing `tier-mix.test.ts`: 3 `broad` + 1 `deep` → `{ basic: 0, broad: 75, deep: 25, frontier: 0 }` next to the target; tier from the first tiered record; decider records and records without a session excluded; no tier → `none`; shares unrounded (1 of 3 → `33.33…`).
- [ ] **Step 6:** Failing `time.test.ts`: plan 10:00 → build 11:00 → merged 14:00 gives plan 1 h, build 3 h; open review since 10:00 at now 13:00 → 3 h; abandoned ends the phase; request 10:00 → 10:20 → 20 min; open request since 09:00 at 12:00 → aged 3 h.
- [ ] **Step 7:** Run `bun test packages/usage/src/domain/metrics` → FAIL.
- [ ] **Step 8:** Implement each function per design D7, then `computeWorkflowMetrics`; add an `index.test.ts` asserting it composes the families on one shared fixture.
- [ ] **Step 9:** Run tests, typecheck, lint, format → PASS.
- [ ] **Step 10:** Commit `feat(usage): workflow metrics`.

---

## Task 5: Store: schema, records adapter, settings, prices — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/usage/src/store/{schema.ts,migrations.ts,rows.ts,sqlite-usage.ts,price-repository.ts,settings-repository.ts,index.ts}`, tests `migrations.test.ts`, `sqlite-usage.test.ts`, `price-repository.test.ts`, `settings-repository.test.ts`
- Create: `packages/usage/src/domain/settings.ts` (+ test)
- Modify: `packages/usage/src/index.ts`

**Interfaces:** Produces `UsageTables`, `usageMigrations`, `SqliteUsage`, `PriceRepository`, `SettingsRepository`, `UsageSettings`, `DEFAULT_USAGE_SETTINGS`, `validateUsageSettings` (Contracts).

- [ ] **Step 1:** Failing `migrations.test.ts`: on `createTestStore({ modules: [usageMigrations] })` all nine tables exist and `kysely_migration` lists `202612100100_usage_create_tables`.
- [ ] **Step 2:** Failing `sqlite-usage.test.ts`: `describeUsageContract("SqliteUsage", …)` on a fresh test store per case, each store pushed to an array disposed in `afterAll`; "records survive a restart" (file store in a temp dir via `openStore` + `migrateToLatest`, close, reopen, equal fields); "negative token count is rejected" (`output: -1` and `input: 1.5` throw, nothing listed).
- [ ] **Step 3:** Failing `settings.test.ts` (domain) and `settings-repository.test.ts`: default 92 at version 1; update at version 1 → version 2; stale version → `undefined`; `validateUsageSettings` refuses 0, 3651, 1.5.
- [ ] **Step 4:** Failing `price-repository.test.ts`: set/replace/remove override round-trip; set/remove alias; `book()` maps.
- [ ] **Step 5:** Run → FAIL.
- [ ] **Step 6:** Implement schema and migration (SQL per Contracts, one `sql` per statement), row mappers (throw naming the id on an unknown stored role/tier/effort/phase), `SqliteUsage` (`insert … on conflict (id) do nothing`, select, compare as `InMemoryUsage.sameRecord`; validation before insert), repositories.
- [ ] **Step 7:** Run tests, typecheck, lint, format → PASS.
- [ ] **Step 8:** Commit `feat(usage): tables, SQLite usage port, prices and settings storage`.

---

## Task 6: Store: facts projector and retention queries — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 4, Task 5

**Files:**
- Create: `packages/usage/src/store/{facts-projector.ts,fact-repository.ts}`, tests `facts-projector.test.ts`, `fact-repository.test.ts`
- Modify: `packages/usage/src/store/index.ts`, `packages/usage/src/index.ts`

**Interfaces:** Consumes Task 1 events and the Task 4 fact types from `domain/facts.ts`. Produces `createUsageFactsProjector`, `FactRepository` (Contracts).

- [ ] **Step 1:** Failing `facts-projector.test.ts` (test store, `attachProjectors`, `transact` recording events): one row per relevant event for all seven types; "fact commits with its event" (unit records `change.merged` then throws → no row); "same event once" (same `review.finished` and `unit.attempt-finished` projected twice → one row each, and `computeWorkflowMetrics` over the listed facts gives findings per review and rounds per unit from one event each); "unrelated events write nothing" (`input.queued`, `doc.version-created`); "answer closes the request fact" (10:00 → 10:20); "second answer keeps the first time"; "answer before open in one unit is ignored"; answer for an unknown request ignored.
- [ ] **Step 2:** Failing `fact-repository.test.ts`: `list` by window/project/change (requests by `opened_at`; decisions by project only, ignoring `changeId`); `attemptsOfUnits` returns attempts before the window; `mergedChangeIds`; works on a `db.transaction()` handle; `deleteBefore(cutoff)` removes rows of all five tables older than the cutoff and returns the count.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement the projector (switch over the event type with a `default` that ignores; `insert … on conflict do nothing`; `request.answered` → `update … set answered_at where request_id = ? and answered_at is null`) and the repository.
- [ ] **Step 5:** Run tests, typecheck, lint, format → PASS.
- [ ] **Step 6:** Commit `feat(usage): workflow facts projector and queries`.

---

## Task 7: Services — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4, Task 6

**Files:**
- Create: `packages/usage/src/server/{deps.ts,traced.ts,usage-prices.ts,usage-settings.ts,usage-reports.ts,retention-sweep.ts,pi-price-catalog.ts}` with tests beside each
- Modify: `packages/usage/src/testing.ts` (`ManualScheduler`, `setupUsage`), `packages/usage/src/index.ts`, `tests/repo/usage-entries.test.ts` (assert `createUsageReports`)

**Interfaces:** Consumes everything above. Produces `UsageDeps`, `UsageReports`, `createUsageReports`, `UsagePrices`, `createUsagePrices`, `UsageSettingsService`, `createUsageSettings`, `RetentionSweep`, `createRetentionSweep`, `piPriceCatalog`, `ManualScheduler`, `setupUsage` (Contracts). `traced.ts` copies the helper from `packages/projects/src/server/traced.ts`.

- [ ] **Step 1:** Failing `usage-prices.test.ts`: invalid price refused and nothing stored; override, alias and removal change later `reports.costs` results for records stored before ("Removing an override restores the registry price").
- [ ] **Step 2:** Failing `usage-settings.test.ts`: default retention; stale update `settings-conflict`; out of range `invalid-settings` with version unchanged.
- [ ] **Step 3:** Failing `usage-reports.test.ts`: filters narrow the records (P1/C1); `from >= to` and time zone `Mars/Base` → `invalid-query`; `workflow` over records and projected facts returns cost per merged change and first-attempt green rate on a small end-to-end fixture (records through `SqliteUsage`, events through `transact`).
- [ ] **Step 4:** Failing `retention-sweep.test.ts` (with `ManualClock`, `ManualScheduler`, `recordingLogger`; after each `start`/`advance`, `await sweep.settled()`): "records older than the retention are removed" (93, 92, 1 days → only 93 deleted, facts likewise); "sweep repeats daily" (start, advance 24 h twice → 3 runs); "failed run does not stop the sweep" (first run fails through a `beforeDelete` hook that throws once, `warn` logged, second run deletes); "shorter retention applies on the next run" (30 days); "a slow run delays the next schedule" (a deferred `beforeDelete` holds the run: `pending()` is 0 until it resolves); "stop during a run does not reschedule" (stop while held, release, `await stop()` → `pending()` 0); `stop` cancels the pending timer.
- [ ] **Step 5:** Failing `pi-price-catalog.test.ts`: `anthropic/claude-opus-5-5` → 4/20/0.2/5; `amazon-bedrock/anthropic.claude-haiku-5-5` has a tier above 100,000; a model with all-zero rates is returned as zeros (unpriced is decided by `resolvePrice`); bare `gpt-4o` (listed by `openai` at 2.5 and `cloudflare-ai-gateway` at 1.25 input) → `undefined`; bare `claude-fable-5` (same rates everywhere) → its rates.
- [ ] **Step 6:** Run → FAIL.
- [ ] **Step 7:** Implement services per design D4, D7, D8, D11. Reports: `UsagePort.list` for records (window, project, change); `FactRepository.list`; merged changes' retained records listed by change id; `costOf` closure over `PriceRepository.book()` read once per call. Sweep: cutoff `now − retentionDays × 86_400_000`; one `db.transaction()` with `new SqliteUsage(trx).deleteBefore` and `createFactRepository(trx).deleteBefore`; in `finally`, schedule the next run unless `stopped`. Reports: records from `UsagePort.list` and facts from `list` for the window, then `attemptsOfUnits` for the records' unit ids as `unitAttempts`. Repositories over a transaction take `trx as unknown as Kysely<UsageTables>` with a one-line comment, as `packages/inputs/src/server/deps.ts` does.
- [ ] **Step 8:** Run `bun test packages/usage tests/repo`, typecheck, lint, format → PASS.
- [ ] **Step 9:** Commit `feat(usage): reports, prices, settings and retention services`.

---

## Task 8: Composition root wiring — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts}`, `apps/web/package.json`, `tests/web/composition/{wire.test.ts,compose.test.ts}`, `bun.lock`

**Interfaces:** Consumes the `@livespec/usage` services. Produces the five usage tokens and `AppAdapters.priceCatalog`/`scheduler` (Contracts).

- [ ] **Step 1:** Failing `wire.test.ts` cases: "Usage from fakes" (test store with `usageMigrations` added to `MODULES`, `StaticPriceCatalog`, record through `UsageToken`, `transact` a `change.merged` → `UsageReportsToken.workflow` counts it merged and `costs` lists the record's cost); "Retention sweep stops on dispose" (`ManualScheduler`; resolve the sweep, `start()`, `await settled()`, assert `pending() === 1`; `scope.dispose()` → `pending() === 0` and the stop ran before the store closed); extend "container from fakes" to resolve the five tokens.
- [ ] **Step 2:** Failing `compose.test.ts`: "container from AppConfig" lists the `usage` migration applied and resolves the usage tokens.
- [ ] **Step 3:** Run `bun test tests/web/composition` → FAIL.
- [ ] **Step 4:** Implement: `UsageTables` in `AppDatabase`; tokens; in `wireApp` attach `createUsageFactsProjector()` next to the references projector, bind `UsageToken` (`new SqliteUsage(store)`), reports, prices, settings and `RetentionSweepToken` (`singleton(..., { dispose: (s) => s.stop() })`, awaited by the scope before the store closes); add `AppAdapters.priceCatalog?` and `AppAdapters.scheduler?`, building `piPriceCatalog()` lazily inside the usage singletons' factory only when `priceCatalog` is absent; in `composeApp` add `usageMigrations` and call `scope.resolve(RetentionSweepToken).start()` after `AppSettingsToken.ensure`; add `@livespec/usage` to `apps/web/package.json`; `bun install`.
- [ ] **Step 5:** Run `bun run check` → PASS (includes `bun run build`; check the web server bundle builds with `providers/all` and report its size change).
- [ ] **Step 6:** Commit `feat(usage): wire usage services into the composition root`.

---

## Scenario → test

**specs/usage-metrics/spec.md**
- Entries resolve → `tests/repo/usage-entries.test.ts` › "entries resolve"
- Impure domain code is refused → `tests/repo/usage-guard.test.ts` › "impure domain code is refused"
- Adapter passes the port contract → `packages/usage/src/store/sqlite-usage.test.ts` › `describeUsageContract("SqliteUsage")`
- Records survive a restart → `sqlite-usage.test.ts` › "records survive a restart"
- Negative token count is rejected → `sqlite-usage.test.ts` › "negative token count is rejected"
- Steps of one session keep their own phase and unit → `domain/aggregate.test.ts` › "steps of one session keep their own phase and unit"
- Registry price → `domain/cost.test.ts` › "registry price"
- Tier threshold → `domain/cost.test.ts` › "tier threshold"
- Zero registry rates are unpriced → `domain/prices.test.ts` › "zero registry rates are unpriced"
- Unknown model is unpriced → `domain/prices.test.ts` › "unknown model is unpriced"
- Ambiguous bare id → `domain/prices.test.ts` › "ambiguous bare id"; `server/pi-price-catalog.test.ts` › "ambiguous bare id"
- Unambiguous bare id → `domain/prices.test.ts` › "unambiguous bare id"
- Override wins over the registry → `domain/prices.test.ts` › "override wins over the registry"
- Alias maps onto a priced model → `domain/prices.test.ts` › "alias maps onto a priced model"
- Aliases are followed once → `domain/prices.test.ts` › "aliases are followed once"
- Free model by override → `domain/prices.test.ts` › "free model by override"
- Invalid price is refused → `domain/price-validation.test.ts`; `server/usage-prices.test.ts` › "invalid price is refused"
- Removing an override restores the registry price → `server/usage-prices.test.ts` › "removing an override restores the registry price"
- Totals equal the sum of their rows → `domain/aggregate-sum.test.ts` › "totals equal the sum of their rows"
- Mixed row → `domain/aggregate.test.ts` › "mixed row"
- All unpriced row → `domain/aggregate.test.ts` › "all unpriced row"
- All unpriced total → `domain/aggregate.test.ts` › "all unpriced total"
- Filters narrow the records → `server/usage-reports.test.ts` › "filters narrow the records"
- Days follow the time zone → `domain/aggregate.test.ts` › "days follow the time zone"
- Missing attribute keeps the record → `domain/aggregate.test.ts` › "missing attribute keeps the record"
- Provider from the model id → `domain/aggregate.test.ts` › "provider from the model id"
- Cache hit rate → `domain/aggregate.test.ts` › "cache hit rate"
- Fact commits with its event → `store/facts-projector.test.ts` › "fact commits with its event"
- Same event once → `store/facts-projector.test.ts` › "same event once"
- Answer closes the request fact → `store/facts-projector.test.ts` › "answer closes the request fact"
- Cost per merged change → `domain/metrics/change-costs.test.ts` › "cost per merged change"
- No merged change → `domain/metrics/change-costs.test.ts` › "no merged change"
- First attempt green rate → `domain/metrics/unit-rounds.test.ts` › "first attempt green rate"
- Rates per builder model → `domain/metrics/unit-rounds.test.ts` › "rates per builder model"
- Cost per fix round → `domain/metrics/unit-rounds.test.ts` › "cost per fix round"
- Cost per unit → `domain/metrics/unit-rounds.test.ts` › "cost per unit"
- Stuck count → `domain/metrics/reviews-decider.test.ts` › "stuck count"
- Findings per review → `domain/metrics/reviews-decider.test.ts` › "findings per review"
- Decider fallbacks → `domain/metrics/reviews-decider.test.ts` › "decider fallbacks"
- Cache hit rate per role → `domain/metrics/cache.test.ts` › "cache hit rate per role"
- Cache lost after an effort change → `domain/metrics/cache.test.ts` › "cache lost after an effort change"
- Same effort is not a loss → `domain/metrics/cache.test.ts` › "same effort is not a loss"
- Mix against target → `domain/metrics/tier-mix.test.ts` › "mix against target"
- Time per phase → `domain/metrics/time.test.ts` › "time per phase"
- Open phase runs to now → `domain/metrics/time.test.ts` › "open phase runs to now"
- Open request ages → `domain/metrics/time.test.ts` › "open request ages"
- Default retention → `server/usage-settings.test.ts` › "default retention"
- Stale update is refused → `server/usage-settings.test.ts` › "stale update is refused"
- Retention out of range → `server/usage-settings.test.ts` › "retention out of range"
- Records older than the retention are removed → `server/retention-sweep.test.ts` › "records older than the retention are removed"
- Sweep repeats daily → `server/retention-sweep.test.ts` › "sweep repeats daily"
- Failed run does not stop the sweep → `server/retention-sweep.test.ts` › "failed run does not stop the sweep"
- Shorter retention applies on the next run → `server/retention-sweep.test.ts` › "shorter retention applies on the next run"

**specs/domain-contracts/spec.md**
- Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts` › "lists the 23 types in catalog order without duplicates"
- Payloads carry their subjects → `catalog.test.ts` › samples typed as `EventPayloads` (existing, extended)
- Handlers switch exhaustively → existing typecheck test in `catalog.test.ts` (unchanged)
- Workflow outcome events → `catalog.test.ts` › "workflow outcome events"

**specs/composition-root/spec.md**
- Container from AppConfig → `tests/web/composition/compose.test.ts` › "container from AppConfig"
- App settings default from the home directory → `compose.test.ts` (unchanged)
- Settings reach the adapters → `compose.test.ts` (unchanged)
- Store is closed last → `wire.test.ts` existing disposal test (unchanged)
- Container from fakes → `wire.test.ts` › "container from fakes"
- Wired item sources feed the index → `wire.test.ts` (unchanged)
- Model pools service uses the app store and limits → `compose.test.ts` (unchanged)
- Data directory from before the mcp migrations, Shared read tools are registered, Unwired status reader answers unavailable, Unwired project forge answers unavailable → `compose.test.ts` / `wire.test.ts` (from `mcp-server` #94, unchanged)
- Input queue from fakes → `wire.test.ts` (unchanged)
- Tea config path reaches the forge services → `compose.test.ts` (unchanged)
- No DSN binds the no-op tracer → `compose.test.ts` (unchanged)
- DSN binds the Sentry adapters → `compose.test.ts` (unchanged)
- Durable docs service uses the app store → `compose.test.ts` (unchanged)
- Usage from fakes → `wire.test.ts` › "Usage from fakes"
- Retention sweep stops on dispose → `wire.test.ts` › "Retention sweep stops on dispose"
