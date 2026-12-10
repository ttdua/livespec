# usage-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Read usage of many changes in one call, give usage refusals field issues and announce usage settings changes.

**Architecture:** `UsageQuery.changeIds` is added to the port, fake, contract suite and SQLite adapter, and `workflow` uses it. A small issue helper in `packages/usage` gives `invalid-price` and `invalid-settings` `details.issues`. The price and settings services publish the new app event `usage.settings-changed` through `publishAfterCommit`.

**Tech Stack:** TypeScript, Bun test, Kysely over SQLite, `@livespec/contracts` fakes (`InMemoryUsage`, `InMemoryEventBus`, `SequentialIdGenerator`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `UsageQuery` | modified | adds `readonly changeIds?: readonly ChangeId[]`; AND with other filters; `[]` matches nothing | yes |
| `UsagePort.list` | modified | same signature; honours `changeIds` | yes |
| `UsageIssue` | new | `Readonly<{ path: string; message: string }>` (`packages/usage/src/domain/issues.ts`, exported from `index.ts`) | yes |
| `InvalidPrice` | new | `DomainError<"invalid-price"> & { details: { issues: readonly UsageIssue[] } }`; message `invalid price: <path>: <message>; ...` | yes |
| `InvalidUsageSettings` | new | `DomainError<"invalid-settings"> & { details: { issues: readonly UsageIssue[] } }`; message `invalid settings: <path>: <message>; ...` | yes |
| `validateOverride` / `validateAlias` / `validateUsageSettings` | modified | error type becomes `InvalidPrice` / `InvalidUsageSettings`; all wrong fields reported | yes |
| `AppEventPayloads["usage.settings-changed"]` | new | `{ readonly changed: readonly ("priceOverride" \| "modelAlias" \| "retentionDays")[] }` | yes |
| `APP_EVENT_TYPES` | modified | gains `"usage.settings-changed"` (last) | yes |
| `UsageDeps` | modified | adds `readonly bus: EventBus; readonly ids: IdGenerator` | yes |
| `setupUsage` result | modified | adds `bus: InMemoryEventBus` and `ids` | no |

---

## Task 1: Many-change usage filter — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

Files: `packages/contracts/src/ports/usage/port.ts`, `packages/contracts/src/ports/usage/fake.ts`, `packages/contracts/src/testing/usage.ts`, `packages/usage/src/store/sqlite-usage.ts`, `packages/usage/src/store/sqlite-usage.test.ts`, `packages/usage/src/server/usage-reports.ts`, `packages/usage/src/server/usage-reports.test.ts`

- [ ] **Step 1:** In `describeUsageContract` add tests: changeIds alone (two of three changes), with a project filter, and empty list; run `bun test packages/contracts packages/usage` and see them fail.
- [ ] **Step 2:** Add `changeIds` to `UsageQuery` and to `matches` in `InMemoryUsage` (`!includes` → false); fake passes.
- [ ] **Step 3:** In `SqliteUsage.list` return `[]` for an empty list, otherwise `.where("change_id", "in", q.changeIds)`; contract suite passes on SQLite.
- [ ] **Step 4:** In `usage-reports.test.ts` add: 20 merged changes with records, `workflow` result equals the one computed from per-change reads, and a spy on `SqliteUsage.list`/a wrapper counts one call for the merged records.
- [ ] **Step 5:** In `workflow`, replace the `Promise.all` with `usage.list({ changeIds: [...mergedIds] })` (skip the call when none merged); tests pass.
- [ ] **Step 6:** `bun run typecheck && bun run lint`; commit `feat(usage): list usage records of many changes`.

---

## Task 2: Field issues — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

Files: `packages/usage/src/domain/issues.ts` (new), `packages/usage/src/domain/issues.test.ts` (new), `packages/usage/src/domain/price-validation.ts`, `packages/usage/src/domain/price-validation.test.ts`, `packages/usage/src/domain/settings.ts`, `packages/usage/src/domain/settings.test.ts`, `packages/usage/src/server/usage-prices.ts`, `packages/usage/src/server/usage-settings.ts`, `packages/usage/src/index.ts`

- [ ] **Step 1:** Write tests: override with `rates.input = -1` and `rates.output = NaN` gives issues at both paths; missing `modelId` gives `modelId`; non-object rates gives `rates`; self alias gives `to`; empty `from` gives `from`; retention 0 gives `retentionDays`; the message lists `path: message` pairs and codes stay `invalid-price` / `invalid-settings`. Existing tests on codes keep passing.
- [ ] **Step 2:** Create `issues.ts` with `UsageIssue`, `invalidPrice(issues)`, `invalidUsageSettings(issues)` using `domainError(code, message, { issues })`.
- [ ] **Step 3:** Rewrite `validateOverride`, `validateAlias` and `validateUsageSettings` to collect all issues, then return the error or the value.
- [ ] **Step 4:** Export `UsageIssue`, `InvalidPrice`, `InvalidUsageSettings` from `index.ts`; update the service return types if needed.
- [ ] **Step 5:** `bun test packages/usage && bun run typecheck`; commit `feat(usage): name the refused field in price and settings errors`.

---

## Task 3: Settings-changed event — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 2

Files: `packages/contracts/src/events/app-catalog.ts`, `packages/contracts/src/events/app-catalog.test.ts`, `packages/contracts/src/events/fake.test.ts` (if it lists app types), `packages/usage/src/server/deps.ts`, `packages/usage/src/server/usage-settings.ts`, `packages/usage/src/server/usage-prices.ts`, `packages/usage/src/server/usage-settings.test.ts`, `packages/usage/src/server/usage-prices.test.ts`, `packages/usage/src/server/changed-event.ts` (new), `packages/usage/src/testing.ts`, `packages/usage/src/server/retention-sweep.ts` and `retention-sweep.test.ts` (only if they build `UsageDeps` by hand and need `bus`/`ids`), `apps/web/src/lib/server/composition/wire.ts`

- [ ] **Step 1:** Update `app-catalog.test.ts` samples and the closed-catalog expectation to include `usage.settings-changed`; run and see it fail; add the type, payload and key to `app-catalog.ts`.
- [ ] **Step 2:** Add `bus` and `ids` to `UsageDeps`; `setupUsage` creates `InMemoryEventBus` and `SequentialIdGenerator` and returns `bus`; `wire.ts` `usageDeps` passes `r.resolve(EventBusToken)` and `r.resolve(IdGeneratorToken)`.
- [ ] **Step 3:** Write failing service tests: override set, alias set, unchanged set, removal of a missing override, retention change, unchanged retention, refused calls; assert `bus.published` types and `changed` values, and that nothing is published on refusal.
- [ ] **Step 4:** Add `publishSettingsChanged(deps, changed)` in `changed-event.ts` (builds the app event with `ids.next("event")` and `clock.now()`, calls `publishAfterCommit`, like `forge/src/services/connection-event.ts`).
- [ ] **Step 5:** In `usage-prices.ts` compare with `repo.book()` before a set, publish `priceOverride` / `modelAlias` only if different; publish after a removal that returned `true`. In `usage-settings.ts` publish `retentionDays` only if the stored value changed.
- [ ] **Step 6:** `bun run check`; commit `feat(usage): publish usage.settings-changed`.

---

## Scenario → test

- Records filter by many changes → `describeUsageContract` "filters by many changes" (fake and SQLite)
- Many changes combine with other filters → `describeUsageContract` "changeIds with project filter"
- Empty change list matches nothing → `describeUsageContract` "empty changeIds"
- Records list in time order / by project / by session and time range → existing `describeUsageContract` tests
- App payloads → `app-catalog.test.ts` payload samples
- App catalog is closed and complete → `app-catalog.test.ts` type list
- App events carry no project / Project and app events are not interchangeable / App handlers switch exhaustively → existing `app-catalog.test.ts` typecheck cases
- Override wins over the registry, Alias maps onto a priced model, Aliases are followed once, Free model by override, Removing an override restores the registry price → existing `prices.test.ts` and `usage-prices.test.ts`
- Invalid price is refused → `usage-prices.test.ts` "invalid-price stores nothing"
- Refused price names its fields → `price-validation.test.ts` and `usage-prices.test.ts` issue paths
- Price change is announced → `usage-prices.test.ts` "publishes usage.settings-changed"
- Refused price publishes nothing → `usage-prices.test.ts` "refusal publishes nothing"
- Cost per merged change, No merged change → existing `usage-reports.test.ts`
- Merged changes are read in one call → `usage-reports.test.ts` 20-change test
- Default retention, Stale update is refused, Retention out of range → existing `usage-settings.test.ts`
- Refused retention names its field → `settings.test.ts` and `usage-settings.test.ts`
- Retention change is announced → `usage-settings.test.ts` "publishes retentionDays"
- Refused or unchanged update publishes nothing → `usage-settings.test.ts` "no event on refusal or no-op"
