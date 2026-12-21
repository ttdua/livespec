## Context

- `packages/store`: `transact` (`src/transaction.ts`) already collects `enqueuedEffects` (only effects newly added; a duplicate key adds nothing). Projectors are attached per database handle through a `WeakMap` (`src/projectors.ts`); every module receives the same store handle (`StoreToken`), which is why the references projector sees all modules. The dispatcher (`src/outbox/effect-dispatcher.ts`) exposes `wake`, `retryFailed`, `start`, `stop`; `store_effects.payload` is `text not null`; the only index is `(state, next_attempt_at)`.
- `apps/web/src/lib/server/composition/wire-shapings.ts` binds `EffectDispatcherToken` with the Shaping forge, reviews (`wire-reviews.ts` `reviewsEffectHandlers`) and scouts (`wire-scouts.ts` `scoutsHandlers`) handlers, and wakes it on three events. `wire.ts` `startEffects` reads failed ids with a raw query and retries them before `start()`.
- App settings (`packages/projects/src/domain/app-settings.ts`, `values.ts`, `validate-settings.ts`) are stored as versioned JSON; old rows without `reviewerIndependence` already read with a default, so adding a field needs no migration.
- Usage retention (`packages/usage/src/server/retention-sweep.ts`) is the existing pattern for a daily sweep: run on start, then every 24 h with an injectable `Scheduler`, read the setting each run, log failures and keep going.
- `/settings` `App` tab (`features/settings/components/AppTab.svelte`) shows the config form and `AppSettingsForm.svelte`; remote functions live in `features/settings/remote/`.

## Goals / Non-Goals

**Goals:** see `brainstorm.md` (one dispatcher, wake per commit, retention setting 1/7/30, visible and retryable failed effects).

**Non-Goals:** no change to backoff, failure limit or delivery; no new outbox users; no row deletion or schema change; no live push of the failed effects list (it refreshes on load and after a retry).

## Decisions

### D1. Commit listener on the store handle
`attachCommitListener(db, listener)` in `@livespec/store`, stored per handle like projectors, returns a detach function. `transact` calls every attached listener after commit with the unit's `enqueuedEffects` when that list is non-empty. A listener is synchronous; an error it throws is caught by `transact` and passed to the listener's own `onError`, so a committed unit never reports failure because of a listener. Why not an event on the bus: required work must not depend on every module publishing (R7), and why not wrap each module's `transact`: modules call `transact` directly.
Effects enqueued by calling `enqueueEffect` on a raw transaction outside `transact` do not notify; no production caller does this today, and such a caller waits for the timer (documented on `enqueueEffect`).

### D2. Effects composition module
New `wire-effects.ts` binds `EffectDispatcherToken`, `FailedEffectsToken` and `OutboxRetentionToken`. Handler contributions are a list of `{ module, handlers: (r: Resolver) => Record<kind, EffectHandler> }`, one per module, each exported from that module's own wiring file (`shapingsEffectHandlers` moves from `wire-shapings.ts`, reviews and scouts stay where they are). `mergeEffectHandlers` builds one map and throws `DuplicateEffectKindError` naming the kind and both contribution names; resolving the dispatcher (first done by `startEffects`) therefore fails the app start. Contributions passed to the wiring carry their own `module` name. Handlers keep resolving their module deps at call time, so the dispatcher forms no resolution cycle. The wiring accepts extra contributions (`effectHandlers` adapter) for tests and the dev fixture. A new outbox user edits its own wiring file and adds one line to the list in `wire-effects.ts`, the platform module, not another domain module's wiring. Why not DI multi-binding: `@livespec/di` has none, and adding it is out of proportion for one list.

The dispatcher binding attaches `() => void dispatcher.wake()` as the commit listener (listener errors logged at `error`), and on dispose detaches it first, then calls `stop()`. The three event subscriptions are removed.

