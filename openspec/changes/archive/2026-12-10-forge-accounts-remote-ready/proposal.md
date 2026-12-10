## Why

A connections screen must show the scope state of every forge connection. Today `ScopeCheck.check` calls the forge for one connection and stores nothing, so a list would make one network call per row on every render. Nothing is published when a connection or its scopes change, so the screen cannot follow them live. Closing both gaps lets `ui-connections-projects` read one list and follow one signal.

## What Changes

**Stored scope reports**
- From: `check` returns a `ScopeReport` and forgets it; `list()` returns bare connections.
- To: `check` stores the report it returns with its check time; `list()` returns each connection with its stored report, from one store query and no forge, `gh` or `tea` call.
- Reason: a list costs a fixed number of calls whatever the number of rows.
- Impact: non-breaking; a `forge` migration adds two nullable columns; a failed check keeps the previous report.

**Check all**
- From: only `check(connection)`.
- To: `checkAll(connections)` checks concurrently up to a named limit, stores each report, and one failure does not stop the others.
- Impact: non-breaking addition.

**Connection events**
- From: connecting and checking publish nothing.
- To: `connect` (when it records a new connection) and every stored report publish `forge.connection-changed` after commit.
- Impact: non-breaking; the event type already exists in the app event catalog.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `forge-accounts`: "Connections" gains the stored report on listing and the connect event; new requirements cover stored scope reports, `checkAll` with bounded concurrency and the report event.

## Impact

- `packages/forge`: `ConnectionRepository` port (`add` reports insertion, new `saveReport`), Kysely and in-memory repositories, a new migration, `ScopeCheck`, `ForgeConnections`, domain types, fakes.
- `apps/web/src/lib/server/composition/wire.ts`: the two services receive the event bus and id generator.
- No new dependency; no change to `@livespec/contracts` (the event and its payload exist).
- Unblocks `ui-connections-projects` (#50).
