## 1. Catalog events

Blocked by: none

- [x] 1.1 Add `review.finished`, `unit.attempt-finished` and `decider.decided` with their payloads to `packages/contracts/src/events/catalog.ts` (`EventPayloads`, `EVENT_TYPE_KEYS` in that order); extend `catalog.test.ts` (23 types, samples, the *Workflow outcome events* scenario)

## 2. Package scaffold and pricing domain

Blocked by: none

- [x] 2.1 Create `packages/usage` (`@livespec/usage`) from `packages/sample` with exact dependencies `@livespec/contracts`, `@livespec/store`, `kysely` 0.29.9, `@earendil-works/pi-ai` 1.8.0, entries `.` and `./testing`, listed in the root `devDependencies`; entries test `tests/repo/usage-entries.test.ts`
- [x] 2.2 Repository guard `tests/repo/usage-guard.test.ts` (pattern of `projects-guard.test.ts`, plus `node:` imports) keeping `src/domain/` pure
- [x] 2.3 Domain prices: `ModelRates` with tiers, `PriceCatalog` port, model id parsing (provider prefix), price resolution (alias once → override → catalog → unpriced, all-zero registry rates unpriced, bare-id ambiguity), `validateOverride`/`validateAlias` (`invalid-price`); `StaticPriceCatalog` fake in `src/testing.ts`
- [x] 2.4 Domain cost: per-record nano-USD cost with tier choice and half-up rounding; `CostSummary` (`priced`/`partial`/`unpriced`) and `sumCosts`

## 3. Aggregates domain

Blocked by: 2

- [x] 3.1 `aggregate(records, priceOf, groupBy, timeZone)` for the eight groupings with the no-key row, token totals and cache hit rate; day keys through `Intl.DateTimeFormat`
- [x] 3.2 Property-style test: 1,000 generated records, totals equal the sum of rows for every grouping and status

## 4. Workflow metrics domain

Blocked by: 2

- [x] 4.1 Fact value types (change events, requests, reviews, unit attempts, decisions)
- [x] 4.2 Cost per change, per phase, per merged change (retained records, half-up mean, `none`)
- [x] 4.3 Unit rounds: round attribution (strictly before), cost per unit and round with after-last-attempt, first-attempt green rate and rounds per unit, per builder model and tier
- [x] 4.4 Stuck count, findings per review (overall and per persona), decider answers, fallbacks and failures
- [x] 4.5 Cache hit rate per role and model; cache loss after an effort change
- [x] 4.6 Tier mix with optional target; time per phase (to next entry, merge, abandon or now); waiting for the user and open request ages

## 5. Store: schema, records adapter, settings, prices

Blocked by: 2

- [x] 5.1 Schema types `UsageTables` and migration module `usage` (records, five fact tables, prices, aliases, settings); migration test on `createTestStore`
- [x] 5.2 `SqliteUsage` implementing `UsagePort` (insert-or-compare, throw on bad counts, indexed list, `deleteBefore`); run `describeUsageContract`; restart test on a file store
- [x] 5.3 Price repository (overrides, aliases) and settings repository (default row, versioned update)

## 6. Store: facts projector and retention queries

Blocked by: 1, 4, 5

- [x] 6.1 `createUsageFactsProjector` writing fact rows idempotently by event id inside the unit's transaction; answered requests; rollback test
- [x] 6.2 Fact queries by window and project or change; fact deletion before a cutoff

## 7. Services

Blocked by: 3, 4, 6

- [x] 7.1 `UsageDeps` and `traced` helper; `createUsagePrices` (set, remove, list overrides and aliases) and `createUsageSettings` (`get`, `update` with `settings-conflict`/`invalid-settings`)
- [x] 7.2 `createUsageReports` with `costs(query)` and `workflow(query)` over records, facts, prices and the catalog
- [x] 7.3 `createRetentionSweep` (`run`, `start`, `stop`) over `Scheduler` and `Clock`; daily repeat, failed run logged, shorter retention applied
- [x] 7.4 `piPriceCatalog()` adapter over `builtinModels()` with a test against known registry rates

## 8. Composition root wiring

Blocked by: 7

- [x] 8.1 Add `UsageTables` to `AppDatabase` and usage tokens in `tokens.ts`; bind the usage services and the sweep (disposed with `stop`) in `wire.ts`; attach the facts projector; run `usageMigrations` and start the sweep in `compose.ts`; add `@livespec/usage` to `apps/web/package.json`
- [x] 8.2 Extend `tests/web/composition/wire.test.ts` and `compose.test.ts` for the modified *Composition root* scenarios; run `bun run check`
