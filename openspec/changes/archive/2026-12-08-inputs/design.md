## Context

The agreed approach is in `brainstorm.md` (Alternative C: own queue with delivery rules, slots left to `session-pool`). This file records how it is built.

Building blocks already merged:

- `@livespec/store`: `openStore`, module migrations, `transact` (events returned after commit), `createTestStore`.
- `@livespec/contracts`: `InputId`, `SessionId`, `ProjectId`, `ChangeId`, `IdGenerator`, `Clock`, `EventBus` with the `input.queued` event, `Logger`, `Tracer`, and `AgentSessionPort` (`deliver` is idempotent per input id; `state`; `subscribe` with `turn-started { inputIds }` and `turn-ended { reason }`), with the `ScriptedAgentSession` fake.
- `@livespec/projects` sets the package pattern followed here: pure `domain/`, Kysely `store/` with its own migration module, `server/` services wrapped in `traced`, events published with `publishAfterCommit`.
- No `AgentSessionPort` adapter is bound in the composition root yet; `session-pool` (#42) adds it.

## Goals / Non-Goals

**Goals:**
- `@livespec/inputs` with three services: `InputQueue` (store side), `InputDelivery` (port side) and `RoutingLog`.
- Prove the three acceptance criteria against `ScriptedAgentSession` and a real SQLite test store.
- Bind `InputQueue` and `RoutingLog` in the composition root and run the `inputs` migrations.

**Non-Goals:**
- An `AgentSessionPort` adapter, slots, or the decision to wake or replace a session (`session-pool`).
- Producing Inputs from requests, Verify, CI or the forge; the routing decision itself (`orchestrator`, `change-lifecycle`).
- Cutting long Input text into resource pointers, the timeline UI, stopping subagents on go-back.

## Decisions

### D1. Package and layering
`packages/inputs` (`@livespec/inputs`): `src/domain/` (pure rules, imports only `@livespec/contracts`), `src/store/` (schema, migrations, Kysely repositories), `src/server/` (services). A repo guard test (copied from `tests/repo/projects-guard.test.ts`) keeps `domain/` free of Kysely, `Bun.`, `Date.now()` and other impure calls. *Why:* same shape as `@livespec/projects`, so reviewers and later changes know where things live.

### D2. Two services split along the port
`InputQueue` (enqueue, get, history, `hasWakingInput`, acknowledge) needs only the store; `InputDelivery` (deliver, watch, transfer) also needs `AgentSessionPort` and owns the per-session serialization. Transfer is on `InputDelivery` because it must share that serialization (spec: deliveries and transfers touching one session never interleave). The composition root binds `InputQueue` and `RoutingLog` now; `session-pool` binds `InputDelivery` once it has a port adapter, through the exported `createInputDelivery`. *Why over one service:* binding a service that needs a port with no adapter would force a stub into production wiring.

### D3. Storage
- `inputs`: one row per Input with its current state and session. `position integer primary key autoincrement` gives one global queue order; a session reads its Inputs `order by position`, so order survives a transfer between sessions without renumbering. `idempotency_key` is unique across the store; producers namespace their keys (`request-answered:<requestId>`).
- `input_transitions`: append-only history `(input_id, seq, kind, session_id, delivery, at)`, `delivery` set only on `delivered`, one row per state change, including `transferred`. *Why:* a transfer resets the row to `queued`, so timestamps on the row alone would lose the first delivery; the timeline needs the history.
- `routing_records` keyed by `(project_id, message_id)`, plus `routing_redirects (project_id, message_id, seq, decision, change_id, input_id, at)`. Evidence is a JSON array of quotes.
- Times are epoch milliseconds from `Clock`, as in `projects`.

### D4. Delivery algorithm
`deliver(sessionId, { wake })`:
1. Serialize per session with an in-process promise chain, so two calls for one session never interleave (the daemon is one process; the store has one connection).
2. Read the session state from the port. `closed` → nothing. `idle` and `wake: false` → nothing. `idle` and no non-`notice` Input queued → nothing.
3. Otherwise deliver every `queued` Input of the session in `position` order: `port.deliver`, then record `delivered` (with the port's `started`/`steered`) in its own transaction, conditional on the Input still being `queued` for that session. A failing record returns the error and stops the batch. Stop at the first port error and return it; the Inputs not reached stay `queued`.
*Why record after the port call:* a crash between the two leaves the Input `queued`; the next attempt calls `deliver` again with the same input id on the same session, and the port's idempotency (`domain-contracts` › *Agent session Input delivery*) returns the first result without a second delivery. Recording before would lose the Input on a failed send.

### D5. Read and acknowledgement
`watch(sessionId)` subscribes to the port and returns the unsubscribe function. `turn-started { inputIds }` marks those Inputs `read`; `turn-ended { reason: "completed" }` marks every Input of the session that is `delivered` at that moment `read` (an Input steered in the one-call window after the turn ended is counted read too; accepted, see Risks); `interrupted` and `failed` change nothing. Updates are handled on the same per-session chain as delivery. `acknowledge(inputId)` is on `InputQueue`: instructions only, from `delivered` or `read`, sets `acknowledged` (read implied); repeating it is a no-op success.

### D6. Transfer to a replacement
`transfer(from, to)` lives on `InputDelivery` and runs on the chains of both sessions (joined atomically: the run waits on both current tails and becomes the new tail of both in one step, so opposite transfers cannot deadlock), so it never interleaves with a delivery or a read update of either session. It moves, in one transaction, every Input of `from` in `queued` or `delivered` to `to` and sets it `queued`, recording `transferred`. `read` and `acknowledged` Inputs stay with `from`. The port's idempotency is per session, so the replacement receives each moved Input exactly once. Transferring onto the same session is refused (`same-session`).

### D7. Enqueue
`enqueue({ projectId, sessionId, class, text, idempotencyKey })` validates the input (class in the set, non-empty text, key of 1 to 200 characters without control characters), inserts with `on conflict do nothing` on the key, and returns `{ input, added }`. When added, it records `input.queued` in the unit of work and publishes it after commit. A repeated key returns the stored Input with `added: false`, even if the other fields differ (the producer owns its keys). `hasWakingInput(sessionId)` answers whether a non-`notice` Input is queued, for `session-pool`.

### D8. Routing records
`RoutingLog.record({ projectId, messageId, decision, reason, evidence, changeId?, inputId? })`: `decision` is `reply`, `command`, `attach` or `shape`; `attach` requires `changeId`; reason non-empty; evidence a non-empty list of non-empty quotes. A second record for the same message is refused (`already-routed`). `redirect(projectId, messageId, { decision, changeId?, inputId? })` appends a redirect with the same rule for `attach`; `get` returns the record with redirects in order and `current` (latest redirect, else the original). Message ids are plain strings owned by the orchestrator's conversation; the log does not check that quotes occur in the message text, which it does not hold.

### D9. Observability
Service methods run inside `traced` spans (`inputs.enqueue`, `inputs.deliver`, `inputs.transfer`, `inputs.acknowledge`, `routing.record`, `routing.redirect`) with `session.id`/`input.id` attributes; refusals set `error.code`. A failure while handling a session update is logged through `Logger.warn` and never thrown into the port's listener.

## Risks / Trade-offs

- [Session goes idle between the state read and `port.deliver`, so a steer starts a turn without a slot] → accepted; the window is one call, and `session-pool` owns slot accounting. Noted for #42.
- [A steer that lands just after a turn ended `completed` is marked read with that turn] → accepted; the window is one call, and the Input still reached the agent's inbox, which takes it at the next turn.
- [After an interrupted turn, delivered Inputs are marked read when the next turn of that session completes, assuming the agent's inbox keeps steered messages across an interrupt] → accepted; `session-pool` verifies this against pi-acp and, if the inbox is cleared, replaces the session so `transfer` re-delivers them.
- [Delivered-but-unread Inputs after an interrupted turn are not re-sent to the same session] → by design (brainstorm); they reach the agent through a replacement session, and the port cannot re-send an id to the same session anyway.
- [Per-session serialization is in process only] → the daemon is a single process over one SQLite connection; a second process is out of scope.
- [Global idempotency key namespace] → producers prefix keys with their source; documented on `enqueue`.

## Migration Plan

New tables only, in the new migration module `inputs` (`<YYYYMMDDHHmm>_inputs_create_tables`). Existing databases get them on the next start; rollback is dropping the module's tables, nothing else reads them yet.

## Open Questions

None.
