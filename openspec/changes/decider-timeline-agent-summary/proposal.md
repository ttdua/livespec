## Why

An effort re-decision sees the brief, earlier decisions, unit attempts, reviews and Inputs, but nothing about how the agent itself is doing (#228, left out of #184). An agent that fails tool calls for several turns looks like one that works smoothly until a red attempt or a review arrives, so its effort is raised late. The raw messages and tool calls cannot be sent: they are large and may hold tool output and secrets. A short, filtered record per turn gives the decider the signal without them.

## What Changes

**Turn events in the re-decision timeline**
- From: the timeline holds `decided`, `attempt`, `review` and `input` events.
- To: it also holds `turn` events for at most the latest 5 turns: the turn's state, its finished and failed tool calls, and at most 300 characters of what the agent last wrote.
- Reason: show that an agent is stuck, and on what.
- Impact: additive. Turns share the bound of 20 events, so they can displace up to 5 older ones.

**Turns are recorded**
- From: the activity log holds messages and tool calls with no turn boundary.
- To: the session pool stores one small record per turn, which survives a restart.
- Reason: the counts cannot be derived from the log.
- Impact: one new table; nothing is backfilled.

**The agent's text is filtered**
- From: no agent text leaves the pool for the decider.
- To: known secrets, known token formats and fenced code blocks are removed before the text is cut and stored. Tool names, arguments and output are never part of a turn.
- Reason: a decider entry is an external service.
- Impact: #228's criterion "no tool output or secret value reaches the decider request" is narrowed, as the owner agreed, to: no tool call data, no fenced code block and no recognisable secret. Output retold in a sentence, or an unknown secret in an unknown format or cut short, can still pass.

**Notices of `pi-acp` are warnings**
- From: a crash, a lost context or a cancelled dialog arrives as agent text; the pool ignores the marker the dialog notice has.
- To: `pi-acp` marks all three, and the pool reads a marked chunk as a warning.
- Reason: a dialog title can hold a command, and these are not the agent's words.
- Impact: the activity log shows them as warnings. The two new markers need a `pi-acp` release; with an older binary those two fixed texts still count as agent text.

**Session rubric version 6**
- From: the effort and risk instructions do not know `turn` events.
- To: failures and reported trouble may raise the effort. The agent's own text alone never lowers it, and never counts as saying that a part was dropped.
- Reason: self-reports must not weaken the effort or the risk floor.
- Impact: tuning counts only samples of the current version, so its windows restart.

Out of scope: a new trigger, a model-written summary, UI changes, and any change to cut points, the lowering margin, the risk floor or eligibility.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `decider-system-one`: the timeline of an effort request may hold `turn` events; rubric version 6.
- `session-pool`: records the turns of a session, filters the agent's text, and sends the latest turns with an effort request; marked `pi-acp` chunks become warnings.
- `pi-acp`: the crash and lost-context notices carry `_meta.piAcp.warning`.

## Impact

- `packages/contracts`: a new member of `TimelineEvent` and two bounds.
- `packages/decider-system-one`: timeline merge and session rubric.
- `packages/session-pool`: turn records, a migration, the text filter, the effort request context, and a new `knownSecrets` dependency of the pool.
- `crates/pi-acp`: the marker on two notices. Releasing it stays a separate step.
- `packages/telemetry`: exports its existing string scrubbing.
- `apps/web`: composition only. There is no user-facing scenario, so no journey is added.
- No new third-party dependency.
