## Context

- `session-pool/src/server/effort-context.ts` (`effortContextOf`) gathers the caller events of an effort request, each read guarded by a shared 2 second timeout. `decider-system-one/src/domain/timeline.ts` (`mergeTimeline`) merges them with the `decided` events and applies the bound of 20.
- `session-pool/src/server/updates.ts` (`apply`) handles every `SessionUpdate` on the session's serial chain. A finished tool call and the end of a turn call `onStepBoundary`, which may ask the decider.
- `session_activity` rows have no turn, and `LiveSession.turn` restarts at 0.
- A `tool-call` update's `name` is the ACP title, which for `pi-acp` is the whole shell command.

## Goals / Non-Goals

See brainstorm.md.

## Decisions

### D1. One new `TimelineEvent` member
`TimelineEvent` (`@livespec/contracts`, public) gains `turn` with `state`, `toolCalls` and `failedToolCalls`. `TIMELINE_MAX_TURNS` (5) sits next to the existing bounds and is applied by the pool. The member has no text field, so the type itself keeps agent and tool text out.

### D2. Turns are their own record
A new table `session_turns` holds one row per session and turn number. Pure functions in `domain/turn.ts` make every change an update brings; the repository saves and reads, and sets `interrupted` on leftover turns (D5).
- Rejected: a turn column on `session_activity`. The counts would be parsed from `"<title> failed"` strings.
- Rejected: memory only. A restart would lose the turns.

### D3. Recorded first, on the serial chain
`apply` calls `recordTurn` (`server/turn-log.ts`) before anything else, so a failure is visible to the decision it leads to. Recording is best effort: an error is logged with its name and the session goes on. The current turn is kept on `LiveSession`, so a later save repairs a failed one. Only a turn start, a finished tool call and a turn end cost a small upsert.

### D4. `at` is the instant of the last recorded change
Using the start would sort a long running turn before the events that happened during it, and the bound of 20 could drop the turn that matters most.

### D5. Leftover running turns become `interrupted`
Recovery marks a turn left `running` before the resumed session is watched, and keeps its instant. Saving a running turn does the same to every other running turn of the session, in the same transaction.

### D6. Rubric version 5 stays
Its effort focus says to "let failures and findings in the timeline raise" the effort, which covers failed tool calls. A new version would restart the tuning windows for no new instruction.

## Risks / Trade-offs

- [The decider reads `turn` counts without an explanation in the rubric] → the field names say what they are; add a sentence and raise the version if answers ignore them.
- [Some failures are normal, such as a test run that must fail first] → the counts are evidence, not a rule; the level still comes from the score.
- [An agent going in circles with successful calls stays invisible] → accepted by the owner.
- [Five turns can displace older events] → the creation decision is always kept.

## Migration Plan

One additive migration creates `session_turns`. Existing sessions have no turns until their next one. As for every migration, an older build refuses a data directory that has it, so a rollback needs the data directory from before the upgrade.

## Open Questions

None.
