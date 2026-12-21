## Design Summary

**Intent.** The effects outbox (R4 of `docs/design/workbench/30-platform.md` §7, decided in #165) is becoming the common way for modules to commit to work outside their aggregate. Upcoming users (#238 closing the main session, #245 closing the Shaping session, #239 the answer Input) must be able to add an effect without editing another module's wiring, and effects must neither silently die nor grow the database forever. This change merges #241 (one app-wide dispatcher) and #247 (retention and visible failed effects, R10b and R11).

**Goals**

1. One app-wide effects dispatcher bound in its own composition module. Each module contributes its handlers; the Shapings wiring no longer owns the dispatcher or the handler map.
2. Any committed unit that enqueued at least one new effect wakes the dispatcher, whatever the module or command. Per-event wake subscriptions (`shaping.approved`, `reviews.changed`, `scouts.changed`) go away.
3. Outbox retention: `done` effects older than the retention lose their payload and last error but keep their row, so the idempotency key still blocks a second run.
4. The retention is a user setting with the choices 1, 7 and 30 days, default 30.
5. Failed effects are visible in the app with kind, idempotency key, last error and time, and each can be retried by the user; a retried effect runs right away.

**Non-goals**

- No change to the effect lifecycle, backoff, the three-failure limit or at-least-once delivery.
- No new outbox users in this change (#238, #245, #239 stay separate).
- No deletion of outbox rows and no schema change to `store_effects`.
- No notification for failed effects (the notifications capability notifies only for waiting requests and project-scoped system problems; effects have no project).

**Anti-goals** (a failure even if it technically works)

- A re-enqueue of a pruned `done` effect running the effect again.
- A module that must remember to publish something or register a wake event for its effects to run without the timer.
- Two modules silently overwriting each other's handler for the same kind.

**Constraints**

- Living specs touched: `composition-root` (the composition root requirement names the dispatcher, its handlers and the wake-ups after `reviews.changed` and `scouts.changed`; `scout-results` "Scout effects and reconcile in the app" says the root wakes the dispatcher after every `scouts.changed`), `sqlite-store` ("Dispatcher scheduling" already says the dispatcher is woken after a commit that enqueued effects; "Effect idempotency keys" says a key stays reserved while its effect is in the outbox; "Retry of failed effects"), `project-settings` ("App settings defaults", "Changing app settings") and `ui-settings-library` (the `App` tab). This change alters the composition root and scout wiring requirements explicitly: wake-up by commit instead of by event type.
- At app start, effects left `failed` are still retried once before the dispatcher starts (current `composition-root` behaviour, kept).
- Failed effects keep being logged at `error` until retried (R10b).

## Alternatives Considered

### Alternative A: Store-level after-commit listener (wake-up)
- **Approach**: the store lets the composition root attach one listener to the database handle that is called after every committed unit whose `enqueuedEffects` is non-empty; the root attaches `dispatcher.wake`.
- **Pros**: every command of every current and future module wakes the dispatcher with no module code; matches the acceptance "an effect enqueued by any command runs without waiting for the timer".
- **Cons**: a small hook in `transact`.
- **Why chosen**: see Agreed Approach.

### Alternative B: Each module publishes an `effects.enqueued` event
- **Approach**: every command that enqueues effects publishes an app event after commit; the root wakes the dispatcher on it.
- **Pros**: no change in the store.
- **Cons**: a module that forgets the event leaves its effects waiting for the timer, which is the problem the issue removes; the bus would carry required work (against R7).
- **Why not chosen**: relies on every module remembering; does not meet "any command".

### Alternative C: Separate outbox settings table in the store (retention setting)
- **Approach**: the store owns a settings row for retention.
- **Pros**: retention lives next to the outbox.
- **Cons**: needs a migration (the #247 direction says no schema change) and duplicates the versioning and history app settings already have.
- **Why not chosen**: app settings already provide versioning, history, `app.settings-changed` and the `/settings` form; adding a field there costs no migration.

## Agreed Approach

- Wake-up: Alternative A, the store-level after-commit listener.
- Retention setting: a new app settings field (with Alternative C rejected), choices 1, 7 or 30 days, default 30; stored app settings from before the field read as 30. The retention task runs at start and every 24 hours, reads the current setting at each run, so a changed setting applies from the next run.
- Handlers: a dedicated effects composition module lists each module's handler contribution; a kind registered twice fails composition with an error naming the kind.
- Failed effects: a "Failed effects" section on the `App` tab of `/settings` lists each failed effect (kind, key, last error, time of failure) with a `Retry` button; an empty list shows "No failed effects.". Retry resets the effect and wakes the dispatcher.

Agreed with the user in the brainstorm conversation (A for wake-up, A for the setting, default 30 days).

## Key Decisions

- Retention is user-configurable with exactly three choices: 1, 7, 30 days (user's call); default 30 days (proposed, approved).
- Pruning keeps the row and the idempotency key; only payload and last error are cleared.
- Failed effects are shown at app level (`/settings`, `App` tab), not as notifications, since effects carry no project.
- The startup retry of failed effects is kept.
- Wake-up is per commit with new effects, not per event type.

## Open Questions

- None blocking. Left to design: how a cleared payload is represented given `payload` is `not null`, the name of the settings field, and the exact read port the settings page uses for failed effects.
