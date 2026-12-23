## Design Summary

**Intent.** An effort re-decision (#184) sees decisions, unit attempts, reviews and Inputs, but nothing about how the agent itself is doing. An agent that fails tool calls for several turns looks the same as one that works smoothly until a red attempt or a review arrives. This change shows the decider how the agent's recent turns went, in numbers only.

**What the decider sees.** One new timeline event type, `turn`: how the turn stands (running, completed, interrupted or failed), how many tool calls finished in it, and how many of those failed.

```text
10:20  attempt  round 1, red
10:31  turn     completed, 14 tool calls, 9 failed
10:40  turn     running, 6 tool calls, 6 failed
```

**Bounds.** At most the latest 5 turns, the running one included. A turn with no finished tool call is left out and does not count. Turns share the timeline bound of 20 events; the creation decision is always kept.

**What is never sent.** Anything but these numbers and the state: no text the agent wrote, no tool name, title, argument, path or output, no warning or permission text.

**Goals**

- A main session whose last turns failed tool calls repeatedly shows that in its next re-decision, also after a restart.
- No tool output or secret value reaches the request through a turn, and tests prove it. This is issue #228's criterion as written.

**Non-goals**

- No text from the agent, so the decider does not learn why it is stuck. It still sees the Inputs and the trigger texts.
- No new trigger, and no change to the rubric, cut points, lowering margin, risk floor, eligibility, UI or activity log.
- No turns from earlier generations of a session or from subagents.

**Existing requirements this change alters**

- decider-system-one *Request context*: the `turn` event type.
- session-pool *Effort request events* and *Failed work context read*: sending the turns. New requirements cover recording them.

## Alternatives Considered

### Alternative A: Counts and a filtered excerpt of the agent's text
- **Approach**: the counts plus up to 300 characters of the agent's last message.
- **Pros**: also shows what the agent says it is stuck on.
- **Cons**: free text needs filters for secrets, tokens and code blocks, and exact message boundaries.
- **Why not chosen**: chosen and built first, then dropped by the owner on 2026-12-23. Each review found another way for text to leak; the last one needed a change to the public `SessionUpdate` contract. It also needed the issue's criterion narrowed.

### Alternative B: Counts only
- **Approach**: as described above.
- **Pros**: nothing to filter, meets both acceptance criteria as written, small.
- **Cons**: does not say why the agent is stuck, and does not show an agent that goes in circles while its tool calls succeed.

### Alternative C: Summary by a cheap model
- **Approach**: a model condenses the recent activity.
- **Cons**: cost, delay, a new failure mode, and the raw messages go to that model.
- **Why not chosen**: moves the exposure instead of removing it.

## Agreed Approach

Alternative B, chosen by the owner.

## Key Decisions

- Turn counts are stored, which needs a database migration, because the activity log has no turn boundaries and the counts must survive a restart. Nothing is backfilled.
- Shaping sessions send turns too. A turn cut off by a restart counts as interrupted.
- The rubric stays at version 5. Its effort focus already lets failures in the timeline raise the effort, and the field names explain themselves, so tuning data does not start again. To confirm at this gate.

## Open Questions

None blocking. If data shows that counts are not enough, a separate change can let the agent report a status line through a tool instead of reading its messages.
