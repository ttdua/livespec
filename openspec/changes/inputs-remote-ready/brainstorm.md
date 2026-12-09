## Design Summary

**Intent.** `ui-chat` (#52) and `ui-timelines` (#56) render Inputs and routing records as lists and follow them live. Today `@livespec/inputs` (#26) offers only single-id reads (`InputQueue.get`/`history`, `RoutingLog.get`) and publishes only `input.queued`. Under the remote functions rules (`30-platform.md` §1b, "Services"), a service a list renders from needs a scope or batch read, and every state change a screen shows is published on the `EventBus` after commit. This change closes those two gaps. Issue ttdua/livespec#96 settles scope, decisions and acceptance criteria; nothing was open for the brainstorm.

**Goals**
- `InputQueue.list({ sessionId } | { projectId }, { states? })` returns the scope's Inputs with their state, in queue order, in one store query.
- `RoutingLog.list(projectId, messageIds)` returns, in input order, each message's record (redirects and `current` included, equal to `get`), or `undefined` when the message has no record, in at most two store queries.
- New domain events, published after commit: `input.state-changed { inputId, sessionId, state }` for each delivered, read, acknowledged and transferred transition, and `message.routed { messageId, decision, changeId? }` for each routing record and each redirect. Both are added to the closed catalog in `@livespec/contracts`.
- Spans `inputs.list` and `routing.list`.

**Non-goals**: the chat and timeline screens; paging (callers page by message id); the remote functions themselves (owned by the `ui-*` changes).

**Anti-goals**: changing any existing method's behaviour or signature; per-row store queries inside a list read; an event for a transition that did not happen (a repeated acknowledge, a delivery the record step refused); publishing before commit.

**Living requirements touched**
- `inputs`: "Input states", "Delivery to a running session", "Read from session updates", "Acknowledge an instruction", "Unread Inputs move to a replacement session", "Routing records" and "Routing redirects" gain the publish obligation; new requirements add the two list reads. "Enqueue an Input" (`input.queued`) is unchanged.
- `domain-contracts`: "Domain event catalog" grows from 26 to 28 types, with the two new payloads.

## Alternatives Considered

### Alternative A: Loop over the single-id reads inside `list`
- **Approach**: `list` calls `find`/`get` per id.
- **Pros**: no new repository code.
- **Cons**: one query per row, the exact problem §1b forbids; fails the acceptance criteria.
- **Why not chosen**: violates the "one query per table" rule.

### Alternative B: One aggregate `inputs.changed` event per transaction
- **Approach**: publish a single event per commit carrying the changed ids.
- **Pros**: fewer events for batch reads and transfers.
- **Cons**: diverges from the settled payloads; acceptance requires exactly one event per transition.
- **Why not chosen**: contradicts the issue's approved decision.

### Alternative C: Repository batch reads and per-transition outbox events (chosen)
- **Approach**: add a by-project Input query and batched routing reads (records, then redirects, by `message_id in (…)`); record one event per transition through the unit of work in the same transaction as the change, publish after commit.
- **Pros**: fixed query count; events cannot exist without their committed change; follows the existing `enqueue` pattern.
- **Cons**: a transfer or turn completion of N Inputs publishes N events.
- **Why not chosen**: n/a (chosen).

## Agreed Approach

Alternative C, as settled in the issue. It reuses `InputRepository.listBySession` and the existing outbox + `publishAfterCommit` path, and adds no dependency.

## Key Decisions

- (issue) Payloads and event names as listed under Goals; existing methods unchanged.
- (my call) `state` in `input.state-changed` names the transition (`delivered`, `read`, `acknowledged`, `transferred`), and `sessionId` is the session the transition concerns (the replacement session for a transfer), matching the Input's history.
- (my call) `message.routed` carries the routing in force after the write: the original decision for a record, the redirect's decision for a redirect; `changeId` only for `attach`.
- (my call) `states` omitted means every state; an empty `states` list returns nothing without a store query, as `listBySession` does today. `RoutingLog.list` with no message ids runs no query.
- (my call) Events from delivery, read recording and transfer are published after the session chain step ends, so a handler that triggers delivery on the same session cannot deadlock the chain.

## Open Questions

None.
