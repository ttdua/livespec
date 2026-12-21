## Why

The effects outbox is becoming the common way modules commit to work outside their aggregate (R4, decided in #165), but the dispatcher lives in the Shapings wiring and is woken per event type, so every new outbox user (#238, #245, #239) must edit another module's wiring. Its rows are never pruned, and a failed effect is only logged. Merging #241 and #247 makes the outbox a platform: any command's effects run at once, the table stays bounded, and failed effects are visible and retryable.

## What Changes

**Dispatcher binding and handlers**
- From: the Shapings wiring binds the dispatcher and assembles the Shaping, reviews and scouts handlers.
- To: a dedicated effects composition module binds the dispatcher; each module contributes its handlers; a kind contributed twice fails composition.
- Reason: a module adds an effect without touching another module's wiring.
- Impact: non-breaking; internal wiring.

**Waking the dispatcher**
- From: woken on `shaping.approved`, `reviews.changed` and `scouts.changed`.
- To: woken after every committed unit that enqueued at least one new effect, through a store commit listener; no event subscription wakes it.
- Reason: an effect enqueued by any command runs without waiting for the timer.
- Impact: non-breaking; `composition-root` and `scout-results` requirements change.

**Outbox retention (R11)**
- New: a periodic task clears the payload and last error of `done` effects older than the retention, keeping the row and its idempotency key. No schema change.
- New app setting `outboxRetentionDays`, one of 1, 7 or 30 days, default 30; stored settings without it read as 30. Shown on the `App` tab of `/settings`.

**Visible failed effects (R10b)**
- New: a "Failed effects" section on the `App` tab of `/settings` lists each failed effect with kind, idempotency key, last error and failure time, with a `Retry` action that resets the effect and wakes the dispatcher. Failed effects are still logged at `error` and still retried once at app start.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `sqlite-store`: adds the commit listener, the outbox retention prune and task, and the failed effects read.
- `composition-root`: the dispatcher is bound in its own module from module handler contributions, woken by the commit listener instead of events; binds and starts the outbox retention and the failed effects service.
- `scout-results`: the app wiring no longer wakes the dispatcher after `scouts.changed`.
- `project-settings`: app settings gain `outboxRetentionDays` (1, 7 or 30, default 30).
- `ui-settings-library`: the App settings form shows the outbox retention; the `App` tab gains the failed effects section and its remote functions.

## Impact

- `packages/store` (`transaction.ts`, new outbox retention and failed effects read, exports).
- `packages/projects` (app settings domain, validation, defaults).
- `apps/web/src/lib/server/composition/` (new `wire-effects.ts`, `wire-shapings.ts`, `wire.ts`, `compose.ts`, tokens).
- `apps/web/src/lib/features/settings/` (App settings form, new failed effects section, remote, schema) and the dev fixture (seeding a failed effect).
- `docs/design/workbench/30-platform.md` §7 status rows for #241 and #247.
- No dependency, schema migration or public CLI change.
