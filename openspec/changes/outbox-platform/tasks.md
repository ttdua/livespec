## 1. Store commit listeners

Blocked by: none

- [x] 1.1 Add `attachCommitListener(db, { onCommit, onError })` returning a detach function, stored per handle (`packages/store/src/commit-listeners.ts`), with tests for every "Commit listeners" scenario in `specs/sqlite-store/spec.md`
- [x] 1.2 Call the handle's listeners after commit in `transact` (`packages/store/src/transaction.ts`) only when `enqueuedEffects` is non-empty; route listener errors to `onError`
- [x] 1.3 Export the listener API from `packages/store/src/index.ts`; document on `enqueueEffect` that a raw-transaction enqueue notifies no listener

## 2. Store outbox retention and failed effects listing

Blocked by: 1

- [x] 2.1 Add `pruneDoneEffects(db, beforeMs)` (`packages/store/src/outbox/retention.ts`) with tests for "Outbox prune" scenarios, including "Pruned key still blocks a second run"
- [x] 2.2 Add `createOutboxRetention({ db, clock, retentionDays, logger, scheduler? })` with tests for every "Outbox retention task" scenario (manual scheduler, fake clock, invalid retention, stop)
- [x] 2.3 Add `listFailedEffects(db)` (`packages/store/src/outbox/failed-effects.ts`) with tests for "Failed effects listing" scenarios
- [x] 2.4 Export the new functions and types from `packages/store/src/index.ts`

## 3. Outbox retention app setting

Blocked by: none

- [x] 3.1 Add `outboxRetentionDays: 1 | 7 | 30` to `AppSettings`/`AppSettingsPatch` (`packages/projects/src/domain/values.ts`), default 30 in `defaultAppSettings`, merged in `changeAppSettings`
- [x] 3.2 Validate patch and stored values in `packages/projects/src/domain/validate-settings.ts` (issue path `settings.outboxRetentionDays`; missing stored value reads 30; other values fail the read)
- [x] 3.3 Tests for the new and changed scenarios of `specs/project-settings/spec.md` in `app-settings.test.ts`, `validate-settings.test.ts`, `packages/projects/src/server/app-settings-service.test.ts` and `packages/projects/src/store/repositories.test.ts` (stored-row reads); update full `AppSettings` literals elsewhere in the repo

## 4. App-wide effects composition

Blocked by: 1, 2, 3

- [ ] 4.1 Add `apps/web/src/lib/server/composition/wire-effects.ts`: `EffectHandlerContribution`, `mergeEffectHandlers` with `DuplicateEffectKindError`, and the `EffectDispatcherToken` binding moved out of `wire-shapings.ts`, with the Shaping forge, reviews and scouts contributions plus the `effectHandlers` wiring adapter
- [ ] 4.2 Export the Shaping forge contribution from `wire-shapings.ts`, turn `reviewsEffectHandlers` and `scoutsHandlers` into contributions, and remove the three wake subscriptions
- [ ] 4.3 Attach `dispatcher.wake` as the store commit listener (errors logged at `error`), detach first on dispose, then stop
- [ ] 4.4 Bind `FailedEffectsToken` (`list`, `retry` awaiting the wake) and `OutboxRetentionToken` (retention from `AppSettingsToken`), add tokens in `tokens.ts`, start the retention in `compose.ts`, and make `startEffects` in `wire.ts` use the failed effects service
- [ ] 4.5 Tests in `tests/web/composition/effects.test.ts` (shared setup moved to `tests/web/composition/support/app-setup.ts`) and `wire.test.ts` for every new and changed scenario of `specs/composition-root/spec.md` and `specs/scout-results/spec.md` (except the dev fixture scenario, group 5); keep the existing outbox tests green
- [ ] 4.6 Update the §7 status rows for #241 and #247 in `docs/design/workbench/30-platform.md`

## 5. Settings UI for retention and failed effects

Blocked by: 4

- [ ] 5.1 Add the outbox retention `select` (`1 day`, `7 days`, `30 days`) to `AppSettingsForm.svelte`, `appSettingsFormSchema` and `saveAppSettings`, with schema and service tests under `tests/web/settings/`
- [ ] 5.2 Add `features/settings/remote/failed-effects.remote.ts` (`getFailedEffects` query, `retryFailedEffect` form `.for(id)` that `.set`s the query) and `FailedEffectsSection.svelte` on the `App` tab after the app settings
- [ ] 5.3 Dev fixture: a `fixture.effect` handler contribution passed through the `effectHandlers` adapter, a `seedFailedEffect` fixture command and its `tests/journeys/support/seed.ts` helper, and fixture reset removing `fixture.effect` effects; test "Dev fixture effect can be seeded failed"
- [ ] 5.4 Request-count test "Failed effects reads do not grow with rows" beside the existing settings remote request-count tests
- [ ] 5.5 Journeys in `tests/journeys/settings-app.journey.ts` for "Change the outbox retention", "Failed effect is shown", "Retry runs the effect" and "No failed effects", and commit the recorded `.e2e/cache/` entries
