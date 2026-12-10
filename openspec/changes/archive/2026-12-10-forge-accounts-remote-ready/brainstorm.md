## Design Summary

**Intent.** `ui-connections-projects` (#50) shows every forge connection with its scope state and must follow new connections and scope changes live. Today `ScopeCheck.check(connection)` calls GitHub or Gitea for one connection and stores nothing, `ForgeConnections.list()` returns connections without scope state, and `connect` publishes nothing. Under the remote functions rules (`30-platform.md` §1b, "Reads") a list is one call with no per-row forge call, and every change a screen shows is published after commit. Issue ttdua/livespec#99 settles scope, decisions and acceptance criteria and lists no open question; the design is confirmed and nothing was reopened.

**Goals**
- Each connection keeps its last `ScopeReport` and the instant it was checked, persisted in the app database (a `forge` migration). `check` stores the report it returns.
- `ForgeConnections.list()` returns each connection with its stored report and check time, from one store query, with no `gh`, `tea` or forge call.
- `ScopeCheck.checkAll(connections)` checks them concurrently up to a named limit, stores each report, and a failure of one connection does not stop the others.
- `forge.connection-changed` (already in the `app-events` catalog, payload `{ connectionKey }`) is published after commit by `connect` and by every stored report.

**Non-goals**: the connections screen (`ui-connections-projects`); periodic background checks; any change to what a check calls or how a verdict is computed.

**Anti-goals**: a forge call while listing; a token in any stored column, event or log; an event for a connect that recorded nothing or a check that stored nothing; publishing before the write is done.

**Living requirements touched** (`forge-accounts`)
- "Connections": gains the stored report on listing and the publish obligation; the first-instant rule for a repeated connect is unchanged.
- "Scope check fresh token", "Scope check failures": a failed check stores nothing, so the last report survives a transient failure.
- "Tokens never at rest": a stored report holds only the verdict, missing scopes and fix text, never a token.
- New requirements: stored scope reports, `checkAll` with bounded concurrency, connection events.

## Alternatives Considered

### Alternative A: Cache reports in memory
- **Approach**: keep the last report per connection in a map inside the service.
- **Pros**: no migration.
- **Cons**: lost on restart, so the first screen after start has no state or must call the forge per row; breaks the issue's decision to store with a migration.
- **Why not chosen**: the issue settles persisted reports.

### Alternative B: A separate `forge_scope_reports` table
- **Approach**: one row per connection in a second table, joined on `list()`.
- **Pros**: connection rows stay immutable.
- **Cons**: a join and a second repository surface for a strictly one-to-one value with no history.
- **Why not chosen**: nullable columns on `forge_connections` give the same single-query list with less code.

### Alternative C: Nullable report columns on `forge_connections`, services publish after the write (chosen)
- **Approach**: a migration adds `scope_report` (JSON text) and `scope_checked_at` to `forge_connections`; the repository gets a `saveReport` write and `list`/`get` return the report; `ScopeCheck` and `ForgeConnections` publish through the `EventBus` with `publishAfterCommit`.
- **Pros**: one query per list; no port outside `forge`; same pattern as `projects`, `inputs` and `durable-docs`.
- **Cons**: a crash between write and publish loses an event (screens re-read on reconnect, as for every publisher).
- **Why not chosen**: n/a (chosen).

## Agreed Approach

Alternative C, as settled in the issue. It reuses `publishAfterCommit`, the contracts `InMemoryEventBus` and `IdGenerator`, and adds no dependency.

## Key Decisions

- (issue) Persist the last report and check time; `list()` makes no forge call; `checkAll` is bounded and isolates failures; `connect` and every stored report publish `forge.connection-changed` after commit.
- (my call) `ScopeReport` moves to a domain module so the repository port can name it; `scope-check.ts` re-exports it, so the public API is unchanged. Listing returns a `Connection` plus an optional `scope: { report, checkedAt }`, absent until the first stored check.
- (my call) A check that fails (any `ForgeErrorCode`) stores nothing and publishes nothing; the previous report stays. `checkAll` returns one outcome per connection, in input order, each the stored report or the failure code.
- (my call) The concurrency limit is the exported constant `SCOPE_CHECK_CONCURRENCY` (4); the service takes an optional override for tests. It is not `AppConfig`, since it is a fixed protection against bursts, not a user setting.
- (my call) `connect` publishes only when it recorded a new connection (`add` reports whether it inserted); connecting an already connected account publishes nothing. `saveReport` reports whether a row was updated, and an unknown reference stores and publishes nothing.
- (my call) The event payload `connectionKey` is the connection `ref`; `ScopeCheck` and `ForgeConnections` gain `bus` and `ids` dependencies, wired from the existing tokens.

## Open Questions

None.
