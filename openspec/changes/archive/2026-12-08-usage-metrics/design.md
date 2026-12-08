## Context

`brainstorm.md` holds the agreed approach (records and facts stored, everything else computed on read) and the event decisions. This file records how it is built.

Already merged and reused:

- `@livespec/contracts`: `UsagePort`, `UsageRecord`, `UsageQuery`, `InMemoryUsage`, `describeUsageContract`; `TokenUsage`/`addUsage`; the event catalog, `EventBus`, `Clock`, `IdGenerator`, `Logger`, `Tracer`; `ModelTier`, `Effort`, `PhaseKind`, `ProjectMode`, `SessionRole`.
- `@livespec/store`: module migrations, `transact`, `attachProjectors`/`Projector` (run before commit over the unit's events), `Scheduler`, `createTestStore`.
- Package pattern of `@livespec/projects` and `@livespec/inputs`: pure `src/domain/`, Kysely `src/store/`, `src/server/` services wrapped in `traced`, a repo guard test keeping `domain/` pure.
- pi-ai 1.8.0 (`@earendil-works/pi-ai/providers/all` › `builtinModels()`): 1666 chat models over 42 providers, `cost` in USD per million tokens (`input`, `output`, `cacheRead`, `cacheWrite`, optional `tiers` with `inputTokensAbove`); 128 models carry all-zero rates; `calculateCost` picks the highest tier whose threshold the request's input + cache tokens exceed.

## Goals / Non-Goals

**Goals:**
- `@livespec/usage` with a SQLite `UsagePort`, prices, aggregates, workflow metrics, settings and retention.
- The three acceptance criteria proven on a real SQLite test store.
- Wired in the composition root.

**Non-Goals:**
- Producing usage records or the new events (owning changes); the Usage page and change-dialog Cost group (`ui-usage` #59); subscription limits; the target tier mix table (`decider-rules` #35 supplies it).

## Decisions

### D1. Package and layering
`packages/usage` (`@livespec/usage`): `src/domain/` (pure: prices, cost, aggregation, metrics, settings validation; imports only `@livespec/contracts`), `src/store/` (schema, migration module `usage`, repositories, the projector), `src/server/` (services), `src/testing.ts` (fakes: `StaticPriceCatalog`). Repo guard `tests/repo/usage-guard.test.ts` copied from `projects-guard`. Entries `.` and `./testing`. Dependencies: `@livespec/contracts`, `@livespec/store`, `kysely` 0.29.9, `@earendil-works/pi-ai` 1.8.0 (same pins as `@livespec/store`).

### D2. Money as integer nano-dollars
Cost is an integer number of nano-USD (1e-9 USD). Per record and per token kind, `round(rate_per_million × tokens × 1000)` with halves rounded up; a record's cost is the sum of its four parts. Every total is the integer sum of its rows, so "totals equal the sum of their rows" holds exactly. *Why not floats:* float sums depend on order and drift; micro-USD is too coarse for cheap cache reads (0.011 $/M × 100 tokens = 1.1 micro-USD).

### D3. Cost status: `priced`, `partial`, `unpriced`
A record's cost is `{ kind: "priced", nanoUsd, source: "registry" | "override" } | { kind: "unpriced" }`. Every reported cost (row, total, per change, phase, unit, round, merged change) is `CostSummary = { status: "priced", nanoUsd } | { status: "partial", nanoUsd, unpricedRecords } | { status: "unpriced", unpricedRecords }`, built by one `sumCosts` function; token totals sit next to it and include all records. An `unpriced` summary has no number at all, so no caller can show it as `$0`. *Why `partial` and not `null`:* a window with one unpriced model still has a useful priced sum, and the status says it is incomplete.

### D4. Prices: catalog, overrides, aliases
- Port `PriceCatalog { rates(provider: string | undefined, modelId: string): ModelRates | undefined }` owned by usage. Adapter `piPriceCatalog()` builds `builtinModels()` once; fake `StaticPriceCatalog` in `./testing`.
- Model ids: the part before the first `/` is the provider (`anthropic/claude-opus-5-5`); a bare id has none. With a provider the lookup is exact; a bare id matches when every registry entry with that id has the same rates, otherwise it is unpriced (the user can alias it).
- A registry entry whose four base rates are all 0 counts as unpriced: pi uses zeros for unknown prices. A user override of all zeros is a real price (free model).
- Resolution order for a record's model id: alias (one hop: `from → to`, the target is not re-aliased; an alias onto itself is refused) → user override of the resolved id → catalog → unpriced.
- Tiers: the highest tier whose `inputTokensAbove` is below the record's `input + cacheRead + cacheWrite`, as pi does. Overrides have no tiers.
- Overrides and aliases are stored in `usage_prices` and `usage_aliases`, keyed by model id; prices are applied on read, so a change applies to existing records.

### D5. Aggregates
`UsageReports.costs({ from, to, projectId?, changeId?, groupBy, timeZone? })` lists records through the `UsagePort` adapter's query, then a pure `aggregate(records, priceOf, groupBy, timeZone)`. `groupBy` is `day`, `provider`, `model`, `tier`, `role`, `project`, `change` or `phase`. Records missing the grouped attribute (no tier, no change) go to a row with key `null`, so no record is dropped and totals still equal the rows. `day` uses the IANA `timeZone` (default `UTC`) through `Intl.DateTimeFormat`. Rows also carry the cache hit rate `cacheRead / (input + cacheRead)` (no rate when both are 0). Provider for grouping: the id prefix, else the agent id, else `null`.

### D6. Workflow facts by projector
A `Projector` (`usage-facts`) attached to the store writes one fact row per relevant event inside the producing unit's transaction:

| Table | From | Columns |
|---|---|---|
| `usage_change_events` | `change.created`, `change.merged`, `change.abandoned`, `change.phase-entered` | event id, project, change, kind, phase kind, at |
| `usage_requests` | `request.opened`, `request.answered` | request (key), opened event id, project, change, kind, opened at, answered at |
| `usage_reviews` | `review.finished` | event id, project, change, unit, phase kind, persona, round, findings, at |
| `usage_unit_attempts` | `unit.attempt-finished` | event id, project, change, unit, round, outcome, at |
| `usage_decisions` | `decider.decided` | event id, project, decision, entry, failed entries (JSON), at |

Inserts are idempotent on the event id (`on conflict do nothing`); a request row is keyed by request id, so a repeated `request.opened` keeps one row. `request.answered` sets `answered_at` by request id only when it is unset; an answer for an unknown request (opened before this module existed) is ignored. Facts are selected and swept by `at` (requests by `opened_at`). Decider facts carry no change, so decider metrics filter by project only. *Why a projector, not a bus subscriber:* facts commit with their event, so a crash cannot lose one; the bus is after commit and best effort.

### D7. Metrics
`UsageReports.workflow({ from, to, projectId?, changeId?, targetMix?, now })` reads records and facts of the window and calls pure functions:

- **Cost per change** and **per phase**: sums of records by `changeId` and `phaseKind`. **Per merged change**: the `CostSummary` of all retained records of the changes with a `change.merged` fact in the window (not limited to the window), its `nanoUsd` divided by their count and rounded half up, `unpricedRecords` kept as is (`partial`), an `unpriced` summary returned unchanged; `none` when no change merged.
- Rates and rounds per unit use the window's attempts (selected by instant). For round attribution only, attempts are also loaded by unit id for every unit with a record in the window, not limited to the window, so a record's round is right when earlier attempts fall before `from`. Cache loss compares steps within the window only: the first step of a session in the window has no previous step.
- **Per unit** and **per fix round**: records with a `unitId`; a record belongs to round `1 + attempts of that unit finished strictly before its instant` (a record at the same instant as a finish counts to the finishing round); records after the last attempt are reported as `after-last-attempt`.
- **First-attempt green rate**: units whose round-1 attempt is `green` / units with a round-1 attempt. **Rounds per unit**: highest round per unit, averaged. Both also grouped by the model and tier of each round's builder: the round's first record of that unit with role `implementer` or `main` (reviewers, verifiers and decider records do not build), records ordered by `at`, then id; a round without one counts under no model.
- **Stuck count**: `stuck` requests opened in the window.
- **Findings per review**: mean `findings` over review facts, also per persona. Per reviewer model is left out: the event has no session id; add one to `review.finished` when needed.
- **Cache hit rate** per role and per model. **Cache loss after an effort change**: steps of a session ordered by `at`, then id; a step whose effort differs from the previous step of the same session while that previous step had `cacheRead > 0` and this step's `cacheRead` is below half of it; counted per model.
- **Decider**: per decision kind, answers by entry and fallbacks (`entry = rules`, counted only as fallbacks), and failures per entry from `failedEntries`.
- **Tier mix vs target**: share of distinct sessions per tier in percent, unrounded (tier of each session's first record that has one, else `none`; records without a session and `decider` records excluded) next to the given `targetMix`; without a target only the mix is returned.
- **Time per phase**: from a `change.phase-entered` to the next phase entry, merge or abandon of the change, or `now` when still open. **Waiting for the user**: opened → answered per request, plus the count and age of still-open requests.

### D8. Settings and retention
`usage_settings` holds one row: `retention_days` (integer 1 to 3650, default 92) and a version. `UsageSettings.get()` / `update(expectedVersion, { retentionDays })` with `settings-conflict` and `invalid-settings` refusals, following `projects`' app settings. `RetentionSweep.run()` reads the settings, then opens one `db.transaction()` and, on that transaction, builds `SqliteUsage` and the fact repository to delete records with `at < now − retention_days` (`deleteBefore`) and fact rows older than the same cutoff, then logs the counts (the store has one connection, so nothing inside may use the outer handle). `start()` runs once and schedules the next run 24 hours after each run settles, through a `Scheduler`; `stop(): Promise<void>` cancels the pending timer, prevents any reschedule and resolves when a run in progress has settled; `settled()` resolves when no run is in progress (test seam). The composition root binds it with `stop` as disposal (awaited before the store closes) and starts it after composition. *Why a usage setting, not `AppConfig`:* D29 keeps domain settings in SQLite; retention is changed from the app at runtime.

### D9. SQLite `UsagePort` adapter
`usage_records`: one row per record, `id` primary key, `at` epoch ms, attribution columns, the four token counts with `check (... >= 0)`, `duration_ms`, `decider_entry`. Indexes on `(project_id, at)`, `(change_id, at)`, `(session_id, at)`, `(at)`. `record` inserts with `on conflict do nothing`, then compares the stored row field by field; a different row returns `conflict` (same rule as `InMemoryUsage`). Passes `describeUsageContract`. A negative or fractional token count or duration throws before the insert (`UsagePort.record` has only `conflict` as a refusal and producers are application code, so a bad record is a programming error, not a refusal); the `check` constraints back this up.

### D10. Events added to the catalog
`review.finished { changeId, unitId?, phaseKind, persona?, round, findings }`, `unit.attempt-finished { changeId, unitId, round, outcome: "green" | "red" }`, `decider.decided { decision: "session" | "effort" | "build-mode" | "scoring", entry, failedEntries }`, appended to `EVENT_TYPE_KEYS` in this order. `entry` and `failedEntries` are plain strings (decider entry names, or `rules`).

### D11. Observability
Service methods run in `traced` spans (`usage.costs`, `usage.workflow`, `usage.prices.*`, `usage.settings.update`, `usage.retention`); the sweep logs deleted counts at `info` and failures at `warn` without throwing out of the timer.

## Risks / Trade-offs

- [A usage record may cover several provider requests, so the tier threshold is checked on the step's summed tokens] → can pick a higher tier than pi billed; accepted, costs are estimates.
- [`TokenUsage` has no 1-hour cache-write split, so Anthropic's 2× long writes are priced as short writes] → under-estimate on long-cache sessions; add the field to `TokenUsage` if it matters.
- [Bare model ids with different prices across providers stay unpriced] → visible as unpriced; the user aliases them.
- [Metrics read every record of the window into memory] → bounded by the 92-day retention; move to SQL aggregation if a window grows past a few hundred thousand records.
- [Facts from before this module existed are missing] → metrics cover only events after the migration; no backfill.
- [Round attribution compares a record's `at` with the attempt event's `occurredAt`; both must come from the application `Clock`] → producers use the injected `Clock`; noted for #24 and #42.
- [Cache-loss threshold (half of the previous read) is a heuristic] → constant in one domain function; tune with real data.

## Migration Plan

New migration module `usage` (`202612100100_usage_create_tables`, after `model-pools`' `202612100000_pools_create_tables`) with the records, facts, prices, aliases and settings tables; the settings row is created with the default on first read. Rollback drops the module's tables; nothing else reads them.

## Open Questions

None.
