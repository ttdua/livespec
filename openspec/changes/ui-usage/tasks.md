## 1. Stacked cost aggregates in `@livespec/usage`

Blocked by: none

- [x] 1.1 Add the `agent` grouping to `USAGE_GROUPINGS` and `groupKey` (`packages/usage/src/domain/group-key.ts`) with a test for "Group by agent"
- [x] 1.2 Add optional `stackBy` to `aggregate` (`packages/usage/src/domain/aggregate.ts`): sub-rows in `stack`, built in the same pass; tests for "Days stacked by provider", "No stack without stackBy" and a property test "Rows equal the sum of their sub-rows" next to `aggregate-sum.test.ts`
- [x] 1.3 Accept `stackBy` in `CostsQuery` and `UsageReports.costs` (`packages/usage/src/server/usage-reports.ts`) with a test "Costs report stacks by a second grouping"; export the new types from `packages/usage/src/index.ts`

## 2. Shared remote error mapping

Blocked by: none

- [x] 2.1 Add `apps/web/src/lib/server/remote/domain-error.ts` with `invalidFromDomain` and `errorFromDomain` and `bun test` cases for "Issues keep their paths", an error without issues (form-level message) and the status table with the 500 default

## 3. Journey check reads every spec and allows `seedUsage`

Blocked by: none

- [x] 3.1 Build the scenario set in `tests/repo/journeys.test.ts` from every `openspec/specs/*/spec.md` and the `ADDED`/`MODIFIED` scenarios of active changes under `openspec/changes/*/specs/` (not `archive`); test "Journey of an active change" with fixtures under `tests/repo/fixtures/spec-sources/`
- [x] 3.2 Allow `seedUsage` in `tests/repo/journeys-check.ts` and keep refusing other fixture functions ("Usage is seeded through the fixture")

## 4. Usage server services and remote functions

Blocked by: 1, 2

