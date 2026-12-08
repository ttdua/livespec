## Design Summary

Source: GitHub issue ttdua/livespec#105 (`app-events`), with `30-platform.md` §1b (Services: "app-level data … uses app events, whose envelope has no project") and §6 (Composition root and DI container). Scope, out of scope and acceptance criteria are settled in the issue; the issue lists no open questions, so this brainstorm confirms the design.

**Intent.** Screens that show app-level data (model pools, forge connections, app settings, usage prices, skill and MCP libraries) must update live through a `query.live` that waits on the `EventBus`. Today every domain event carries a `projectId` (`packages/contracts/src/events/catalog.ts`, `EventOf<T>`), so app-level changes have no event at all and those screens would have to poll. This change adds the event type and the delivery path only. Emitting the events belongs to the `*-remote-ready` changes (#106, #99, #108, #100).

**Goals.**
- App events: the same envelope as project events without the project (`id`, `type`, `occurredAt`, `payload`), in a separate closed catalog `APP_EVENT_TYPES` with three types:
  - `app.settings-changed { version, changed }`
  - `pools.changed { scope: "orchestrator" | "worker", agentId?, modelId? }`
  - `forge.connection-changed { connectionKey }`
- The existing `EventBus` delivers app events with the same ordering and failure rules. Subscribers filter by app event type, and the fake records app events.
- The store's transaction helper records app events in a unit and returns them only after commit, like project events. A rolled-back unit exposes none.
- The `EventBus` contract suite covers app events for both the fake and the system bus.

**Non-goals.** Emitting any app event; a separate bus for app events; changing any existing project event or payload.

**Anti-goals.** A project event and an app event that can be confused at the type level: a handler for an app type that reads `projectId`, or an app event recorded or subscribed as a project event. Existing project event consumers (wildcard subscribers, projectors) breaking or receiving events they do not know.

**Existing requirements this change alters** (stated explicitly):
- domain-contracts › *Domain event catalog*: unchanged for project events. A new requirement adds the app event catalog next to it.
- domain-contracts › *EventBus delivery*: modified. The bus also accepts and delivers app events, and the contract suite covers them.
- domain-contracts › *Publish after commit*: modified. It accepts app events too.
- sqlite-store › *Transaction helper with event collection*: modified. The unit can also record app events, which are returned after commit, discarded on rollback, and never passed to projectors.

## Alternatives Considered

### Alternative A: One bus, two typed catalogs (chosen)
- **Approach**: Keep the single `EventBus` port. Add `subscribe` overloads for app event types; `publish` accepts project and app events in one ordered list. The wildcard `"*"` keeps meaning "every project event". The unit of work gets a separate `recordAppEvent`, and its result gets `appEvents`.
- **Pros**: Matches the issue ("`EventBus` delivers app events"). Reuses `Subscriptions.deliver`, so ordering and failure rules are identical by construction. No new composition-root token. Existing consumers keep their types.
- **Cons**: The port's `publish` and the fake's `published` widen to a union type.
- **Why chosen**: It is the smallest change that meets every acceptance criterion and keeps both catalogs distinct at the type level.

### Alternative B: Separate `AppEventBus` port
- **Approach**: A second port with its own fake, system bus, contract suite and DI token.
- **Pros**: Fully separate types and no union types anywhere.
- **Cons**: Duplicates the bus, the fake and the suite. Adds wiring in the composition root. Units that change both kinds of data publish twice.
- **Why not chosen**: The issue settles that the existing `EventBus` delivers app events. Separation is already achieved by the type catalogs.

### Alternative C: Optional `projectId` on the existing envelope
- **Approach**: Add the app types to `EventPayloads` and make `projectId` optional for them.
- **Pros**: A single catalog with no new types.
- **Cons**: Every project handler must handle a missing project. Project and app events become interchangeable at the type level. The closed list of 23 project types changes.
- **Why not chosen**: It violates the acceptance criterion "project events and app events cannot be mixed up by type".

## Agreed Approach

Alternative A. App events form their own closed catalog with an envelope that has no project, and they travel on the same `EventBus` with the same delivery rules. They are recorded in a store unit through their own channel, so projectors and wildcard project subscribers never see them. Callers publish both lists after commit with `publishAfterCommit`.

## Key Decisions

- The three app event types and their payloads are exactly those in the issue. No other type is added in this change.
- The wildcard `"*"` keeps delivering only project events. App events are reached by subscribing to their type ("subscribers filter by type"). My call: this keeps the type of existing wildcard handlers.
- The store keeps project and app events apart in the unit (a separate record call and a separate result field). Projectors stay project-only. My call: projectors are project read models.
- `InMemoryEventBus` records project and app events in one list, in publish order.
- The payloads hold opaque references only (agent id, model id, connection key string). Contracts do not depend on `@livespec/forge` or `@livespec/model-pools`.

## Open Questions

None. The issue settles scope and decisions; remaining details (type names, the exact overload shapes) are left to the design.
