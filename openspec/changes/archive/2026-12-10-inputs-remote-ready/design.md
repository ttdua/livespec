## Context

`brainstorm.md` holds the intent, scope, alternatives and the product calls. This document covers only how they are built.

Building blocks in the repo:
- `@livespec/store`: `transact` returns the unit's recorded domain events after commit; `UnitOfWork.recordEvent`.
- `@livespec/contracts/app`: `publishAfterCommit(bus, events, logger)` (handler failures are logged) and `traced`.
- `packages/inputs/src/server/enqueue.ts`: the pattern to follow (record in the unit, publish after commit).
- `packages/inputs/src/server/session-chain.ts`: per-session serialization of delivery, read recording and transfer.
- Index `inputs_session_state_position (session_id, state, position)`; `routing_records` keyed by `(project_id, message_id)`, `routing_redirects` by `(project_id, message_id, seq)`.

## Goals / Non-Goals

**Goals:** the two list reads with a fixed query count; one event per transition, record and redirect, after commit; two new catalog types.

**Non-Goals:** UI, remote functions, paging, schema changes.

## Decisions

### D1. Input list read in the repository
`InputRepository.listBySession(s, states)` is reused for the session scope. A new `listByProject(p, states)` runs one query `where project_id = ? and state in (…) order by position`. `InputQueue.list(scope, { states })` maps an omitted `states` to all of `INPUT_STATES`, returns `[]` for an empty list without a query (the repository already does), and is traced as `inputs.list` with `inputs.count`.
Alternative: one generic `list(filter)` in the repository. Rejected: two named queries are simpler and each uses a clear access path. A project query has no matching index; the table is small per workspace and the issue sets no index, so none is added (a later change can add `(project_id, position)` if needed).

### D2. Routing batch read in two queries
`RoutingRepository.findMany(p, messageIds)` runs one query on `routing_records` and one on `routing_redirects` (`message_id in (…)`, ordered by `message_id, seq`), groups redirects per message and builds each record with the same row mapping as `find`. The row-to-record mapping moves into one helper used by both `find` and `findMany`, so each entry equals `get`. `RoutingLog.list` dedupes nothing: it returns one entry per requested id, in request order, `undefined` when absent; an empty id list runs no query. Traced as `routing.list` with `project.id` and `messages.count`. The redirects query is skipped when no record matched. SQLite's bound-parameter limit (32766) is far above any page the UI sends; no chunking.

### D3. Events recorded in the unit, published after commit
Each service records events with `uow.recordEvent` inside the same `transact` as the change and publishes the returned events with `publishAfterCommit`. An event is recorded only for a transition that the repository reports as done:
- delivery: `markDelivered` returned `true`;
- read: each id returned by `markRead`;
- acknowledge: the decision was not `already` and the update ran;
- transfer: each id returned by `transfer` (`sessionId` = the replacement);
- routing: a successful `insert` or `appendRedirect`.
A small `inputStateChanged(deps, ref, sessionId, state)` builder in `server/` creates the event (id from `IdGenerator` kind `event`, `occurredAt` from the `Clock`) so every service builds it the same way; `message.routed` gets its own builder in `routing-log.ts`.

### D4. Repository returns project per moved Input
The event envelope needs `projectId`. `markRead` and `transfer` return `readonly { id: InputId; projectId: ProjectId }[]` instead of ids (selecting `project_id` in the query they already run). Both are internal to the package (no caller outside `packages/inputs`); `InputDelivery.transfer` still returns ids. `markDelivered` and `acknowledge` callers already hold the Input.

### D5. Publish outside the session chain
Delivery, read recording and transfer run inside `chains.run([s], …)`. Their events are collected there and published after `chains.run` resolves. A bus handler that calls `deliver` on the same session would otherwise wait on the chain step that is awaiting it. For delivery, events of Inputs already committed are published even when a later Input fails (collected in a list the `finally` path hands back). Read-tracking publishes in the chained promise's continuation and keeps its "never throws to the port" rule (`publishAfterCommit` never throws). Because that publish runs outside the chain, `InputDelivery` keeps pending read publishes per session (`Map<SessionId, Set<Promise<void>>>`, entries removed when they settle), and `settled(s)` waits for the chain of `s`, then once for a snapshot of that session's pending publishes (no loop: a publish started by a handler afterwards is the handler's own work). "Settled" thus still means every read of `s` queued before the call is stored and published.

### D6. Catalog
`EventPayloads` gains:
- `"input.state-changed": { inputId: InputId; sessionId: SessionId; state: "delivered" | "read" | "acknowledged" | "transferred" }`;
- `"message.routed": { messageId: string; decision: "reply" | "command" | "attach" | "shape"; changeId?: ChangeId }`.
The decision union is declared in contracts (contracts cannot import `@livespec/inputs`); `inputs` keeps its own `ROUTING_DECISIONS`, and a type-level check in `inputs` asserts both unions are equal. `facts-projector.ts` in `usage` has a default branch, so no consumer breaks.

## Risks / Trade-offs

- [A transfer or turn completion of N Inputs publishes N events] → acceptable: live queries yield a version and refresh once per burst; N is small per session.
- [A crash after commit, before publish, loses the live signal] → same as `input.queued` today; the next read is still correct, and screens refresh on reconnect.
- [Project list without an index scans `inputs`] → bounded by local data; deferred index noted in D1.
