## Design Summary

**Intent.** An effort re-decision (#184) sees decisions, unit attempts, reviews and Inputs, but nothing about how the agent itself is doing. An agent that fails tool calls for several turns looks the same as one that works smoothly until a red attempt or a review arrives. This change adds a short, bounded view of the agent's recent turns, so the decider can raise the effort while the agent is stuck. It is a proposed reading of issue #228's goal; the owner accepted it with the approach.

**What the decider sees.** One new timeline event type, `turn`, for each recent turn of the session:

- how the turn stands: running, completed, interrupted or failed;
- how many tool calls finished in it, and how many of those failed;
- an excerpt of the last thing the agent wrote in it, when it wrote anything.

Example, as read by the decider:

```text
10:20  attempt  round 1, red
10:31  turn     completed, 14 tool calls, 9 failed, "Still cannot get the migration test to pass."
10:40  turn     running, 6 tool calls, 6 failed, "Trying a different table order."
```

**Bounds**

- At most the latest 5 turns, the running one included. A turn with no finished tool call and no message is left out and does not count.
- The excerpt has at most 300 characters, taken from the start of the message after filtering.
- The timeline bound of 20 events is unchanged. Turns share it, so in a long session they can displace up to 5 older events; the creation decision is always kept.
- The existing `truncated` flag is also set when older turns were left out or an excerpt was cut.

**What is never sent**

- Tool names, titles, arguments, paths and output. A tool title can be the full shell command, so only counts are sent.
- Permission and warning texts, including the notices `pi-acp` writes itself, such as the title of a cancelled dialog.
- Fenced code blocks in the agent's message, including one left open.
- Secret values livespec knows: the session's MCP variable and header values, its session token, forge tokens and the telemetry DSN.
- Text that matches a known token format, such as GitHub tokens and `Bearer` values.

Filtering happens before cutting, so a secret cannot survive as a half.

**Accepted limit.** The excerpt is free text. If the agent retells tool output in a sentence, or writes a secret livespec does not know in an unknown format or cut short, it can reach the decider entry. The issue's criterion "No tool output or secret value reaches the decider request" is therefore narrowed to: no tool call data, no fenced code block and no recognisable secret reaches the request. The owner accepted this narrowing.

**The agent's word is evidence of trouble, not of safety.** The rubric says that `turn` excerpts are the agent's own report. Failures and trouble in them may raise the effort. An excerpt alone never justifies lowering it, and never counts as saying that part of the work was dropped, so it cannot remove a risk answer. This is an instruction to the decider, not a check in code.

**Goals**

- A main session whose last turns failed tool calls repeatedly shows that in its next re-decision.
- This still holds after livespec restarts.
- Tests prove that each item of "What is never sent" is absent from the request.

**Non-goals**

- No new trigger: failing turns do not cause a re-decision, they only inform the next one.
- No change to cut points, the lowering margin, the risk floor or eligibility.
- No UI change. The activity log changes in one way: notices `pi-acp` writes itself show as warnings instead of as agent messages.
- No turns from earlier generations of a session or from subagents.

**Anti-goals**

- Excerpts are never stored on a decision record or written to a log or span.
- A failed or slow read of the turns never blocks the decision.

**Existing requirements this change alters**

- decider-system-one *Request context*: adds the `turn` event type and its bounds.
- decider-system-one *Session rubric*, *Session rubric levels*, *Rubric version* and *Risk questions*: version 6.
- session-pool *Effort request events*: sends `turn` events for change and Shaping sessions.
- session-pool *Failed work context read*: covers the read of the turns.
- session-pool *Agent session updates over ACP*: notices marked by `pi-acp` become warnings.
- session-pool gains requirements for recording turns and for filtering excerpts.
- pi-acp *Crash recovery*: its crash and lost-context notices carry the marker its dialog notice already has.

## Alternatives Considered

### Alternative A: Counts and a filtered excerpt per turn
- **Approach**: as described above.
- **Pros**: shows both that the agent is stuck and what it says about it; no extra model call.
- **Cons**: free text cannot be proven free of retold output; needs filtering rules.
- **Why chosen**: the only option that meets the goal without sending raw messages to another model.

### Alternative B: Counts only
- **Approach**: the same event without the excerpt.
- **Pros**: provably free of tool output and secrets; the smallest change.
- **Cons**: the decider sees repeated failures but not what the agent is trying.
- **Why not chosen**: meets the issue's goal only in part.

### Alternative C: Summary by a cheap model
- **Approach**: a model condenses the recent activity into one text.
- **Pros**: reads best; can condense many turns.
- **Cons**: adds cost, delay and a failure mode to each re-decision, and sends the raw messages to that model.
- **Why not chosen**: moves the exposure instead of removing it.

## Agreed Approach

Alternative A, chosen by the owner, with the narrowed acceptance criterion.

## Key Decisions

Agreed with the owner:

- Counts plus a filtered excerpt of at most 300 characters, for at most 5 turns including the running one.
- Turn counts are stored, which needs a database migration, because the activity log has no turn boundaries and the counts must survive a restart.
- Rubric version 6. Tuning compares decisions of one version, so its data starts again.
- The narrowed acceptance criterion.

Proposed here, to confirm at this gate:

- The excerpt is the start of the message, not its end.
- Shaping sessions send turns too, since their effort is re-decided the same way.
- A turn cut off by a restart counts as interrupted.
- Sessions that ran before the migration have no turns until their next one; nothing is backfilled.

Added after the first approval, found by the spec review:

- `pi-acp` sends its own notices as agent text, and a dialog title can hold a full command. They must be told apart from the agent's words, which adds the `pi-acp` capability to this change.
- `pi-acp` reports every ending except a cancel as a normal end, so a message cut by a token limit cannot always be recognised. Part of a known secret at the edge of a message is therefore removed too.

## Open Questions

None blocking. The bounds of 5 turns and 300 characters are not backed by data yet; revisit them with the other timeline bounds once tuning has data.
