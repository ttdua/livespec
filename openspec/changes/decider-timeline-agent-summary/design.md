## Context

- `session-pool/src/server/effort-context.ts` (`effortContextOf`) gathers the caller events of an effort request. Each read is guarded by a shared 2 second timeout. `decider-system-one/src/domain/timeline.ts` (`mergeTimeline`) merges them with the `decided` events and applies the bound of 20.
- `session-pool/src/server/updates.ts` (`apply`) handles every `SessionUpdate` on the session's serial chain. A tool call that completes or fails, and the end of a turn, call `onStepBoundary`, which may ask the decider.
- `session_activity` rows have no turn. `LiveSession.turn` counts turns in memory and restarts at 0.
- A `tool-call` update's `name` is the ACP title. For `pi-acp` that is the whole shell command or the path (`crates/pi-acp/src/translator.rs`, `tool_title`).
- An `effort` activity row can be written while a message streams, which splits the message into two rows.
- Secrets are known in two places: the composition root (`knownSecretsOf`: forge tokens and the DSN) and `assemble`, which resolves the session's MCP environment and header values and issues its token.

## Goals / Non-Goals

**Goals:** see brainstorm.md. In short: `turn` events that survive a restart, text filtered before it is stored, and a rubric that treats that text as a self-report.

**Non-Goals:** no change to the activity log except that marked notices show as warnings (D7), none to when a decision is asked, or to how a score becomes a level.

## Decisions

### D1. One new `TimelineEvent` member
`TimelineEvent` (`@livespec/contracts`, public) gains `turn` with `state`, `toolCalls`, `failedToolCalls` and an optional `text`. The bounds `TIMELINE_MAX_TURNS` (5) and `TIMELINE_REPORT_MAX_CHARS` (300) sit next to the existing ones. The pool applies both. `mergeTimeline` cuts the text again, as it does for Inputs, because the decider must not trust a caller's bound; it does not count turns.

### D2. Turns are their own record
A new table `session_turns` holds one row per session and turn number. The pure functions of `domain/turn.ts` make every change to a turn; the repository only saves and reads.
- Rejected: a turn column on `session_activity`. The counts would then be computed from `"<title> failed"` strings, and the split messages described above would still need repair.
- Rejected: memory only. A restart would lose the turns, against the agreed goal.

### D3. Recorded first, on the serial chain
`apply` calls `recordTurn` (`server/turn-log.ts`) before anything else. The turn is therefore stored before the step boundary that may ask the decider, so a failure is visible to the decision it leads to. Recording is best effort: an error is logged with its name and the session goes on. The current turn is kept on `LiveSession`, so a later save repairs a failed one.

A finished tool call costs one small upsert. A message chunk costs none.

### D4. Only complete messages, collected in memory
`LiveSession.openTurn` holds the running turn, the open message, whether that message is broken, and whether a fence was left open. A message is complete when the agent starts its next tool call or its turn ends as `completed`.
- A message cut off by an interruption, a failure or a restart is dropped. It could end in half a secret, which no filter recognises. The report of an earlier complete message stays.
- When the adapter reports a token limit, the turn also ends as `completed`; the adapter only emits a `warning` just before (`acp/turns.ts`). So any warning that arrives while a message is open marks it broken, and it and its later chunks are dropped until the next tool call or turn. An unrelated warning then costs one report, never a leak, and the port needs no new field.
- Completed and failed tool calls do not end a message, since a call running in parallel may finish while the agent writes.
- Rejected: reading the last `message` row, because of the split rows.

### D5. Filter when the message is complete, then store
`agentReport(message, filter)` (`domain/agent-report.ts`, pure) runs in this order:

1. replace known secrets and remove a part of one, from 4 characters up, at either edge of the message (`withoutSecrets`);
2. remove fenced code blocks;
3. mask known token formats (`filter.scrub`);
4. collapse whitespace and trim;
5. cut to 300 characters.

`server/turn-log.ts` passes telemetry's string patterns, exported as `scrubText`, because the domain of the pool may import only `@livespec/contracts` (`tests/repo/session-pool-guard.test.ts`).

All ranges of known secrets are found on the unchanged message and replaced together. Replacing one value after another, as `maskSecrets` of `@livespec/mcp-library` does, breaks a longer or overlapping secret into pieces that are no longer recognised (found during apply). For the same reason the words that hold a token format, alone like a GitHub token or as the value after `Bearer`, are found on the unchanged message and replaced in the same pass: a variable set to `1` or `er` would otherwise split the token or its keyword before step 3 sees it. They are replaced by position, so an ordinary word after "token" is not masked elsewhere. Secrets are matched without surrounding whitespace, since values read from files end in a newline.

Known secrets come first so that one spanning lines or a fence is still whole. Token formats come after the fences: the pattern for `token <value>` also matches across a line break, so on "Invalid token" followed by a fence it would swallow the opening fence and expose the block. The cut comes last so that it cannot split a secret.

