## Why

`dispatch_subagent` (#39) starts a scout for a Shaping, but the scout has no tool to record what it finds or to close its survey, and nothing brings its result back to the session that dispatched it. The scout's work stays in its own session activity and the parent waits forever. Closing this loop now unblocks `mcp-tools-change` (#40), which reuses the scout tools for the change main agent.

## What Changes

- New package `@livespec/scouts` owning the **survey**: one per dispatched scout, keyed by the scout's task id, with its subject (Shaping or change), the dispatching session, the task, the recorded scout findings and, once closed, the result. A survey is `open`, `submitted` or `abandoned`.
- New scout tools in `@livespec/mcp` for role `scout`: `record_scout_findings` (1 to 50 findings, each with text, files and evidence, answered per item) and `submit_scout_result` (summary and open points, no outcome). Findings after the survey closes and a second submit are refused. Other roles cannot call them.
- Delivery: closing a survey (submit, or the scout ending without a successor) enqueues, through the outbox, one `signal` Input for the dispatching session or its successor, with the summary and a reference to the findings. The Input is idempotent per survey and survives a restart. A submit also closes the scout's session.
- Restart: a resumed scout or a successor session keeps its survey `open` with its findings, and can still submit.
- Survey contents become readable through `read_item` (reference kind `session`, id of the survey) and through the service's list reads, for the parent and later the timelines (#56).

**Scout dispatch tool**
- From: `dispatch_subagent` opens a scout session and enqueues its task.
- To: it also opens the scout's survey with the calling session as the dispatching session, before the task is enqueued.
- Reason: the result must find its way back to the dispatcher.
- Impact: non-breaking; the tool's arguments and answers are unchanged.

**Resume of a starting session**
- From: a session that was `starting` at restart is failed, then opened again.
- To: its successor is stored first, then the session is failed.
- Reason: a listener of `session.ended` must be able to tell that the work continues in a successor.
- Impact: non-breaking; same end state, different order.

**Domain event catalog**
- From: 48 event types.
- To: 49, adding `scouts.changed` (`surveyId`, `version`).
- Reason: index the survey for `read_item` and wake the effects dispatcher, as `reviews.changed` does.
- Impact: non-breaking; exhaustive switches gain one case.

Not in scope: implementer, reviewer and verifier tools (#40), showing findings in the UI (#56), and a cap on open scouts (owner decision: none).

## Capabilities

### New Capabilities
- `scout-results`: surveys of dispatched scouts, the scout tools `record_scout_findings` and `submit_scout_result`, result delivery to the dispatching session, and the app wiring.

### Modified Capabilities
- `mcp-tools-shaping`: *Scout dispatch tool* also opens the survey with the dispatching session.
- `mcp-server`: *MCP package* lists the scout tools, their port and fake.
- `role-prompts`: *Prompts package* exports the data block renderer.
- `composition-root`: *Composition root* adds the `scouts` migrations, the survey item source, the scouts effect handlers and the wake on `scouts.changed`.
- `session-pool`: *Resume after restart* stores the successor of a `starting` session before failing it.
- `domain-contracts`: *Domain event catalog* adds `scouts.changed`.

## Impact

- New package `packages/scouts` (domain, store with migration module `scouts`, service, effect handlers, item source, fakes).
- `packages/mcp`: scout tools and their ports; `ScoutStart` unchanged, the adapter opens the survey.
- `packages/session-pool/src/server/recovery.ts`: order in `failAndReopen`.
- `packages/contracts/src/events/catalog.ts`: one event.
- `packages/prompts`: export the data block renderer for the result Input.
- `apps/web/src/lib/server/composition`: migrations, service binding, scout tools, effects handlers, `session.ended` subscription, start reconcile, item source.
- `mcp-tools-change` #40 builds on this change and no longer owns the scout tools.