### D3. Retention as a store task fed by a setting port
`@livespec/store` exports `pruneDoneEffects(db, cutoffMs)`: `update store_effects set payload = 'null', last_error = null where state = 'done' and updated_at < cutoff and payload <> 'null'`; returns the count. `'null'` is the JSON value `null`, valid for the `not null` column, so no migration; a done effect never runs again, so no handler reads it. The cutoff uses `updated_at`, which is the time the effect became done.
`createOutboxRetention({ db, clock, retentionDays: () => Promise<number>, logger, scheduler? })` follows the usage sweep: runs at `start()`, then every 24 h; reads `retentionDays` each run, so a change applies at the next run; a value that is not a positive integer fails the run (logged `warn`) without pruning, since the store does not trust the port; a failed run logs `warn` and later runs continue; `stop()` waits for the in-flight run. The store does not know app settings (D3 of ddd-standards: the rule value comes in through a port); the composition root passes `async () => (await appSettings.get()).value.outboxRetentionDays`. Scanning by `updated_at` is unindexed; at one run a day over a table pruned of payloads this is acceptable, and an index can follow if measured.

### D4. `outboxRetentionDays` app setting
`AppSettings.outboxRetentionDays: 1 | 7 | 30`, default 30, patchable, validated as one of the three values with issue path `settings.outboxRetentionDays` ("must be 1, 7 or 30"). A stored value without it reads as 30; a stored value not in the set fails the read like other corrupt settings. Flat field (not under `limits`), named after the store concept it controls.

### D5. Failed effects read and retry
`@livespec/store` exports `listFailedEffects(db)` → `{ id, kind, idempotencyKey, lastError, failedAt }[]`, newest failure first, then highest id first (`failedAt` = `updated_at`). Payload is never returned (it may carry user content). The composition binds `FailedEffects { list(); retry(id): Promise<boolean> }`; `retry` calls `dispatcher.retryFailed(id)` and, when it reset the effect, awaits `dispatcher.wake()` (which resolves when the triggered run finishes), so the remote form re-reads a list that no longer holds a successfully retried effect. `startEffects` uses `list()` instead of the raw query.

### D6. Settings UI
- `AppSettingsForm.svelte` gains an "Outbox retention" `select` with `1 day`, `7 days`, `30 days`, saved with the rest of the form; `appSettingsFormSchema` gains `outboxRetentionDays: number` (type only, the service validates).
- New `FailedEffectsSection.svelte` on the `App` tab after the app settings: heading "Failed effects", a list of rows (kind, key, last error, failure time) each with a `Retry` button (`retryFailedEffect.for(id)` form with a hidden id), or "No failed effects." when empty. `features/settings/remote/failed-effects.remote.ts`: `getFailedEffects` query and `retryFailedEffect` form that `.set`s the query in the same request (§1b).
- Dev fixture: a `fixture.effect` handler that succeeds, contributed through the `effectHandlers` adapter, and a `seedFailedEffect` fixture command inserting a failed effect of that kind; the fixture reset deletes fixture effects.

## Risks / Trade-offs

- [A listener throwing inside `transact` after commit] → caught and sent to the listener's `onError`; the composition logs it; the timer still runs the effect.
- [A handler contribution forgotten in `wire-effects.ts`] → the existing "missing handler" path fails the effect after three tries and it now shows in "Failed effects"; the composition tests cover every module's kinds.
- [Pruned payload needed for diagnosis] → only `done` effects older than at least one day lose it; failed effects are never pruned.
- [Waking on every commit with effects is noisier than per event] → `wake()` coalesces concurrent runs (`DispatchLoop`), so bursts cost one extra pass at most.

## Migration Plan

No schema migration. Stored app settings read `outboxRetentionDays` as 30 until saved. The first retention run after upgrade clears old done payloads. Rollback: older code's `validateAppSettings` refuses unknown keys, so after any app settings save the stored row holds `outboxRetentionDays` and older code fails to read it; a rollback must remove that key from the stored row (same as for `reviewerIndependence`). Recorded in the PR.

## Open Questions

None.
