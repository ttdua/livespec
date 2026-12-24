## 1. Pure settings logic

Blocked by: none

- [x] 1.1 Move `isStale` from `features/board/domain/stale.ts` to `shared/domain/stamp.ts`, with its test
- [x] 1.2 Turn digit segments of an issue path into numbers in `remote/invalid-issues.ts`
- [x] 1.3 Add `domain/worker-pool.ts` (`notUsedReason`, `modelPatchOf`), `domain/provider-origin.ts` (`originChanged`) and the pool, model and decider issue mappings in `domain/messages.ts`
- [x] 1.4 Add the schemas `worker-pool.schema.ts`, `decider.schema.ts`, `project-models.schema.ts` and `reviewer-independence.schema.ts`
- [x] 1.5 In `model-pools`, clear the stored check when an edit changes the command or the arguments, and drop the result of a check whose command was replaced meanwhile

## 2. Services and pool stamps

Blocked by: 1

- [x] 2.1 Add `server/pools-stamps.ts` and bind it as an app singleton
- [x] 2.2 Add `server/worker-pool.service.ts`: the view and the runtime and model edits
- [x] 2.3 Add `server/deciders.service.ts`: the view, entry edits, move and strategy
- [x] 2.4 Give `OrchestratorProvidersView` its version

## 3. Settings routes and project Models section

Blocked by: 1

- [x] 3.1 Replace the settings tabs with a layout and one route per page, add empty `Pools` and `Deciders` pages, and state the path rule in `AGENTS.md`
- [x] 3.2 Add `mode` and `frontier` to the project settings view, `saveProjectModels` and the `Models` section
- [x] 3.3 Move the settings tests, checks and journeys to the new paths, and re-record stale cache entries

## 4. Dev fixture

Blocked by: 2

- [x] 4.1 Add the `agentProbe` and `providerCatalog` seams to `UiAdapters` and the scripted probe and catalog
- [x] 4.2 Add the `pools` and `deciders` read counters to `SettingsDecorators`
- [x] 4.3 Add `seedPools` and `scorePoolModel`, the two-step pool reset and the full app settings restore
- [x] 4.4 Add the seed helpers for journeys and checks, and allow `seedPools` in `journeys-check.ts`

## 5. Agent runtimes and worker models

Blocked by: 2, 3, 4

- [ ] 5.1 Add `remote/worker-pool.remote.ts` with `getWorkerPool`, `getPoolsVersions` and the forms
- [ ] 5.2 Add the live hook with its mutation cover, and the runtime and model hooks
- [ ] 5.3 Build the `Agent runtimes` and `Worker models` sections
- [ ] 5.4 Add the repository test that refuses runtime commands in `features/settings`

## 6. Orchestrator models section

Blocked by: 5

- [ ] 6.1 Build providers, keys with the origin question, discovery and pool models on the existing remote functions
- [ ] 6.2 Remove the side import from `hooks.server.ts`

## 7. Deciders section

Blocked by: 2, 3, 4

- [x] 7.1 Add `remote/deciders.remote.ts` and `saveReviewerIndependence`
- [x] 7.2 Make `useAppSettingsLive` re-read only when its data is behind
- [x] 7.3 Build the entries, strategy and reviewer independence controls

## 8. Technical checks

Blocked by: 5, 6, 7

- [ ] 8.1 Add `tests/e2e/settings-pools.check.ts` and record it

## 9. User journeys

Blocked by: 5, 6, 7, 8

- [ ] 9.1 Write one journey per user scenario, record them and commit the cache
- [ ] 9.2 Replay both browser groups strictly and run `task check`
