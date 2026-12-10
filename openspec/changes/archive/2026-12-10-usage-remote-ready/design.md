## Context

`UsageQuery` (`packages/contracts/src/ports/usage/port.ts`) has `changeId`. `UsageReports.workflow` (`packages/usage/src/server/usage-reports.ts`) lists each merged change separately. `validateOverride`, `validateAlias` and `validateUsageSettings` return `domainError(code, message)` only. `projects` already has `SettingsIssue`, `invalidSettings` and `IssueCollector`, and publishes events through `publishAfterCommit`. `app-events` (#105) provides the app event bus path; `forge` shows the publishing pattern for an app event. `UsageDeps` has no bus or id generator.

## Goals / Non-Goals

**Goals:**
- Many-change filter in the port, fake, contract suite and SQLite adapter; one read in `workflow`.
- Field issues on `invalid-price` and `invalid-settings`.
- `usage.settings-changed` after a stored price, alias or retention change.

**Non-Goals:**
- Usage screens, other `UsageQuery` filters, schema or migration changes.

## Decisions

- **`changeIds` beside `changeId`.** Both optional, AND-combined; if both are given a record must match `changeId` and be in `changeIds`. An empty list matches nothing (SQLite short-circuits to `[]` without a query). `changeId` stays to avoid churn across callers.
- **Own issue helper in `usage`.** `UsageIssue = { path, message }` and `invalidPrice(issues)` / `invalidUsageSettings(issues)` live in `packages/usage/src/domain/issues.ts`, same shape as `projects` (`details.issues`, message `invalid <thing>: path: message; ...`). Importing from `projects` would couple two modules for 15 lines; the shape is the contract. Validators collect every wrong field, not only the first.
- **Paths.** Override: `modelId`, `rates` (not an object), `rates.input|output|cacheRead|cacheWrite`. Alias: `from`, `to` (non-empty), `to` for a self alias. Settings: `retentionDays`.
- **Event payload.** `usage.settings-changed: { changed: readonly string[] }` with names `priceOverride`, `modelAlias`, `retentionDays`. Added to the closed app catalog (disjoint from the domain event types). A set publishes only when the stored override or alias differs from the one read just before (compare with `PriceRepository.book()`); a removal publishes only if a row was removed; setting retention publishes only when the stored value changed; a no-op publishes nothing.
- **Publishing.** The services call `publishAfterCommit(deps.bus, [event], deps.logger)` after the repository write, as `forge` does; `UsageDeps` gains `bus: EventBus` and `ids: IdGenerator`; `wire.ts` and `setupUsage` supply them (`InMemoryEventBus`, `SequentialIdGenerator` fake from `@livespec/contracts/fakes`).
- **Workflow read.** `usage.list({ changeIds: [...mergedIds] })` replaces `Promise.all` of lists; result order is time-then-id, and the metrics sum records so the result is unchanged (checked by a 20-change equality test against the per-change reads).

## Risks / Trade-offs

- [Large `in (...)` list] → SQLite parameter limit is 32766; merged changes inside the retention window stay far below it. No chunking now.
- [Event published but subscriber fails] → `publishAfterCommit` never throws and logs the failure.
- [Two ways to filter by change] → documented in the port; `changeId` is the single-change shorthand.
