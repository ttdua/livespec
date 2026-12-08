## Why

Every domain event carries a `projectId`, so app-level data (model pools, forge connections, app settings, libraries) has no event. Screens that show this data cannot update through a `query.live` and would have to poll (`30-platform.md` §1b). `project-settings-remote-ready`, `forge-accounts-remote-ready`, `model-pools-remote-ready` and `usage-remote-ready` need these events before they can emit them, so the event type and the delivery path must exist first.

## What Changes

- Add app events in `@livespec/contracts`. They use the project event envelope without the project (`id`, `type`, `occurredAt`, `payload`) and form a separate closed catalog `APP_EVENT_TYPES` with three types: `app.settings-changed { version, changed }`, `pools.changed { scope, agentId?, modelId? }` and `forge.connection-changed { connectionKey }`.

**EventBus delivery**
- From: `subscribe` and `publish` handle project events only.
- To: `publish` also accepts app events, with the same ordering and failure rules. A handler subscribes to an app event type and receives only that type. The wildcard `"*"` still receives project events only. `InMemoryEventBus` records app events too, and the `EventBus` contract suite covers app events for the fake and the system bus.
- Reason: a `query.live` must be able to wait on app-level changes.
- Impact: non-breaking. Existing subscribers and wildcard handlers keep their types and behaviour.

**Publish after commit**
- From: `publishAfterCommit` takes project events.
- To: it takes project events and app events, with the same logging rules.
- Impact: non-breaking.

**Transaction helper**
- From: a unit of work records project events only.
- To: a unit can also record app events. They are returned only after commit, separately from the project events, discarded on rollback, and never passed to projectors.
- Impact: non-breaking. Callers that record no app event see an empty list.

Out of scope: emitting any app event. The `*-remote-ready` changes do that.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `domain-contracts`: adds the app event catalog. Changes *EventBus delivery* (accepts app events and the wildcard stays project-only) and *Publish after commit* (accepts app events).
- `sqlite-store`: changes *Transaction helper with event collection* so a unit records app events and gets them back after commit.

## Impact

- `packages/contracts`: events catalog, `EventBus` port, delivery loop, `InMemoryEventBus`, the system bus, the `EventBus` contract suite and its subjects, and `publishAfterCommit`.
- `packages/store`: `transact`, `UnitOfWork` and `TransactResult`.
- No new dependency, no schema migration, and no composition-root change. Existing callers compile unchanged.