- [x] 4.1 `apps/web/src/lib/features/usage/schemas/`: Valibot schemas for the window name, the costs and workflow query arguments (time zone, optional project and change ids, `groupBy`, `stackBy`), the change cost ref, the price override and alias forms and the retention form
- [x] 4.2 `features/usage/domain/window.ts` (window name → `[now − length, now)`), `server/change-costs.service.ts` (group refs by project, one `costs` call per project, lookup with zero default) and `scopes.service.ts` (projects and a project's changes); `bun test` for "One service call per project" and "Change without usage"
- [x] 4.3 `features/usage/remote/usage.remote.ts`: `getUsageCosts`, `getWorkflowMetrics` (mode target from `MODE_TARGETS` when a project is set), `getUsageScopes`, `getChangeCost` (`query.batch`), `getChangeCostBreakdown`; unknown time zone → 400 via `errorFromDomain`
- [x] 4.4 `features/usage/remote/prices.remote.ts` (`getUsagePrices`, forms `setPriceOverride`, `removePriceOverride`, `setModelAlias`, `removeModelAlias`) and `features/usage/remote/usage-settings.remote.ts` (`getUsageSettings`, form `updateRetention`), refusals via `invalidFromDomain`, refreshes via `set` and `requested(..., LIMIT).refreshAll()`
- [x] 4.5 Add `@livespec/decider` to `apps/web/package.json` (workspace dependency, for `MODE_TARGETS`; approved with this plan) and run `bun install`; do this first in the group
- [x] 4.6 Add a stub `apps/web/src/routes/usage/+page.svelte` importing the usage remotes through a hook so the remote-files repository test stays green until group 5

## 5. Usage page UI

Blocked by: 4

- [x] 5.1 Pure domain modules in `features/usage/domain/`: `format.ts` (nano-USD and cost status → text, token counts, percentages, "No data"), `chart-layout.ts` (bars and segments from stacked rows), `page-state.ts` (URL params ↔ state with defaults and malformed ids ignored); `bun test` for each, including "Totals equal the sum of the chart" on the layout
- [x] 5.2 Hooks: `use-usage-page.svelte.ts` (URL state, query instances), `use-price-forms.svelte.ts`, `use-retention-form.svelte.ts`, `use-change-cost.svelte.ts`
- [x] 5.3 Components: `UsageToolbar`, `StackedDailyChart`, `UsageTotals`, `BreakdownTable`, `WorkflowMetricsPanel`, `PriceSettings`, `RetentionSetting`, `CostAmount` (status-aware), `ChangeCostCell`, `CostGroup`; export `CostGroup` and `ChangeCostCell` from `features/usage/index.ts`
- [x] 5.4 Route `apps/web/src/routes/usage/+page.svelte` composing the feature, and a "Usage" link on `apps/web/src/routes/+page.svelte`

## 6. Dev fixture: usage seeding, Cost group and service-call counter

Blocked by: 4, 5

- [x] 6.1 Seeding logic in `features/dev-fixture/server/usage-seed.ts` over narrow ports (scenario table in design D11, deterministic ids, `key` on change creation, Kysely cleanup in `usage-cleanup.ts`), with `bun test` on stubs plus `setupUsage`; spike first that `ChangesService.create` succeeds on a project made by `seedProject`
- [x] 6.1b `seedUsage` (optional `{ days }`) and the extended `resetFixture` in `features/dev-fixture/remote/fixture.remote.ts`
- [x] 6.2 Fixture body carries the mapped change; `FixtureMain.svelte` renders `CostGroup` and a "Costs" list with one `ChangeCostCell` per related `Work` row
- [x] 6.3 Dev-only `decorateUsageReports` seam in the compose/wire deps (`apps/web/src/lib/server/composition/compose.ts`, `wire.ts`, `apps/web/src/dev/*`) and fixture command `usageCalls`
- [x] 6.4 Expose `seedUsage` in `tests/journeys/support/seed.ts`

## 7. Technical checks (Playwright)

Blocked by: 6

- [x] 7.1 Extract `tests/e2e/support/request-count.ts` (`measureRequests`) from `tests/e2e/request-count.e2e.ts` and use it there
- [x] 7.2 `tests/e2e/usage-request-count.e2e.ts`: "List cost does not grow with rows" (fixture dialog with 1 and 20 Work rows) and "One and twenty days of usage"
- [x] 7.3 `tests/e2e/usage.e2e.ts`: "Stale retention form" (two browser contexts), "Unknown time zone", "Malformed filter is ignored", "State survives a reload", "Every metric group is shown"; `tests/web/telemetry/remote-trace.test.ts`: "Usage calls are traced"

## 8. User journeys

Blocked by: 3, 6

- [x] 8.1 `tests/journeys/usage-page.journey.ts`, `usage-filters.journey.ts`, `usage-prices.journey.ts`, `usage-retention.journey.ts`, `usage-cost-group.journey.ts`: one journey per user scenario in the scenario ↔ journey matrix of `plan.md`
- [x] 8.2 Record with `bun run test:journeys` (model from the shell), replay with `bun run test:journeys:replay`, review and commit the new `.e2e/cache/` entries

## 9. Design docs

Blocked by: none

- [x] 9.1 Edit the sources: `docs/design/workbench/03-change-breakdown.json` (`ui-timelines` deps add `shaping`, `units-and-evidence`, `ui-usage`) and `scripts/design/briefs.ts` (`ui-usage` scope and `out`, `ui-timelines` scope), matching issues #59 and #56
- [x] 9.2 Regenerate `03-change-breakdown.md` with `scripts/design/render.ts` and `04-change-briefs.md` with `scripts/design/update-bodies.ts` (without `--apply`); type-check `scripts/design`

## 10. Full gate

Blocked by: 1, 2, 3, 4, 5, 6, 7, 8, 9

- [ ] 10.1 `bun run check`, `bun run test:e2e`, `bun run test:journeys:replay` all pass
