# ui-usage Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-usage`, `usage-metrics`, `user-journeys`) and `design.md` (decisions D1–D14).

**Goal:** The app-level Usage page, the batched per-change cost and the Cost group component, on top of a `stackBy`-capable usage aggregate.

**Architecture:** `@livespec/usage` gains `agent` grouping and `stackBy` sub-rows (D1, D2). A new web feature `apps/web/src/lib/features/usage/` follows the feature-first layout: Valibot `schemas/`, pure `server/` services over `UsageReports`, thin `remote/` files, pure `domain/` formatting and chart layout, hooks and components; the route `src/routes/usage/+page.svelte` only composes. The dev fixture seeds usage and hosts the Cost group (the `change` dialog kind stays with `ui-timelines` #56).

**Tech Stack:** Bun, TypeScript, SvelteKit 3.5 remote functions (`query`, `query.batch`, `form`), Svelte 5.60 runes, Valibot 1.6, Tailwind 4 + shadcn-svelte, `bun:test`, Playwright (technical checks), e2e Army (journeys).

## Global Constraints

- Bun only; exact versions; no new third-party dependency (`@livespec/decider` is a workspace package).
- `#lib` imports, never `$lib`; components never import `*.remote.ts`; hooks export one `use…()` returning an exported interface (skill `svelte-coding-standards`).
- Every remote argument has a Valibot schema; no `'unchecked'`; forms use `field.as(...)`; mutations declare refreshes; `LIMIT` constants for `requested`.
- Unpriced is never shown as zero; money comes from integer nano-USD (1 USD = 1,000,000,000 nano-USD), formatted with 2 decimals (`$3.00`), 4 decimals below $0.01 (`$0.0083`).
- Copy fixed by the spec: "Usage", "Unpriced", "+ n unpriced", "No data", "None", "All projects", "Settings changed since they were loaded. Reload and try again.", and the estimate note "Costs are API-equivalent estimates, not a bill."
- Lint strict in production code; any suppression needs an owner-approved entry in `lint/exceptions.json` (ask first).
- English for code, docs and commits; commit after each task.

## Review Focus

- **Empty window**: no records → chart empty state "No usage in this window", totals `$0.00`, metrics "No data" (Task 5, `format.test.ts` + `chart-layout.test.ts` empty case).
- **All-unpriced day in the chart**: a day whose only records are unpriced must still render a bar (height by tokens is wrong for Cost) → Cost bar shows zero height with label "Unpriced"; test in `chart-layout.test.ts` (Task 5).
- **Filter naming a change of another project** (`?project=P1&change=<C of P2>`): server passes both filters → totals empty, not P2's data; test in `page-state.test.ts` keeps both ids and `usage-remote` service test asserts both filters reach `costs` (Tasks 4, 5).
- **Non-numeric and fractional form numbers** (`"1,5"`, empty rate, retention `30.5`, rate `-1`): non-numeric input is refused by the schema (`tests/web/usage/schemas.test.ts`); `30.5` and `-1` reach the service and its issue shows on the field (`tests/web/remote/domain-error.test.ts` path mapping, journeys "Refused rate is shown on its field" and "Retention out of range") (Tasks 2, 4, 8).
- **Batch with an invalid id**: `getChangeCost` refs with a malformed project or change id → the resolver returns `{ status: "invalid" }` for that ref (shown as "No data"), other refs unaffected, and the invalid ref never reaches `costs`; test in `change-costs.service.test.ts` (Task 4).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `UsageGrouping` | modified | adds `"agent"` to `USAGE_GROUPINGS` (`packages/usage/src/domain/group-key.ts`) | yes (package API) |
| `UsageRow` | modified | `{ key: string \| null; cost: CostSummary; tokens: TokenUsage; records: number; cacheHitRate?: number; stack?: readonly UsageSubRow[] }`; `UsageAggregate.total` is `Omit<UsageRow, "key" \| "stack">` | yes |
| `UsageSubRow` | new | `Omit<UsageRow, "stack">` | yes |
| `aggregate` | modified | `aggregate(records, costOf, groupBy: UsageGrouping, timeZone: string, stackBy?: UsageGrouping): UsageAggregate` | yes |
| `CostsQuery` | modified | adds `stackBy?: UsageGrouping` | yes |
| `invalidFromDomain` | new | `(error: DomainError<string>) => never` in `apps/web/src/lib/server/remote/domain-error.ts`; issues from `details.issues` `{ path: string; message: string }[]`, path split on `.`; no issues → one form-level message (`settings-conflict` → the fixed copy, else `error.message`) | yes (shared with later `ui-*`) |
| `errorFromDomain` | new | `(error: DomainError<string>, statusByCode?: Readonly<Record<string, number>>) => never`; default status 500 | yes |
| `UsageWindow` | new | `"24h" \| "7d" \| "30d" \| "90d"`; lengths 1, 7, 30, 90 days (`features/usage/domain/window.ts`) | no |
| `windowRange` | new | `(window: UsageWindow, now: Date) => { from: Date; to: Date }` with `to = now`, `from = now − length` | no |
| `costsArgSchema` | new | `{ window: UsageWindow; timeZone: string(1..64); projectId?: string; changeId?: string; groupBy: UsageGrouping; stackBy?: UsageGrouping }` | no |
| `workflowArgSchema` | new | `{ window: UsageWindow; projectId?: string; changeId?: string }` | no |
| `changeCostRefSchema` | new | `{ projectId: string(1..64); changeId: string(1..64) }`; `ChangeCostRef = InferOutput<typeof changeCostRefSchema>` | no |
| `ChangeCost` | new | `{ status: "ok"; changeId: string; cost: CostSummary; tokens: TokenUsage; records: number; cacheHitRate?: number } \| { status: "invalid" }` | yes (consumed by `ui-timelines`) |
| `ChangeCostBreakdown` | new | `{ perPhase: WorkflowMetrics["costPerPhase"]; perUnit: WorkflowMetrics["units"]["costPerUnit"] }` | yes |
| `costsQuery`, `filterIds` | new (deviation, internal) | `costsQuery(arg: CostsArg, now: Date): Result<CostsQuery, DomainError<"invalid-query">>`; `filterIds({ projectId?, changeId? }): Result<QueryFilters, …>` refuses malformed ids. Reason: shared arg → query mapping; malformed ids in query args fail with 400 (task review ruling) instead of being dropped | no |
| `workflowQuery`, `changeCosts`, `changeCostBreakdown` | modified (deviation, internal) | return `Result<…, DomainError>`; `workflowQuery` takes `ProjectModes` (`get(id)` → mode) instead of `Pick<ProjectService,"get">`. Reason: testable without a full Project; failed reads propagate instead of showing $0.00 | no |
| `scopesArgSchema` | new (deviation, internal) | `{ projectId?: id }` for `getUsageScopes`. Reason: every remote argument needs a schema | no |
| `UsageScopes` | new | `{ projects: { id: string; name: string }[]; changes: { id: string; name: string }[] }` (`changes` empty without project) | no |
| `priceOverrideFormSchema` | new | `{ modelId: string(1..200); rates: { input, output, cacheRead, cacheWrite: number } }` — only type checks; range and finiteness are refused by `UsagePrices.setOverride` so its issue paths (`rates.input`, …) and messages reach the fields | no |
| `modelAliasFormSchema` | new | `{ from: string(1..200); to: string(1..200) }` | no |
| `removePriceFormSchema` | new | `{ modelId: string(1..200) }`; `removeAliasFormSchema` `{ from: string(1..200) }` | no |
| `retentionFormSchema` | new | `{ expectedVersion: integer ≥ 1; retentionDays: number }` — range refused by `UsageSettingsService.update` (issue at `retentionDays`) | no |
| Remote `usage.remote.ts` | new | `getUsageCosts(costsArg): UsageAggregate`, `getWorkflowMetrics(workflowArg): WorkflowMetrics`, `getUsageScopes({ projectId?: string }): UsageScopes`, `getChangeCost = query.batch(changeCostRefSchema) → ChangeCost`, `getChangeCostBreakdown(changeCostRef): ChangeCostBreakdown` | yes (`getChangeCost`, `getChangeCostBreakdown` via `index.ts`) |
| Remote `prices.remote.ts` | new | `getUsagePrices(): { overrides; aliases }`; forms `setPriceOverride`, `removePriceOverride`, `setModelAlias`, `removeModelAlias` | no |
| Remote `usage-settings.remote.ts` | new | `getUsageSettings(): Versioned<UsageSettings>`; form `updateRetention` | no |
| `UsagePageState` | new | `{ view: "cost" \| "tokens" \| "breakdown"; window: UsageWindow; by: BreakdownDimension; projectId?: string; changeId?: string }`; `BREAKDOWN_DIMENSIONS` = the 8 groupings without `day`; `parsePageState(params: URLSearchParams): UsagePageState` (unknown values and `by=day` → defaults), `toSearch(state): string` (defaults omitted) | no |
| `parsePageState` | modified (deviation, internal) | takes `Pick<URLSearchParams, "get">` (Kit's `page.url.searchParams` is read-only); accepts only UUID-shaped ids (system ids are `crypto.randomUUID()`, `parseId` accepts `not-an-id`); `parseDimension(raw)` added. `goto` uses `{ reset: false }` (Kit 3 has no `keepFocus`/`noScroll`) | no |
| `UsagePriceForms` row forms | modified (deviation, internal) | `removeOverride(id)` / `removeAlias(id)` return `form.for(id)` instances (remote-functions rule for forms repeated in a list) | no |
| `CostGroup` / `ChangeCostCell` | new | Svelte components, props `{ projectId: string; changeId: string }`, exported from `features/usage/index.ts` | yes |
| Wire/compose deps `decorateUsageReports` | new | optional `(reports: UsageReports) => UsageReports` on `wireApp` adapters and `composeApp` `deps.ui`; absent in the binary | no |
| Fixture commands | new / modified | `seedUsage(arg?: { days?: 1 \| 20 }): string` (JSON `SeededUsage`), `usageCalls(): number`, `resetFixture` also clears seeded usage, retention, fixture prices, counter and targets | no (dev only) |
| `SeededUsage` | new | `{ projects: { id: string; name: string }[]; changes: { id: string; name: string; projectId: string }[] }` | no |
| `UsageSeedPorts` | new | `{ addProject(name: string): Promise<ProjectId>; createChange(projectId: ProjectId, key: string, base: string): Promise<ChangeId>; usage: UsagePort; prices: UsagePrices; settings: UsageSettingsService; emit(events: readonly DomainEvent[]): Promise<void>; clearUsage(projectIds: readonly ProjectId[]): Promise<void>; clock: Clock }` | no |
| Journey scenario source | modified | `tests/repo/journeys.test.ts` scenario set = living specs + active change deltas (D12) | no |

---

## Task 1: Stacked cost aggregates — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/usage/src/domain/group-key.ts`, `packages/usage/src/domain/aggregate.ts`, `packages/usage/src/server/usage-reports.ts`, `packages/usage/src/index.ts`
- Test: `packages/usage/src/domain/aggregate.test.ts`, `packages/usage/src/domain/aggregate-sum.test.ts`, `packages/usage/src/server/usage-reports.test.ts`

**Interfaces:** Produces `UsageGrouping` with `agent`, `UsageRow.stack`, `UsageSubRow`, `aggregate(..., stackBy?)`, `CostsQuery.stackBy` (Contracts).

- [ ] **Step 1:** Failing test "Group by agent": records with `agentId` `pi`, `codex` and none grouped by `agent` → row keys `["codex", "pi", null]`.
- [ ] **Step 2:** Failing test "Days stacked by provider": `anthropic/x` 1 USD and `openai/y` 2 USD at 2026-12-01, unpriced `local/z` at 2026-12-02, `groupBy: "day"`, `stackBy: "provider"` → row 1 `{ status: "priced", nanoUsd: 3e9 }` with `stack` keys `anthropic` (1e9), `openai` (2e9); row 2 `{ status: "unpriced", unpricedRecords: 1 }` with one sub-row `local` unpriced.
- [ ] **Step 3:** Failing test "No stack without stackBy": every row has `stack === undefined`.
- [ ] **Step 4:** Extend the property test in `aggregate-sum.test.ts` ("Rows equal the sum of their sub-rows"): 1,000 LCG records, `day`×`provider`; for every row, the sum of sub-row `nanoUsd` and of `unpricedRecords` equals the row's, each token kind and `records` equal sub-row sums; total equals sum of rows.
- [ ] **Step 5:** Run `bun test packages/usage` → the four tests fail.
- [ ] **Step 6:** Add `"agent"` to `USAGE_GROUPINGS` and `case "agent": return record.agentId ?? null;` in `groupKey`.
- [ ] **Step 7:** In `aggregate`, keep per-row a `Map<string | null, Accumulator>` for `stackBy` filled in the same loop; `finish` sub-accumulators sorted with `byKey`; set `stack` only when `stackBy` is given.
- [ ] **Step 8:** Failing test "Costs report stacks by a second grouping" in `usage-reports.test.ts` with `setupUsage` (two providers, one day) → one row, two sub-rows; then pass `q.stackBy` to `aggregate` in `costs`, and add `stackBy` to the span attributes.
- [ ] **Step 9:** Export `UsageSubRow` from `packages/usage/src/index.ts`; run `bun test packages/usage` and `bun run typecheck` → PASS.
- [ ] **Step 10:** Commit `feat(usage): stack cost aggregates by a second grouping and group by agent`.

---

## Task 2: Shared remote error mapping — implements 2

**Covers:** 2.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/remote/domain-error.ts`
- Test: `tests/web/remote/domain-error.test.ts`

**Interfaces:** Produces `invalidFromDomain`, `errorFromDomain` (Contracts).

- [ ] **Step 1:** Failing tests: (a) "Issues keep their paths": `invalidPrice` error with issues `rates.input`, `rates.output` → thrown value satisfies `isValidationError`, `issues` paths `[["rates","input"],["rates","output"]]` with the messages; (b) `settings-conflict` without issues → one issue with message "Settings changed since they were loaded. Reload and try again." and no path; (c) `errorFromDomain(domainError("invalid-query","x"), { "invalid-query": 400 })` throws an `HttpError` with status 400; unknown code → 500.
- [ ] **Step 2:** Run `bun test tests/web/remote` → FAIL (module missing).
- [ ] **Step 3:** Implement with `invalid` and `error` from `@sveltejs/kit`; read issues with `isRecord` guards (no type assertions).
- [ ] **Step 4:** Run → PASS; commit `feat(web): map domain errors to remote errors and form issues`.

---

## Task 3: Journey check over all specs — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `tests/repo/journeys.test.ts`, `tests/repo/journeys-check.ts`
- Create: `tests/repo/fixtures/spec-sources/openspec/specs/a/spec.md`, `tests/repo/fixtures/spec-sources/openspec/changes/x/specs/b/spec.md` (ADDED and MODIFIED), `tests/repo/fixtures/spec-sources/openspec/changes/archive/y/specs/c/spec.md`, `tests/repo/fixtures/journeys/good-seed-usage/support/seed.ts`

**Interfaces:** Produces `collectScenarios(root: string): Promise<Set<string>>` in `journeys-check.ts`.

- [ ] **Step 1:** Failing tests: `collectScenarios` over a fixture root with `openspec/specs/a/spec.md` and `openspec/changes/x/specs/b/spec.md` (ADDED and MODIFIED) and `openspec/changes/archive/y/specs/c/spec.md` → contains a and b scenarios, not c ("Journey of an active change"); seed fixture using `seedUsage` passes, one using `bumpFixture` still fails.
- [ ] **Step 2:** Run `bun test tests/repo/journeys.test.ts` → FAIL.
- [ ] **Step 3:** Implement `collectScenarios` with `Glob("openspec/specs/*/spec.md")` and `Glob("openspec/changes/*/specs/*/spec.md")` (skip `archive`), reusing `parseScenarios`; add `seedUsage` to `SEED_ALLOWED`; build the test's `scenarios` from `collectScenarios(ROOT)`.
- [ ] **Step 4:** Run → PASS; commit `test(repo): check journeys against every living spec and active change deltas`.

---

## Task 4: Usage server services and remote functions — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/features/usage/domain/window.ts`, `apps/web/src/lib/features/usage/domain.ts`, `apps/web/src/lib/features/usage/schemas/{usage-query,change-cost,prices,retention}.schema.ts`, `apps/web/src/lib/features/usage/server/{change-costs,scopes,workflow}.service.ts`, `apps/web/src/lib/features/usage/remote/{usage,prices,usage-settings}.remote.ts`
- Create (stub, replaced in Task 5): `apps/web/src/routes/usage/+page.svelte`, `apps/web/src/lib/features/usage/hooks/use-usage-page.svelte.ts`
- Modify: `apps/web/package.json` (`"@livespec/decider": "workspace:*"`), `bun.lock`
- Test: `tests/web/usage/{window,schemas,change-costs.service,scopes.service,workflow.service}.test.ts`

**Interfaces:** Consumes Task 1 (`CostsQuery.stackBy`, `agent`), Task 2 (`invalidFromDomain`, `errorFromDomain`). Produces the remote functions and schemas in Contracts; `changeCosts(reports: Pick<UsageReports,"costs">, refs: readonly ChangeCostRef[], now: Date): Promise<(ref) => ChangeCost>`; `changeCostBreakdown(reports: Pick<UsageReports,"workflow">, ref, now): Promise<ChangeCostBreakdown>`; `workflowQuery(arg, now, projects: Pick<ProjectService,"get">): Promise<WorkflowQuery>`; `usageScopes(projects: Pick<ProjectService,"list">, changes: Pick<ChangesService,"listChanges">, projectId?: string): Promise<UsageScopes>`.

- [ ] **Step 0:** Add `@livespec/decider` (`workspace:*`) to `apps/web/package.json` and run `bun install` (workspace package, approved with this plan; no third-party dependency).
- [ ] **Step 1:** Failing tests `window.test.ts`: `windowRange("7d", 2026-12-14T00:00Z)` → `from` 2026-12-07T00:00Z, `to` 2026-12-14T00:00Z; each of the four lengths.
- [ ] **Step 2:** Failing tests `schemas.test.ts`: `costsArgSchema` rejects `window: "1y"`, `groupBy: "colour"`, a 65-character time zone; `priceOverrideFormSchema` rejects a string rate and an empty `modelId`, accepts `rates.input: -1` (refused later by the service) and `0`; `retentionFormSchema` rejects a missing `expectedVersion` and accepts `0` (refused later by the service).
- [ ] **Step 3:** Failing tests `change-costs.service.test.ts` with a counting fake `costs`: 20 refs of P1 + 3 of P2 → `costs` called twice with `{ groupBy: "change", projectId, from: new Date(0), to: now + 1 ms }` ("One service call per project"); an id absent from the aggregate → `{ status: "ok", cost: { status: "priced", nanoUsd: 0 }, records: 0, tokens: ZERO_USAGE }` without `cacheHitRate` ("Change without usage"); a ref with a malformed project or change id → `{ status: "invalid" }` and its project never reaches `costs`.
- [ ] **Step 4:** Failing tests `workflow.service.test.ts`: `workflowQuery` with a project in mode `standard` → `targetMix` `{ basic: 20, broad: 53, deep: 26, frontier: 1 }` ("Tier mix against the project mode"); without project → no `targetMix`; with both project and change ids → both filters set.
- [ ] **Step 5:** Failing tests `scopes.service.test.ts`: projects as `owner/name`; changes only when a valid project id is given.
- [ ] **Step 6:** Run `bun test tests/web/usage` → FAIL.
- [ ] **Step 7:** Implement `domain/window.ts`, schemas, and the three services (pure over the `Pick<>` ports; ids parsed with `parseId`; invalid ids dropped).
- [ ] **Step 9:** Implement `usage.remote.ts` (resolve `UsageReportsToken`, `ProjectsToken`, `ChangesToken`, `ClockToken` from `getRequestEvent().locals.scope`; `invalid-query` → `errorFromDomain(e, { "invalid-query": 400 })`; `getChangeCost` via `query.batch`).
- [ ] **Step 10:** Implement `prices.remote.ts` and `usage-settings.remote.ts`: forms call `UsagePrices`/`UsageSettingsService`; failure → `invalidFromDomain`; success → `getUsagePrices().set(...)` / `getUsageSettings().set(...)`, and for price forms `await requested(getUsageCosts, COSTS_REFRESH_LIMIT).refreshAll()` and `requested(getWorkflowMetrics, METRICS_REFRESH_LIMIT).refreshAll()` with `COSTS_REFRESH_LIMIT = 16`, `METRICS_REFRESH_LIMIT = 4`. Rates arrive in USD per million and go to `setOverride({ modelId, rates })` unchanged.
- [ ] **Step 11:** Stub route `src/routes/usage/+page.svelte` rendering "Usage" through a minimal `useUsagePage` that imports the three remote files (Task 5 replaces both), so `tests/repo/remote-files.test.ts` stays green.
- [ ] **Step 11b:** Run `bun run check` → PASS.
- [ ] **Step 12:** Commit `feat(web): usage remote functions and services`.

---

## Task 5: Usage page UI — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/features/usage/domain/{format,chart-layout,page-state}.ts`, `apps/web/src/lib/features/usage/hooks/{use-usage-page,use-price-forms,use-retention-form,use-change-cost}.svelte.ts`, `apps/web/src/lib/features/usage/components/{UsageToolbar,StackedDailyChart,UsageTotals,BreakdownTable,WorkflowMetricsPanel,PriceSettings,RetentionSetting,CostAmount,ChangeCostCell,CostGroup}.svelte`, `apps/web/src/lib/features/usage/index.ts`, `apps/web/src/routes/usage/+page.svelte`
- Modify: `apps/web/src/routes/+page.svelte` (link "Usage"), `apps/web/src/lib/features/usage/domain.ts`
- Test: `tests/web/usage/{format,chart-layout,page-state}.test.ts`

**Interfaces:** Consumes Task 4 remotes and schemas. Produces `formatMetricCost(cost: CostSummary | "none"): { amount: string; unpriced?: string }` (`"none"` → `{ amount: "No data" }`), `formatCost(cost: CostSummary): { amount: string; unpriced?: string }` (`priced` 3e9 → `{ amount: "$3.00" }`; `partial` 2e9/1 → `{ amount: "$2.00", unpriced: "+ 1 unpriced" }`; `unpriced` 2 → `{ amount: "Unpriced", unpriced: "2 records" }`); `formatRate(rate?: number): string` (`0.7` → `"70%"`, undefined → `"No data"`); `layoutChart(rows: readonly UsageRow[], mode: "cost" | "tokens"): ChartLayout` with `ChartLayout = { bars: { day: string; total: number; label: string; segments: { key: string; value: number }[] }[]; max: number; total: number }`; `parsePageState`, `toSearch` (Contracts); `CostGroup`, `ChangeCostCell`.

- [ ] **Step 1:** Failing tests `format.test.ts` with the examples above, plus `$0.0083` for 8,300,000 nano-USD, `$0.00` for a priced zero and `formatMetricCost("none")` → "No data" ("No merged change").
- [ ] **Step 2:** Failing tests `chart-layout.test.ts`: cost mode, two days × two providers → each bar `total` = sum of `segments`, layout `total` = sum of bars = aggregate total nanoUsd ("Totals equal the sum of the chart", "Cost bar split by provider": label `"2026-12-01: $3.00"`); tokens mode segments `input`, `output`, `cacheRead`, `cacheWrite`; empty rows → no bars; an all-unpriced day → bar with total 0 and label `"<day>: Unpriced"`.
- [ ] **Step 3:** Failing tests `page-state.test.ts`: empty params → `{ view: "cost", window: "7d", by: "provider" }`; `by=day` → `provider`; `?view=breakdown&window=30d&by=model` round-trips; `project=not-an-id` → no `projectId` ("Malformed filter is ignored"); `change` without `project` is dropped; `toSearch` omits defaults.
- [ ] **Step 4:** Run `bun test tests/web/usage` → FAIL; implement the three modules; run → PASS.
- [ ] **Step 5:** Hooks: `useUsagePage(params: () => URLSearchParams): UsagePage` (state, `select(patch)` via `goto(resolve(...) + toSearch(...), { keepFocus: true, noScroll: true })`, query instances `costs`, `breakdown`, `metrics`, `scopes`; time zone from `Intl.DateTimeFormat().resolvedOptions().timeZone`); `usePriceForms(page: UsagePage)` passing the page's query instances to `.updates(...)`; `useRetentionForm()` (the hidden `expectedVersion` is bound to `getUsageSettings().current.version`, which the form `.set`s after success, so a second submit uses the new version); `useChangeCost(ref: () => ChangeCostRef)`. Interfaces exported per hook.
- [ ] **Step 6a:** `CostAmount`, `UsageToolbar` (view tabs `role="tablist"` "Cost", "Tokens", "Breakdown"; window buttons "24h", "7d", "30d", "90d" with `aria-pressed`; project select "All projects" + `owner/name`; change select "All changes" + names) and the estimate note "Costs are API-equivalent estimates, not a bill."
- [ ] **Step 6b:** `StackedDailyChart` (SVG, one `<g role="img" aria-label={bar.label}>` per bar, legend, empty state "No usage in this window") and `UsageTotals` (Cost: total + `CostAmount`; Tokens: "Uncached input", "Output", "Cache read", "Cache write", "Cache hit rate").
- [ ] **Step 6c:** `BreakdownTable` (dimension select over `BREAKDOWN_DIMENSIONS`, rows, "None", ids for project and change, total row) and `WorkflowMetricsPanel` (groups "Cost", "Units", "Reviews and decider", "Cache", "Tier mix", "Time"; "No data").
- [ ] **Step 6d:** `PriceSettings` (list; override form with "Model id" and `fields.rates.input/output/cacheRead/cacheWrite.as("number")` labelled "Input", "Output", "Cache read", "Cache write" (USD per million), "Set price"; alias form "From", "To", "Set alias"; "Remove" per row) and `RetentionSetting` ("Retention (days)", hidden `expectedVersion`, "Save", form-level issue text).
- [ ] **Step 6e:** `ChangeCostCell` and `CostGroup` (heading "Cost", "Total so far", "Per phase", "Per unit", "Cache hit rate"); export both from `index.ts`. Each `.svelte` and `.svelte.ts` passes `bunx @sveltejs/mcp svelte-autofixer <file> --async`.
- [ ] **Step 7:** Route `src/routes/usage/+page.svelte` composes toolbar, view, metrics, settings inside `<svelte:boundary>` (pending + failed); add `<a href={resolve("/usage")}>Usage</a>` to the home page.
- [ ] **Step 8:** Run `bun ~/.agents/skills/svelte-coding-standards/scripts/check-structure.ts apps/web`, `bun run check` → PASS.
- [ ] **Step 9:** Commit `feat(web): usage page with stacked chart, breakdown, metrics and settings`.

---

## Task 6: Dev fixture seeding, Cost group host and counter — implements 6

**Covers:** 6.1, 6.1b, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/usage-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/usage-seed-ports.ts` (binds `UsageSeedPorts` to the app scope), `apps/web/src/lib/features/dev-fixture/server/usage-cleanup.ts` (Kysely delete of `usage_records` by project ids), `apps/web/src/lib/features/dev-fixture/server/counting-reports.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `apps/web/src/lib/features/dev-fixture/server/{handles,fixture-source}.ts`, `apps/web/src/lib/features/dev-fixture/components/FixtureMain.svelte`, `apps/web/src/lib/features/dev-fixture/hooks/` (a `use-fixture-costs.svelte.ts` if `FixtureMain` needs body parsing), `apps/web/src/lib/server/composition/{compose,wire}.ts`, `apps/web/src/dev/{dev-extensions,adapters.server,adapters-none.server}.ts`, `tests/journeys/support/seed.ts`
- Test: `tests/web/dev-fixture/usage-seed.test.ts`, `tests/web/dev-fixture/counting-reports.test.ts`, `tests/web/dev-fixture/fixture-source.test.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:** Consumes `CostGroup`, `ChangeCostCell` (Task 5). Produces `seedUsageScenario(ports: UsageSeedPorts, opts?: { days?: 1 | 20 }): Promise<SeededUsage & { targets: ReadonlyMap<string, ChangeCostRef> }>`; `countingReports(inner: UsageReports): UsageReports & { calls(): number; reset(): void }`; fixture body `{ paragraphs: number; cost?: { projectId: string; changeId: string } }`; `FixtureSource.setCostTarget(id, target)`.

- [ ] **Step 0 (spike):** On the dev server, `seedProject` then `ChangesService.create({ projectId, base: "fixture-a", key: "fixture-a", context: { summary: "Fixture" } }, "application")` succeeds (the bundled pack is installed at start); if it fails with `pack-not-installed`, stop and report.
- [ ] **Step 1:** Failing test `usage-seed.test.ts` with `setupUsage` (usage, prices, settings, `emit`) and stub `addProject`/`createChange`/`clearUsage`: after seeding (scenario table in design D11), `costs` for the 7d window total is `partial` $10.00 + 1 unpriced and the 30d total $11.00 + 1 unpriced; provider rows `fixture-a`, `fixture-b`, `fixture-c` (`unpriced`), `fixture-d`; tier rows include a `null` key; workflow `costPerMergedChange` is `priced` $3.00; change C: `plan` $1.00, `build` $2.00, unit U1 $2.00, cache hit rate 0.7; change E has no records; `fixture-d/proxy` is aliased; retention is 92; `targets` maps `cost-c` → C, `cost-empty` → E and `rc-1..rc-20` to P1 changes only; seeding twice gives the same totals; `{ days: 20 }` gives 20 day rows of P1.
- [ ] **Step 2:** Failing test `counting-reports.test.ts`: two `costs` and one `workflow` call → `calls()` 3; `reset()` → 0.
- [ ] **Step 3:** Run → FAIL; implement `usage-seed.ts` (deterministic ids via `idOf`; `conflict` from `record` = done; `clearUsage` first; overrides, alias and retention 92 restored), `usage-cleanup.ts`, `usage-seed-ports.ts` and `counting-reports.ts`; run → PASS.
- [ ] **Step 4:** Add optional `decorateUsageReports` to `wireApp` adapters (wrap the `UsageReportsToken` singleton) and to `composeApp` `deps.ui`; `DevAdapters.adapters()` returns it from the fixture handles; `adapters-none.server.ts` omits it. Extend `wire.test.ts`: a decorator passed to `wireApp` wraps the resolved reports; without it the plain reports resolve.
- [ ] **Step 5:** Fixture commands: `seedUsage` (optional `{ days }` arg with a Valibot schema; stores the returned `targets` in the handles), `usageCalls` (returns, does not reset), `resetFixture` also clears seeded usage, restores fixture prices and retention 92, resets the counter and clears targets. `fixture-source.test.ts`: a target set for an id appears in the body; Work rows of `rc` carry targets.
- [ ] **Step 6:** `FixtureMain.svelte`: when the body has `cost`, render `<CostGroup {...cost} />`; render a "Costs" list with a `ChangeCostCell` per related Work row that has a target (targets come in the body as `workCosts: { id, projectId, changeId }[]`).
- [ ] **Step 7:** `tests/journeys/support/seed.ts`: `seedUsage(browser): Promise<SeededUsage>` via `callFixture` with no argument (parse JSON with Valibot).
- [ ] **Step 8:** Run `bun run check` → PASS; commit `feat(web): seed usage and host the Cost group on the dev fixture`.

---

## Task 7: Technical checks — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 6

**Files:**
- Create: `tests/e2e/support/request-count.ts`, `tests/e2e/usage-request-count.e2e.ts`, `tests/e2e/usage.e2e.ts`
- Modify: `tests/e2e/request-count.e2e.ts`, `tests/e2e/support/fixture.ts` (add `seedUsage`, `usageCalls` callers; `RemoteArg` gains `{ days: number }` and the costs argument shape), `tests/web/telemetry/remote-trace.test.ts`

**Interfaces:** Produces (deviation, internal: the setup page is passed explicitly because `serviceCalls` reads it) `measureRequests(browser: Browser, setup: Page, opts: { path: string; ready: (page: Page) => Promise<void>; serviceCalls: (setup: Page) => Promise<number> }): Promise<{ requests: number; serviceCalls: number }>` (quiet = 3 samples of 1 s without new `/_app/remote/` requests, 30 s timeout).

- [ ] **Step 1:** Move the counting loop from `request-count.e2e.ts` into `measureRequests`; the dialog test keeps passing (`bun run test:e2e tests/e2e/request-count.e2e.ts`).
- [ ] **Step 2:** "List cost does not grow with rows": seed usage, `setRelatedRows(rc, 1)` vs `20` (all targets in P1), open `/?d=fixture:rc`, ready = the Costs list shows `count` cells; expect equal `requests` and equal `usageCalls` deltas (1 `costs` call each), both > 0.
- [ ] **Step 3:** "One and twenty days of usage": `seedUsage({ days: 1 })` vs `({ days: 20 })` → open `/usage?window=30d`, ready = 1 or 20 chart bars visible; equal requests and service calls.
- [ ] **Step 4:** `usage.e2e.ts`: "Stale retention form" — context B opens `/usage`; context A opens `/usage`, sets retention 30 and saves; B sets 60 and saves → B shows "Settings changed since they were loaded. Reload and try again." and after reload shows 30; "Unknown time zone" — `callRemote` of `getUsageCosts` with `timeZone: "Mars/Base"` rejects with an error whose status is 400; "Malformed filter is ignored" — `/usage?project=not-an-id` shows "All projects" selected and the 7d total $10.00; "State survives a reload" — `/usage?view=breakdown&window=30d&by=model`, reload, same tab, window and dimension selected; "Every metric group is shown" — `/usage?window=24h&project=<P3>` shows the six group headings and only "No data" values.
- [ ] **Step 5:** "Usage calls are traced": extend `remote-trace.test.ts` with a `getUsageCosts` call on the binary and expect a span `remote:src/lib/features/usage/remote/usage.remote.ts/getUsageCosts`.
- [ ] **Step 6:** Run `bun run test:e2e` and `bun test tests/web/telemetry` → PASS; commit `test(web): usage request counts and technical checks`.

---

## Task 8: User journeys — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 3, Task 6

**Files:**
- Create: `tests/journeys/usage-page.journey.ts`, `tests/journeys/usage-filters.journey.ts`, `tests/journeys/usage-prices.journey.ts`, `tests/journeys/usage-retention.journey.ts`, `tests/journeys/usage-cost-group.journey.ts`, `.e2e/cache/*.json` (recorded)

**Interfaces:** Consumes `seedUsage`, `seedProject`, `resetFixture` (Task 6). Each file: `beforeEach` → `app.open("/")`, `resetFixture`, `seedUsage`; tests titled `<Requirement> / <Scenario>`; one `agent.act` per user action followed by a locator `expect`. Read skills `e2e-army-testing` and `e2e-army-browser` first.

- [ ] **Step 1:** Write the journeys of the matrix below with the seed values of design D11: 7d total "$10.00" and "+ 1 unpriced"; 30d total "$11.00"; P1 7d total "$9.00"; change C total "$3.00"; cost per merged change "$3.00"; `fixture-c/unpriced` row "Unpriced"; Cost group of `cost-c`: "$3.00", `plan` "$1.00", `build` "$2.00", U1 "$2.00", "70%"; `cost-empty`: "$0.00" and "No data". Volatile chart labels (dates) are never part of an `expect`.
- [ ] **Step 2:** `bun test tests/repo/journeys.test.ts` → PASS (titles exist in this change's delta specs).
- [ ] **Step 3:** Record: `bun run test:journeys` with `E2E_MODEL_*` exported in the shell; fix goals per the skill when a journey fails.
- [ ] **Step 4:** Replay: `bun run test:journeys:replay` → every journey replayed; review the new `.e2e/cache/` entries for secrets.
- [ ] **Step 5:** Commit journeys and cache together `test(journeys): usage page, filters, prices, retention and cost group`.

**Scenario ↔ journey matrix (user scenarios):**

| Scenario | Journey file |
|---|---|
| Usage page / Open the Usage page | `usage-page.journey.ts` |
| Usage page / Switch to the Tokens view | `usage-page.journey.ts` |
| Usage page / Choose a window | `usage-page.journey.ts` |
| Stacked daily chart / Totals equal the sum of the chart | `usage-page.journey.ts` |
| Unpriced usage is labelled / Unpriced model is labelled | `usage-page.journey.ts` |
| Breakdown view / Break down by model | `usage-page.journey.ts` |
| Breakdown view / Records without the attribute | `usage-page.journey.ts` |
| Workflow metrics / Metrics follow the window | `usage-page.journey.ts` |
| Usage filters / Filter by project | `usage-filters.journey.ts` |
| Usage filters / Filter by change | `usage-filters.journey.ts` |
| Usage filters / Clear the project filter | `usage-filters.journey.ts` |
| Price settings / Override prices an unpriced model | `usage-prices.journey.ts` |
| Price settings / Alias maps a model | `usage-prices.journey.ts` |
| Price settings / Remove an override | `usage-prices.journey.ts` |
| Price settings / Remove an alias | `usage-prices.journey.ts` |
| Price settings / Refused rate is shown on its field | `usage-prices.journey.ts` |
| Price settings / Self alias is refused | `usage-prices.journey.ts` |
| Retention setting / Change the retention | `usage-retention.journey.ts` |
| Retention setting / Retention out of range | `usage-retention.journey.ts` |
| Cost group / Cost group of a change | `usage-cost-group.journey.ts` |
| Cost group / Change without usage | `usage-cost-group.journey.ts` |

---

## Task 9: Design docs — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `docs/design/workbench/03-change-breakdown.json`, `scripts/design/briefs.ts`, generated `docs/design/workbench/03-change-breakdown.md` and `docs/design/workbench/04-change-briefs.md`

- [ ] **Step 1:** In `03-change-breakdown.json`, set the `ui-timelines` dependencies to `ui-shell-dialogs`, `change-lifecycle`, `session-pool`, `inputs-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys`, `shaping`, `units-and-evidence`, `ui-usage` (its wave becomes 10 by computation).
- [ ] **Step 2:** In `scripts/design/briefs.ts`, set `ui-usage` scope bullet 2 and `out` to the text of issue #59 (`gh issue view 59 -R ttdua/livespec --json body`) and `ui-timelines` scope bullet 3 to the text of issue #56.
- [ ] **Step 3:** Regenerate: `bun scripts/design/render.ts docs/design/workbench/03-change-breakdown.json > docs/design/workbench/03-change-breakdown.md`; build a state file `{ "issues": { "<change>": <number> } }` from `gh issue list -R ttdua/livespec --label livespec:change --state all --limit 300 --json number,title` (change id = title before `:`) into `/tmp`, then `bun scripts/design/update-bodies.ts . ttdua/livespec /tmp/livespec-state.json` (no `--apply`); check the diff touches only `ui-usage`, `ui-timelines` and wave lists.
- [ ] **Step 4:** Run `bunx tsc -p scripts/design`, `bun run format:check` and `bun test tests/repo` → PASS; commit `docs(design): split the Cost group between ui-usage and ui-timelines`.

---

## Task 10: Full gate — implements 10

**Covers:** 10.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6, Task 7, Task 8, Task 9

- [ ] **Step 1:** `bun run check` → every step passes.
- [ ] **Step 2:** `bun run test:e2e` → PASS (needs `CHROME_HEADLESS_SHELL_PATH`).
- [ ] **Step 3:** `bun run test:journeys:replay` → every journey replayed, none recorded.

---

## Scenario → test

**usage-metrics**
- Filters narrow the records / Days follow the time zone / Missing attribute keeps the record / Provider from the model id / Cache hit rate → existing `packages/usage/src/domain/aggregate.test.ts`
- Group by agent → `aggregate.test.ts` (Task 1)
- Days stacked by provider → `aggregate.test.ts` (Task 1)
- Rows equal the sum of their sub-rows → `aggregate-sum.test.ts` (Task 1)
- Costs report stacks by a second grouping → `packages/usage/src/server/usage-reports.test.ts` (Task 1)
- No stack without stackBy → `aggregate.test.ts` (Task 1)

**user-journeys**
- Journey names a living scenario → `tests/repo/journeys.test.ts` (existing + Task 3)
- Journey of an active change → `tests/repo/journeys.test.ts` (Task 3)
- Actions through the agent, results through expect → `tests/repo/journeys.test.ts` "journeys name living scenarios once, use no agent.assert, and seed only via fixtures" and "checker rejects agent.assert/waitFor/extract" (existing)
- Seed does not operate the UI → `tests/repo/journeys.test.ts` "checker rejects seed helpers calling other fixture functions" and "checker accepts a seed helper calling seedUsage"
- Usage is seeded through the fixture → `tests/repo/journeys.test.ts` (Task 3)

**ui-usage** (journeys in Task 8 per the matrix above; others:)
- Usage page state in the URL / State survives a reload → `tests/web/usage/page-state.test.ts` (Task 5) and `tests/e2e/usage.e2e.ts` reload check (Task 7)
- Cost bar split by provider → `tests/web/usage/chart-layout.test.ts` (Task 5)
- Partial total → `tests/web/usage/format.test.ts` (Task 5)
- Malformed filter is ignored → `page-state.test.ts` (Task 5), `usage.e2e.ts` (Task 7)
- Metrics follow the window → its journey (Task 8), plus `tests/web/dev-fixture/usage-seed.test.ts` (Task 6)
- No merged change → `tests/web/usage/format.test.ts` (`formatMetricCost("none")`) (Task 5)
- Every metric group is shown → `tests/e2e/usage.e2e.ts` (`/usage?window=24h&project=<P3>`) (Task 7)
- Tier mix against the project mode → `tests/web/usage/workflow.service.test.ts` (Task 4)
- Stale retention form → `tests/e2e/usage.e2e.ts` (Task 7)
- One service call per project, Change without usage → `tests/web/usage/change-costs.service.test.ts` (Task 4)
- List cost does not grow with rows → `tests/e2e/usage-request-count.e2e.ts` (Task 7)
- One and twenty days of usage → `tests/e2e/usage-request-count.e2e.ts` (Task 7)
- Issues keep their paths → `tests/web/remote/domain-error.test.ts` (Task 2)
- Unknown time zone → `tests/e2e/usage.e2e.ts` (Task 7)
- Usage calls are traced → `tests/web/telemetry/remote-trace.test.ts` (Task 7)
- Every user scenario in the matrix → its journey (Task 8)
