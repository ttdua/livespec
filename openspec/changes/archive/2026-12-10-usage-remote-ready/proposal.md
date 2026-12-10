## Why

`usage-metrics` reads the records of each merged change with its own query because `UsageQuery` filters by one change, and its refusals `invalid-price` and `invalid-settings` carry only a message, so a form cannot mark the field. Price, alias and retention changes also publish nothing. `ui-usage` would need one read per merged change and could neither mark refused fields nor follow settings changes.

## What Changes

**Usage query**
- From: `UsageQuery` filters by one `changeId`; `workflow` issues one list per merged change.
- To: `UsageQuery.changeIds` matches records of any given change (AND with the other filters, empty list matches nothing); `workflow` reads all merged changes' records in one call.
- Reason: verify suggestion S1 of `usage-metrics`; one `change_id in (...)` query.
- Impact: non-breaking; `changeId` stays.

**Refusals**
- From: `invalid-price` and `invalid-settings` carry a message.
- To: both also carry `details.issues` of `{ path, message }`, one per wrong field (`modelId`, `rates.input`, `from`, `to`, `retentionDays`, ...), as `projects` does.
- Impact: non-breaking; code and message summary stay.

**Live signal**
- From: price override, alias and retention changes publish nothing.
- To: they publish the app event `usage.settings-changed` after the change is stored.
- Impact: new entry in the closed app event catalog; `UsageDeps` gains the `bus` and `ids` ports.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `usage-metrics`: *Price overrides and aliases* and *Usage settings* name the refused field and publish `usage.settings-changed`; *Cost per change, phase and merged change* reads merged changes in one call.
- `domain-contracts`: *Usage records* lists by many changes; *App event catalog* gains `usage.settings-changed`.

## Impact

- `packages/contracts`: `UsageQuery`, `InMemoryUsage`, `describeUsageContract`, app event catalog and its tests.
- `packages/usage`: `SqliteUsage.list`, `usage-reports.ts`, price and settings validation and services, `UsageDeps`, `testing.ts`, `index.ts`.
- `apps/web/src/lib/server/composition/wire.ts`: `usageDeps` supplies the bus and ids.
- No new dependency, no schema or migration change. Out of scope: usage screens (`ui-usage`), other `UsageQuery` filters.
