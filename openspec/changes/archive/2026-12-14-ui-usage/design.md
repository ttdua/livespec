## Context

- `@livespec/usage` already offers `UsageReports.costs` (one grouping), `UsageReports.workflow`, `UsagePrices` and `UsageSettingsService`, all bound in the composition root (`apps/web/src/lib/server/composition/wire.ts`, tokens `UsageReportsToken`, `UsagePricesToken`, `UsageSettingsToken`). Refusals carry `{ path, message }` issues (`usage-remote-ready`).
- The web app has the shell, the dialog stack and the dev fixture dialog (`features/dev-fixture`), but no `change` dialog kind (owned by `ui-timelines` #56) and no app-level page besides `/`.
- Remote-function rules (`30-platform.md` §1b) bind every read and write; the only request-count proof today is `tests/e2e/request-count.e2e.ts` for dialogs.
- Journeys are checked by `tests/repo/journeys-check.ts`, which today reads only `openspec/specs/ui-shell-dialogs/spec.md` and allows only `seedProject` / `resetFixture` in `tests/journeys/support/seed.ts`.

## Goals / Non-Goals

**Goals:**
- The Usage page, the batched per-change cost, the Cost group component and usage settings forms as specified in `specs/ui-usage`.
- `stackBy` (and the `agent` grouping) in cost aggregates, as specified in `specs/usage-metrics`.
- Reusable request-count helper and domain-error mapping for later `ui-*` changes.

**Non-Goals:**
- The `change` dialog kind and mounting the Cost group in it (`ui-timelines` #56).
- The Limits view (after v1), live refresh of the Usage page while new usage arrives, keyboard shortcuts of the page, coverage notes.
- Showing change or project names in Breakdown rows: keys are shown as stored ids, a row without the attribute reads "None".

## Decisions

**D1. `stackBy` in the domain aggregate, not in the web layer.** `aggregate(records, costOf, groupBy, timeZone, stackBy?)` fills each row's `stack` (sub-rows by the second grouping, same `UsageRow` shape without nested stacks) in the same single pass; cost sums stay integer nano-USD sums of record costs, so a row equals the sum of its sub-rows and the total equals the sum of the rows. Alternatives (per-provider queries; client-side stacking) break the fixed-request rule or move money arithmetic to the client. Non-breaking: without `stackBy`, rows have no `stack`.

**D2. `agent` grouping.** The design's Breakdown lists "agent", which `USAGE_GROUPINGS` lacks; it is added (key = `agentId`, null when absent) in the same modified requirement. Cost-if-wrong is one enum value.

**D3. One Cost/Tokens query per window.** The page calls `getUsageCosts({ window, projectId?, changeId?, timeZone, groupBy: "day", stackBy: "provider" })`; Cost stacks the sub-rows' cost, Tokens stacks the four token kinds of each day row, so both views share one query instance (deduped by argument). Breakdown calls the same query with `groupBy: <dimension>` and no `stackBy`. Workflow metrics: `getWorkflowMetrics({ window, projectId?, changeId? })`. The window is a name (`24h|7d|30d|90d`); the server turns it into `[now − window, now)` with the `Clock`, so arguments stay stable and dedupe works. The browser's IANA time zone is sent as `timeZone`; an invalid one is `error(400)` (`invalid-query`).

**D4. Page state in the URL.** `/usage?view=cost|tokens|breakdown&window=7d&by=model&project=<id>&change=<id>` drives the hook; defaults are `cost`, `7d`, `provider`. Filter options come from `getUsageScopes({ projectId? })`: projects from `ProjectService.list()` (id and `owner/name`) and, when a project is chosen, its changes from `ChangesService.listChanges` (id and name) — one call each.

**D5. Tier target.** When the project filter is set, `getWorkflowMetrics` passes the project mode's target from `MODE_TARGETS` (`@livespec/decider`, a workspace package; `frontierCap` → `frontier`) as `targetMix`; without a project filter no target is shown.

**D6. Batched per-change cost.** `getChangeCost = query.batch(changeCostRefSchema, refs => …)` with `{ projectId, changeId }`; the server groups refs by project, calls `UsageReports.costs({ from: new Date(0), to: now + 1 ms, projectId, groupBy: "change" })` once per project and returns a lookup by change id (absent → zero records, `priced` 0). Logic lives in `features/usage/server/change-costs.service.ts` (pure over a `Pick<UsageReports, "costs">`), so `bun test` counts service calls for 1 vs 20 ids.

**D7. Cost group.** `CostGroup.svelte` takes `{ projectId, changeId }`, reads its total and cache hit rate through `getChangeCost` and its per-phase and per-unit costs through `getChangeCostBreakdown({ projectId, changeId })` (one `UsageReports.workflow` over all retained records of the change). It is exported from `features/usage/index.ts` for `ui-timelines`. The fixture handles keep a map from fixture id to `{ projectId, changeId }` filled by `seedUsage`; the fixture source puts that target in the item body, and `FixtureMain` renders the Cost group when it is present. `FixtureMain` also renders a "Costs" list with one `ChangeCostCell` per related `Work` row (the row's change id is the row's fixture id mapped the same way), which is the 1-vs-20-rows list for the request-count proof.

**D8. Settings forms.** `features/usage/remote/prices.remote.ts`: `getUsagePrices` query, forms `setPriceOverride`, `removePriceOverride`, `setModelAlias`, `removeModelAlias`; `features/usage/remote/usage-settings.remote.ts`: `getUsageSettings` query and form `updateRetention` (hidden `expectedVersion`). Each successful price form sets `getUsagePrices` and calls `requested(getUsageCosts, LIMIT).refreshAll()` and `requested(getWorkflowMetrics, LIMIT).refreshAll()` (the page passes the instances through `.updates(...)`) and refreshes the changed instances in the same request; `updateRetention` sets `getUsageSettings`. Rates are entered in USD per million tokens; the Valibot schemas in `features/usage/schemas/` check types only (numbers, non-empty ids); range, finiteness and integer checks come from the usage module, so its issue paths and messages reach the fields.

**D9. Domain error mapping (shared).** `apps/web/src/lib/server/remote/domain-error.ts`: `invalidFromDomain(error)` throws `invalid(...)` with one `{ message, path }` issue per `details.issues` entry (path split on `.`), or a form-level message when there are none (`settings-conflict`: "Settings changed since they were loaded. Reload and try again."); `errorFromDomain(error, statusByCode)` throws `error(status, message)` (default 500). Later `ui-*` changes reuse both.

**D10. Request-count helper (shared).** `tests/e2e/support/request-count.ts`: `measureRequests(browser, setup, { path, ready, serviceCalls })` (the setup page reads the service-call counter) opens a fresh context, counts `/_app/remote/` requests until quiet (logic moved from `request-count.e2e.ts`, which then uses it) and returns `{ requests, serviceCalls }`. Service calls of usage come from a dev-only counting decorator around `UsageReports`: the dev composer passes `ui.decorateUsageReports` (new optional field of the compose/wire deps, absent in the binary), and the fixture command `usageCalls` reads the counter.

**D11. Seeding usage.** A dev fixture command `seedUsage` (in `fixture.remote.ts`) builds one fixed scenario. Model ids are fixture-only (`fixture-a/m1`, `fixture-b/m2`, `fixture-c/unpriced`, `fixture-d/proxy`) so pi's registry never prices them; `fixture-a/m1` and `fixture-b/m2` get overrides of 1 USD per million for all four rates, `fixture-d/proxy` is aliased to `fixture-a/m1`, `fixture-c/unpriced` has no price. Instants are relative to the `Clock` ("n days ago").

| Project | Change | Records (model, tokens, phase, unit, tier, when) | Cost |
|---|---|---|---|
| P1 `acme/demo` | A (merged 2 days ago) | a/m1, 4,000,000 output, `build`, tier `broad`, 1 day ago | $4.00 |
| P1 | B (merged 3 days ago) | b/m2, 2,000,000 output, `build`, tier `deep`, 2 days ago | $2.00 |
| P1 | C (open) | a/m1, 1,000,000 output, `plan`, `broad`, 3 days ago; a/m1, 600,000 input + 1,400,000 cache read, `build`, unit U1, `broad`, 1 day ago | $3.00 |
| P1 | E (open) | none | $0.00 |
| P2 `acme/other` | D (open) | c/unpriced, 500,000 input, no tier, 1 day ago; d/proxy, 1,000,000 output, `build`, `broad`, 1 day ago; b/m2, 1,000,000 output, `build`, `deep`, 10 days ago | $1.00 + 1 unpriced (7d) |
| P3 `acme/empty` | none | none | — |

So the 7d window totals $10.00 + 1 unpriced, the 30d window $11.00 + 1 unpriced, and the cost per merged change is $3.00. Ids are deterministic (`idOf` with fixed strings; `ChangesService.create` with `key: "fixture-<name>"` returns the existing change; a `conflict` from `UsagePort.record` counts as done); `change.merged` events are recorded in one `transact` unit of work so the usage facts projector writes the facts (it keeps one fact per event id). Before seeding, a dev-only server module deletes the usage records of the fixture projects with Kysely (`UsagePort` has no such delete), resets the retention to 92 days and restores the fixture overrides and alias; `resetFixture` does the same and clears the counter and the fixture → change targets. The fixture targets map `cost-c` → C, `cost-empty` → E and the related `Work` rows of `rc` to P1's changes A, B, C, E in turn (one project, so a 1-row and a 20-row list both make one `costs` call). An optional `{ days }` argument (1 or 20) replaces the scenario by P1 records of `fixture-a/m1` on that many distinct days, for the page request-count check. `seedUsage` returns JSON `{ projects: {id,name}[]; changes: {id,name,projectId}[] }`. `tests/journeys/support/seed.ts` exposes it and `journeys-check.ts` allows `seedUsage`.

Seeding depends on narrow ports (`addProject`, `createChange(projectId, key, base)`, `UsagePort`, `UsagePrices`, `UsageSettingsService`, `emit(events)` over `transact`, `clearUsage(projectIds)`, `clock`), so `bun test` drives it with stubs plus `setupUsage`; the dev command binds them to the real services.

**D12. Journey check reads every spec (modifies `user-journeys`).** `tests/repo/journeys.test.ts` builds the scenario set from every `openspec/specs/*/spec.md` plus the `ADDED`/`MODIFIED` scenarios of active changes under `openspec/changes/*/specs/` (not `archive`), so journeys of a change can be checked before its specs are synced; this restores the user-journeys rule "a spec under `openspec/specs/`" instead of one hard-coded spec.

**D13. Chart without a dependency.** `StackedDailyChart.svelte` draws SVG bars from a pure layout function (`domain/chart-layout.ts`: day columns, stacked segments, scale); each bar has an accessible label with its day and total, and the totals table next to it is rendered from the same rows. Unpriced and partial are shown with text ("Unpriced", "+ n unpriced"), never as 0; money is formatted from nano-USD in `domain/format.ts`.

**D14. Navigation.** The home page links to `/usage` ("Usage"); the page is app-level (no project layout).

## Risks / Trade-offs

- [Journey cache goes stale because day labels change with the date] → seeded instants are relative to now, acted-on controls (view tabs, window buttons, forms) carry no dates, and `expect`s check totals and labels, not dates; e2e Army's end-state check tolerates volatile values like dates as long as a stable change also happened (`e2e/docs/cache.mdx`, "How the end check verifies the screen").
- [`getChangeCostBreakdown` runs full workflow metrics for one change] → bounded by one change's records; only the Cost group calls it, once per dialog.
- [The stale-version path cannot be produced by one user] → "Stale retention form" is a technical scenario covered by Playwright with two browser contexts (B loads the page, A saves, B saves with its old version), not a journey.
- [`query.batch` merges only calls made in the same tick] → the cost cells of a list render in one pass; the request-count check would expose a split.
- [Dev-only `decorateUsageReports` seam in the composer] → optional field, absent in the built binary; covered by the existing "built binary shows no fixture" checks.
- [`from: new Date(0)` for "so far"] → equivalent to all retained records, since the sweep deletes older ones.
