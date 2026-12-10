## 1. Many-change usage filter

Blocked by: none

- [ ] 1.1 Add `changeIds` to `UsageQuery`, `InMemoryUsage` and `describeUsageContract` (alone, with other filters, empty list) in `packages/contracts`
- [ ] 1.2 `SqliteUsage.list` filters with one `change_id in (...)` query; empty list returns `[]`; run the contract suite against it
- [ ] 1.3 `UsageReports.workflow` reads the merged changes' records in one `list` call; add the 20-change equality and one-call test

## 2. Field issues

Blocked by: none

- [ ] 2.1 Add `UsageIssue` and the `invalidPrice` / `invalidUsageSettings` builders in `packages/usage/src/domain/issues.ts`
- [ ] 2.2 `validateOverride` and `validateAlias` collect every refused field with its path
- [ ] 2.3 `validateUsageSettings` reports an issue at `retentionDays`; export the issue types from `index.ts`

## 3. Settings-changed event

Blocked by: 2

- [ ] 3.1 Add `usage.settings-changed` to the app event catalog, its tests and the `domain-contracts` samples
- [ ] 3.2 Add `bus` and `ids` to `UsageDeps`; supply them in `setupUsage` and `apps/web/.../wire.ts`
- [ ] 3.3 Publish the event from the price and settings services after commit, only when something changed
