## Design Summary

Make the orchestrator's restart sweep, pending reads and routing checks cost a bounded number of store queries whatever the chat history size, make `get_status` for a project read only open changes, type the routing log's store failure, and stop `@livespec/orchestrator/server` from loading pi-durable. Behaviour seen by the user and the model does not change.

Living requirements involved:

- `orchestrator` › *Orchestrator package*: the `./server` entry is specified as holding "the pi-durable runtime". **This change alters it**: the runtime moves to a new `./runtime` entry, and `./server` keeps migrations, repositories, services and tools.
- `orchestrator` › *Package import boundaries*: unchanged; it gains the guarantee that `./server` does not load `@earendil-works/*`.
- `orchestrator` › *Thread replies* ("a thread message stored but not routed when the process stopped SHALL be routed when the runtime starts") and *Waking on user messages* (pending and handed-back messages submitted at start): behaviour unchanged, **a query budget is added** (bounded number of store queries whatever the history size).
- `orchestrator` › *Every handled user message has one routing record*: unchanged; the unrouted check behind it gets a batch read.
- `orchestrator` › *Project status for the orchestrator*: result unchanged, **a query budget is added** (one query per table whatever the number of closed changes).
- `change-lifecycle` › *Change list read*: unchanged; a sibling read of open changes is added.
- `inputs` › *Routing records*: `get` gains a typed store failure in addition to `routing-not-found`.
- `composition-root`: only the composition root imports the runtime entry.

What the user sees: nothing new. A project with a long chat history starts and answers as fast as a new one.

## Alternatives Considered

### Alternative A: Join the inputs routing table in the orchestrator's pending query
- **Approach**: find unrouted thread replies with one SQL join between `orchestrator_chat_messages` and the inputs module's routing table, or a migration that backfills from it.
- **Pros**: one query; no new column; no repair pass after upgrade.
- **Cons**: the orchestrator store depends on another module's table, which breaks the module boundary (modules share only ids and public APIs).
- **Why not chosen**: couples two bounded contexts at the schema level, which makes the lasting cost higher than the one-time upgrade pass of the agreed approach.

### Alternative B: Keep the reads and only page `routing.list`
- **Approach**: no schema change; load thread replies in pages and check each page against the routing log.
- **Pros**: no migration.
- **Cons**: the number of queries still grows with chat history, so the acceptance criterion is not met; each restart rereads every routed reply forever.
- **Why not chosen**: fails the goal.

### Alternative C: Orchestrator-side routed marker (agreed)
- **Approach**: the orchestrator records on its own message row that the application routed a thread reply; pending reads filter in SQL on its own columns.
- **Pros**: bounded queries; no cross-module join; the marker is written idempotently after the routing record, so a crash between the two is repaired by the next sweep (the record answers `already-routed`).
- **Cons**: one migration; rows stored before the upgrade have no marker and are resolved once by a paged check against the routing log.
- **Why chosen**: meets the goal and keeps module boundaries.

## Agreed Approach

Alternative C, together with:

- pending submissions filtered fully in SQL (submitted attempt below the current attempt), read in fixed-size pages for the restart sweep;
- a batch handed-back read replacing the per-message check in the unrouted check;
- a read of a project's open changes in `@livespec/changes` used by the orchestrator's changes port;
- a typed store failure on the routing log's `get`, so callers stop widening the error code;
- a `./runtime` entry of `@livespec/orchestrator` that only the composition root imports.

## Key Decisions

- The routed marker belongs to the orchestrator's own table; no schema of another module is read (chosen over a join, see Alternative A).
- Rows from before the upgrade are not backfilled by a migration; they are resolved once, in pages, at the first start after the upgrade, then marked.
- Restart sweep and pending reads are checked with 1 and 1 000 messages: the same bounded number of store queries.
- `get_status` for a project runs one query per table whatever the number of closed changes. `shapings.listOpen` has the same read-all-then-filter shape; it is out of scope here and tracked in #263.
- Chat UI paging is out of scope: it is the separate change `ui-chat-paging` (#262). The orchestrator's context size and compaction are out of scope: they are the separate change `orchestrator-context` (#261), which builds on the bounded reads of this change. Standing user instructions are #260 (`orchestrator-notes`, wave next).

## Open Questions

None.
