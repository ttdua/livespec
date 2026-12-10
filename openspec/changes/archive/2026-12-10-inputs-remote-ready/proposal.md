## Why

`ui-chat` and `ui-timelines` render Inputs and routing records as lists and follow them live. `@livespec/inputs` offers only single-id reads, so a screen would call once per row, and it publishes only `input.queued`, so delivery, read, acknowledgement, transfer and routing are invisible to a live query. The remote functions rules (`30-platform.md` §1b) require a scope or batch read for listed data and an event after commit for every state change a screen shows. Closing both gaps now unblocks `ui-chat` (#52) and `ui-timelines` (#56).

## What Changes

- `InputQueue.list({ sessionId } | { projectId }, { states? })`: the scope's Inputs with their state, in queue order, in one store query.
- `RoutingLog.list(projectId, messageIds)`: in input order, each message's record (redirects and `current` included, equal to `get`) or `undefined`, in at most two store queries.
- Spans `inputs.list` and `routing.list`.
- Existing methods keep their signatures and results.

**Input state events**
- From: only `input.queued` is published.
- To: each `delivered`, `read`, `acknowledged` and `transferred` transition also publishes one `input.state-changed { inputId, sessionId, state }` after commit.
- Reason: live screens follow delivery without polling.
- Impact: non-breaking; new events on the bus.

**Routing events**
- From: recording or redirecting a routing publishes nothing.
- To: each record and each redirect publishes one `message.routed { messageId, decision, changeId? }` after commit, carrying the routing in force after the write.
- Reason: the chat shows where each message went and follows redirects live.
- Impact: non-breaking.

**Domain event catalog**
- From: a closed catalog of 26 types.
- To: 28 types, adding `input.state-changed` and `message.routed`.
- Reason: every published domain event is in the catalog.
- Impact: non-breaking; exhaustive switches over `DomainEvent["type"]` must handle the new types.

Out of scope: the chat and timeline screens and their remote functions; paging.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `inputs`: adds the two list reads; Input transitions, routing records and redirects publish events after commit.
- `domain-contracts`: the domain event catalog adds `input.state-changed` and `message.routed`.

## Impact

- `packages/contracts`: `EventPayloads`, `EVENT_TYPES` and the catalog test.
- `packages/inputs`: `InputQueue`, `RoutingLog`, the delivery, read-tracking, acknowledge and transfer services; `InputRepository` gains a by-project list and `RoutingRepository` a batch read; `markRead` and `transfer` also return each Input's project.
- No migration, no new dependency, no composition change (services keep their constructors).
