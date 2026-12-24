## Why

An effort re-decision sees the brief, earlier decisions, unit attempts, reviews and Inputs, but nothing about how the agent itself is doing (#228, left out of #184). An agent that fails tool calls for several turns looks like one that works smoothly until a red attempt or a review arrives, so its effort is raised late. Counting each turn's tool calls and failures gives the decider that signal without sending any text of the agent or its tools.

## What Changes

**Turn events in the re-decision timeline**
- From: the timeline holds `decided`, `attempt`, `review` and `input` events.
- To: it also holds `turn` events for at most the latest 5 turns: the turn's state and its finished and failed tool calls.
- Reason: show that an agent is stuck.
- Impact: additive. Turns share the bound of 20 events, so they can displace up to 5 older ones.

**Turns are recorded**
- From: the activity log holds messages and tool calls with no turn boundary.
- To: the session pool stores one small record per turn, which survives a restart.
- Reason: the counts cannot be derived from the log.
- Impact: one new table; nothing is backfilled.

Out of scope: any text the agent wrote, a new trigger, a model-written summary, UI changes, and any change to the rubric, cut points, the lowering margin, the risk floor or eligibility.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `decider-system-one`: the timeline of an effort request may hold `turn` events.
- `session-pool`: records the turns of a session and sends the latest ones with an effort request.

## Impact

- `packages/contracts`: a new member of `TimelineEvent` and one bound.
- `packages/session-pool`: turn records, a migration and the effort request context.
- `packages/decider-system-one`: tests only.
- No new dependency, composition or UI change. There is no user-facing scenario, so no journey is added.
