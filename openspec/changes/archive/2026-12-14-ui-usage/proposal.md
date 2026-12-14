## Why

The workbench records every session step's tokens and prices them (`usage-metrics`), but nothing shows it: the user cannot see what agents cost, where rework spends money or whether the cache works. Lists and the change dialog also need a per-change cost that does not cost one request per row. The Usage page, the batched per-change cost and the Cost group close this gap, and give later `ui-*` changes a request-count test helper and a mapping from domain errors to form issues.

## What Changes

- New app-level Usage page at `/usage`: Cost, Tokens and Breakdown views; windows 24h / 7d / 30d / 90d; filters by project and change; a stacked daily chart whose totals equal its sum; unpriced models labelled, never shown as zero; workflow metrics.
- Usage settings on the page: price overrides, model aliases and retention, as forms with field issues that refresh the page queries in the same request.
- A batched per-change cost read (`query.batch`): one `UsageReports.costs` call per project in the batch, no per-change server call.
- A Cost group component for one change (total so far, per phase, per unit, cache hit rate), proven on the dev fixture dialog; `ui-timelines` #56 mounts it in the change dialog.
- Shared test and remote helpers: a request-count helper (1 vs 20 rows) and the domain error → `error()` / `invalid(issue…)` mapping.
- User journeys for every new user scenario, with the recorded cache.
- Design docs aligned with the split: `ui-timelines` in wave 10 depending on `ui-usage`.

**Cost aggregates stacked by a second attribute**
- From: `UsageReports.costs` groups records by one attribute; a row has no sub-rows.
- To: an optional `stackBy` grouping adds per-row sub-rows; each row equals the sum of its sub-rows.
- Reason: a daily chart stacked by provider needs day × provider in one query.
- Impact: non-breaking; callers without `stackBy` get the same result as before.

## Capabilities

### New Capabilities
- `ui-usage`: the Usage page (views, windows, filters, stacked chart, unpriced labels, workflow metrics), usage settings forms, the batched per-change cost and the Cost group component.

### Modified Capabilities
- `usage-metrics`: "Usage aggregates" gains the optional `stackBy` second grouping with sub-rows that add up to their row, and the `agent` grouping the Breakdown needs.
- `user-journeys`: journey titles may name scenarios of an active change's delta specs (so a change can ship its journeys before archive), and the seed helper may call `seedUsage`.

## Impact

- `packages/usage`: `aggregate` and `UsageReports.costs` (`stackBy`, sub-rows).
- `apps/web`: new feature `src/lib/features/usage/` (remote, schemas, server, hooks, components), route `src/routes/usage/`, a remote error-mapping helper under `src/lib/server/`, Cost group on the dev fixture dialog, a seeding command for usage records in the dev fixture.
- Tests: `tests/repo/journeys.test.ts` and `journeys-check.ts` (scenario sources, `seedUsage`), `tests/e2e` request-count helper and usage checks, `tests/journeys/usage*.journey.ts` with `.e2e/cache/` entries, `tests/journeys/support/seed.ts`.
- Docs: `docs/design/workbench/03-change-breakdown.md`/`.json`, `04-change-briefs.md`.
- No new dependency, no DB schema change.
