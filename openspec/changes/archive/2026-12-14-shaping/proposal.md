## Why

New work must not become a change directly (D15): an idea, a routed chat
message or an issue first goes through a Shaping that investigates, discusses
and proposes changes for the user to approve. `change-lifecycle` (#21) can
create changes but nothing records how they were shaped, and four wave-9
changes (#39, #44, #51, #53) need the Shaping aggregate to build on. Without it
forge writes, pack pinning and the board's Shaping list have no owner.

## What Changes

- New package `@livespec/shapings` with the Shaping aggregate: open from a
  routed message or issues (sources with versions), related issues, findings
  with evidence, a validated structured brief, the Shaping review request,
  approve, request changes and decline, and a timeline of rounds.
- Every Shaping command is one transaction: it commits whole or leaves
  nothing. Approval creates every proposed change not started, in dependency
  order, with its context package, `shapingId` and final name, amends
  not-started changes, and queues forge effects in the effects outbox, all in
  the approving transaction: labels and one comment on covered and source
  issues, and one new issue for each created change without an issue. Nothing
  is written to the forge before approval.
- Derived status (`queued`, `waiting-for-you`, `investigating`, `discussing`,
  `approved`, `declined`), an app-wide limit on active Shapings from
  `limits.shapingSessions` (extras are `queued`), the workflow pack version
  pinned at open, and a Shaping holder source for the pack lock.
- `listShapings(projectId)` and a per-project Shapings version for the UI,
  in one call with a fixed number of queries.
- `@livespec/changes` gains in-transaction operations (`createInUnit`,
  `appendContextInUnit`, `stagesInUnit`) so the approval can create and amend
  changes in its own transaction.
- Three new domain events: `shaping.activated`, `shaping.declined` and
  `shaping.step-recorded`.
- The composition root migrates the `shapings` set, binds the shapings
  service, adds the Shaping holder source next to the change holder source,
  and wires and starts the effects outbox dispatcher with the Shaping forge
  effect handlers.

## Capabilities

### New Capabilities
- `shaping`: the Shaping aggregate, from sources to approved changes, its
  brief, review, forge effects, status, concurrency limit, pack pin, holder
  source and list reads.

### Modified Capabilities
- `change-lifecycle`: adds change creation, context amendment and stage reads
  that run inside a caller's transaction.
- `domain-contracts`: the domain event catalog gains `shaping.activated`,
  `shaping.declined` and `shaping.step-recorded`.
- `workflow-packs`: the holder source port no longer says the composition root
  binds only the change holder source until `shaping` lands.
- `composition-root`: the app container migrates `shapings`, binds the
  shapings service and the Shaping holder source, and runs the effects outbox
  dispatcher.

## Impact

- New: `packages/shapings` (`@livespec/shapings`, root, `fakes`, `testing`).
- `packages/contracts/src/events/catalog.ts`: three event types.
- `packages/changes`: three exported in-unit operations; the service methods
  reuse them (public API addition to a merged package, approved).
- `apps/web/src/lib/server/composition/`: migrations list, a shapings binding,
  adapters (pack pins, change creator over the changes in-unit functions,
  app limit, forge per project), holder sources, effect dispatcher lifecycle.
- No new third-party dependency; no change to existing tables.
- Unblocks `mcp-tools-shaping` #39, `orchestrator` #44, `ui-board` #51 and
  `ui-review-shaping-define` #53.
