## Design Summary

Changes and Shapings get their own dialogs, so the user can follow what happened, watch the agents work and step in. The dialog of a change shows its timeline of real steps, its live sessions and its cost. The dialog of a Shaping shows its timeline, findings, thread with the Shaping agent and outcome. A third dialog shows one agent session live.

Scope and acceptance criteria are settled in issue #56. This brainstorm confirmed the design and settled three gaps found in the merged code (see "Gaps found in the merged code").

### Living specs this change builds on

- `change-lifecycle`: Timeline, Pause and Resume, Interrupt, Main session, Derived status.
- `units-and-evidence`: Unit list read, Finish receipt and unit merge, Attempt events.
- `review-findings`: the review rounds and findings of a change.
- `shaping`: Shaping timeline, Findings, Shaping brief, Shaping progress, Shaping derived status.
- `session-pool`: Session list reads, Interrupt and stop, Ensuring a Shaping session, Secrets stay out of logs.
- `inputs`: Input states and the list reads.
- `ui-shell-dialogs`: Two-panel dialog layout, Dialog kinds are registered, Dialog stack, Deep links, Content changed banner, Interactive references.
- `ui-usage`: Cost group.
- `user-journeys`: Journeys cover user scenarios.

### Specified requirements this change alters

- `session-pool`:
  - "Agent session updates over ACP" and "Session list reads": tool calls also carry bounded diffs and output.
  - "Interrupt and stop" and "Input delivery through the pool": an interrupted main session waits for the user before it takes queued Inputs.
- `domain-contracts`: the session update for a tool call carries the diffs and output.
- `ui-shell-dialogs`: a dialog kind can follow live data over the dialog stack's stream without showing "Content changed", and a session chip opens the session dialog.
- `ui-board` "Board row links": a row opens the item's dialog over the board. The old page URLs lead to the same dialog.
- `user-journeys` "Seeding outside the agent": the allowed fixture functions gain the timeline seed.

### What the user sees: the change dialog

```text
(example layout)
per-ip-cap · running            [Pause] [Interrupt] [New session]
✓ Define                              │ Spec delta · Units
✓ Plan                                │ Requests (open first)
● Build                               │ Review
   ✓ U1  implement → review ✓         │ Sessions
✗ Define (2)  back: U3 needs …        │ Origin · Dependencies
┄ Review                  expected    │ Cost
```