Filtering at write time uses the secrets the session had when the agent wrote the text. After a restart the session token is new and an MCP value may have changed, so filtering at read time would miss the old ones. It also means the table never holds unfiltered text.

A fence that starts its line closes only on a line with the same text before the run and nothing after it. Any other line that holds such a run, like a quoted or indented fence inside the block or the opening of a nested one, makes the block unclosable, and so does a run in the middle of a line. Reading any of these as an ordinary fence would shift every later pair by one and expose the content of the next block. Anything unclear is removed up to the end of the message.

A block still open when a message ends silences the rest of the turn. The next message may continue that block or start a new one after a forgotten fence, and the two look the same; guessing wrong would expose content. So doubt loses text instead of leaking it.

The edge rule covers cuts nobody reports: `pi-acp` answers `end_turn` for everything except a cancel, and a parallel tool call can start in the middle of a message. Below 4 characters a match is most likely chance: a random token would otherwise eat the first letter of ordinary reports.

### D6. Where the secrets come from
- `sessionSecrets(mcpServers)` lists every environment and header value of the assembled servers. A header value is also listed without its scheme, so the token of `Bearer <token>` is found on its own. The `livespec` server's header holds the session token.
- `assemble` returns them, and `watchSession` keeps them on `LiveSession`, in memory only.
- `SessionPoolDeps.knownSecrets()` gives the app-wide ones. The composition root passes the function it already gives the verify runner.

Values are masked whatever their length. A variable set to `1` then masks every `1` of a report, which costs readability. It hides nothing from the later steps, because D5 finds all secrets and token words on the unchanged message.

### D7. Notices of `pi-acp` are not the agent's words
`pi-acp` writes three texts itself as `agent_message_chunk`: a cancelled dialog (already marked `_meta.piAcp.warning`), a crash and a lost context (unmarked). It now marks all three through one helper, and the pool's decoder turns any chunk with a text marker into a `warning`. That is what they are, and the warning rule of D4 then drops a message the crash cut off.
- Rejected: advertising `session.notices`. The crash and context notices do not use it, and it changes the protocol surface for one text.
- Rejected: matching the notice texts in the pool. It breaks silently when a text changes.

### D8. `at` is the instant of the last recorded change
For an ended turn that is its end. For a running one it is the latest finished tool call or complete message. Using the start would sort a long running turn before the events that happened during it, and the bound of 20 could drop the turn that matters most.

### D9. Leftover running turns become `interrupted`
Recovery marks a turn left `running` as `interrupted` before the resumed session is watched, and keeps its instant. Saving a running turn does the same to every other running turn of the session, in the same transaction, so a session has at most one.

### D10. Rubric version 6
Two sentences are added: one to the effort focus, one to the limits both risk questions share. Without the second, an agent writing "I dropped the auth part" would match the existing rule about dropped parts and lower a risk answer. Levels, anchors, the threshold and the other instructions stay as in version 5.

## Risks / Trade-offs

- [Tool output retold in prose, in inline code or in an indented block passes the filter] → accepted by the owner; at most 300 characters per turn reach the entry.
- [The rubric rule on self-reports is an instruction, not a check] → signals and risk answers still set the floor in code; revisit if tuning shows lowered efforts after optimistic reports.
- [The token pattern also hits prose: "token limit" becomes "[Filtered]"] → harmless loss; the patterns are shared with telemetry and its test vectors, so they are not changed here.
- [An inline triple backtick or a forgotten closing fence silences the rest of the turn] → a shorter or missing report, never a leak; the counts are unaffected.
- [A known secret that holds a run of backticks or tildes, or ends where one starts, can change the fences around it] → contrived; accepted.
- [A tool call that starts between the backticks of one fence hides that fence from the filter] → very unlikely; accepted.
- [An agent that reports a call only once finished never ends its message by a tool call] → its messages of one turn are read as one, and the excerpt shows the first; the counts are unaffected.
- [`pi-acp` ends a turn cut by a token limit like a normal one, so the start of an unknown token, such as `ghp_` and ten characters, can end a report] → known secrets are covered by the edge rule; reporting the real stop reason is a separate change to `pi-acp`.
- [A forge token livespec has not read yet, in a format the patterns do not know, is not masked] → part of the accepted limit on unknown secrets.
- [An older `pi-acp` sends the crash and context notices unmarked] → both are fixed texts without session data; release `pi-acp` after the merge.
- [Five turns can displace older events] → the creation decision is always kept.
- [Tuning windows restart with version 6] → same as every earlier version; no release exists.

## Migration Plan

One additive migration creates `session_turns`. Existing sessions have no turns until their next one. The new markers are extra `_meta` fields, so either side can be deployed first. After a code rollback the table is unused and harmless.

## Open Questions

None.