- **Rows.** Each real step is one row: the step, its outcome, who acted and when. A phase entered again is a new row with its iteration and the reason. Earlier rows never change place or disappear.
- **Units.** Unit steps nest under the build row they happened in, one line per unit, expandable to one row per step.
- **Expected steps.** The phases still ahead are shown muted below the last real step. A change that is not started shows none, because its workflow is fixed only at Start.
- **Expanding a row** loads its brief (what the actor was given), its report (what it returned) and its documents. A part with no recorded data reads "None".
- **Waiting for the user** is marked on the row it belongs to, with the request as a reference chip. The chip opens the request once `ui-request-frame` (#249) provides that dialog.
- **Related panel.** The groups are, in order: Spec delta, Units, Requests, Review, Sessions, Origin, Dependencies, Cost.
- **Live.** New steps and state changes appear without a reload and without a "Content changed" banner. Expanded rows stay expanded.

### What the user sees: the Shaping dialog

- The same timeline pattern: each investigation, brief, review and request-changes round is a row.
- Findings are shown with their status and evidence, and the outcome links to the changes created or adjusted.
- The thread shows the messages of the Shaping's thread. The user replies in the project chat, which stays the only place to write to an agent.
- The related groups are, in order: Sources, Related issues, Findings, Sessions, Changes.

### What the user sees: the session dialog

- It shows the role, task or unit, agent, model, effort, run time and state of one session.
- Its live activity shows agent messages, tool calls, edited files with their diffs, command output, warnings and permission answers. Older activity loads in pages.
- Its Inputs are listed with their state: queued, delivered, read or acknowledged.
- It is opened from the Sessions group or from a timeline row.

### Actions

| Action | Where | Offered when | Effect |
|---|---|---|---|
| Pause / Resume | change | started, open | No new work is dispatched; running work finishes its step |
| Interrupt | change | the main session's turn is running | Cancels the turn at once, stops the running subagents, and the session waits for the user |
| New session | change | started, open | Replaces the main session; unread Inputs move to the new one |
| New session | Shaping | active, with no live Shaping session | Opens the next session |
| Stop | session of a subagent | pending or live | Closes that session; not a failed attempt |

- A refused action shows its reason and leaves the dialog as it was.
- A Shaping has no Pause or Interrupt.
- There is no message box to a worker: instructions go through the project chat.

### Gaps found in the merged code

They were found by reading the code; the tests of this change reproduce them first.

1. **No diffs are stored.** The session pool keeps only a tool's name and status. The agent already sends the diffs and the output, and they are dropped.
2. **An interrupted session can continue on its own.** When a turn ends, queued Inputs are delivered at once, also when the turn ended by an interrupt. The design (`20-agents.md` › Interrupt) says the session then waits for the user's next message.
3. **The browser runs out of connections.** HTTP/1.1 allows six per host. The board, the waiting badge, notifications (when allowed) and the dialog stack hold four. One stream for the timeline and one per session panel fill the rest, so an Interrupt click could not reach the server.

## Alternatives Considered

### Alternative A: UI only, on the merged code as it is
- **Approach**: Build the dialogs and leave the session pool untouched.
- **Pros**: Smallest change; no migration.
- **Cons**: No diffs, which are in the approved scope. Interrupt may restart by itself.
- **Why not chosen**: It misses the approved scope, and "Interrupt" would not mean what the user expects.

### Alternative B: Session pool work first, as its own change
- **Approach**: Ship the diffs and the interrupt hold in a separate change, then build the UI.
- **Pros**: Smaller pull requests; the pool part is reviewed alone.
- **Cons**: This change waits for another full cycle, and the pool work has no visible consumer until then.
- **Why not chosen**: The user chose one change. The pool work stays separate tasks inside it.

### Alternative C: One live stream per timeline and per session panel
- **Approach**: What the issue text describes.
- **Pros**: Each panel is independent.
- **Cons**: Uses up the browser's connections, as `ui-chat` already experienced with deep dialog stacks.
- **Why not chosen**: Commands could hang behind open streams. The dialog stack already has one stream that covers every open dialog.

## Agreed Approach

Three dialog kinds (`change`, `shaping`, `session`) on the existing two-panel stack. All live updates arrive over the stack's single stream, and each update makes the dialog re-read only what changed (rejecting C). The two session pool gaps are fixed in this change (rejecting A and B), because the dialogs would otherwise show incomplete activity and an Interrupt that does not hold. The user approved this on 2026-12-23.

## Key Decisions

- **Diffs and output are stored bounded.** Content over the limit is cut and marked as cut. The known secrets of the session (MCP values, headers, session token) are removed before storing, as "Secrets stay out of logs" requires.
- **Older activity keeps its rows.** Activity recorded before this change shows without diffs.
- **An interrupted session waits.** It takes queued Inputs again once a new `instruction` or `answer` arrives after the interrupt, and then in their original order. A `signal` or `notice` does not release it. The wait survives a restart. A replacement session does not inherit it.
- **Interrupt is offered only while the main turn runs.** Subagents that run while the main session is idle are stopped one by one.
- **New session for a Shaping is a retry**, so it also works after repeated failures stopped the automatic replacements.
- **Live data uses the dialog stack's stream.** This changes the issue's "one `query.live` per open session panel"; the user approved it.
- **Board rows open the dialog over the board.** The old change and Shaping page URLs lead to the dialog deep link, so existing links keep working. The journey "Row opens the change page" changes with it.
- **Registering `change` makes the chat's change chips and cards clickable**, as `ui-chat` prepared.
- **Unit and review rows depend on later changes in production.** Their records are written once `mcp-tools-change` (#40) and `fix-loop` (#43) are merged. Until then journeys use seeded records.
- **Every user scenario gets one journey**, and the change lists the scenario ↔ journey matrix.

### Out of scope

- The Worker card in the chat and its stop action: `ui-chat-rich-widgets` (#234).
- The request, unit and review dialogs: #249, #53, #54, #55. Their chips become clickable when those kinds are registered.
- Shapings as a reference kind: #232.
- Start, Abandon and priority actions in the change dialog. Start stays on the board.

## Open Questions

None.
