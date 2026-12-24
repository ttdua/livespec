## Why

A change and a Shaping have no screen: their board rows lead to placeholders. The user cannot see what happened, watch an agent work, or stop it. The facts exist (timelines, receipts, reviews, requests, sessions), but nothing shows them together. This change adds the change, Shaping and session dialogs with live timelines and the actions Pause, Interrupt, Stop and New session. It also fixes the session pool gaps that would make those dialogs misleading: diffs are dropped, an interrupted session can continue by itself, and an Input stored only in the queue never reaches its session.

## What Changes

- New dialog kinds `change`, `shaping` and `session`, opened from the board, the chat, reference chips and other dialogs.
- A timeline per change and Shaping: every step is a new row, unit steps nest under their build row, expected phases are muted, and every row expands to its brief, report and documents.
- A live session dialog with messages, tool calls, diffs, output and Inputs.
- Actions: Pause, Resume, Interrupt, New session (change and Shaping) and Stop (subagent).
- `ui-usage`'s Cost group in the change dialog.
- Dev fixture `seedTimeline`, and one journey per user scenario.

**Tool call activity**
- From: a tool call is stored as its name and status.
- To: it also stores its diffs and output, bounded, with the session's known secrets removed.
- Reason: watching a worker includes the files it edits.
- Impact: non-breaking; additive optional fields and one migration.

**Activity text**
- From: agent messages, tool names and permission titles are stored as sent.
- To: the session's known secrets are removed from every activity row.
- Reason: the session dialog shows them.
- Impact: non-breaking.

**Interrupt**
- From: Inputs queued when the turn is interrupted are delivered at once, so the session continues.
- To: the interrupted main session waits for a new `instruction` or `answer`, also after a restart.
- Reason: `20-agents.md` › Interrupt.
- Impact: changes the behaviour after an interrupt.

**Inputs stored through the queue only**
- From: an Input stored through the Input queue (a chat message sent to a change, a scout result) stays queued until something else wakes its session.
- To: the pool schedules its delivery when it is stored.
- Reason: found while confirming the interrupt gap. Without it the user's next chat message would never end the wait.
- Impact: fixes delivery for every producer that uses the queue directly.

**Board row links**
- From: a row opens a page with a placeholder.
- To: a row opens the item's dialog over the board; the old page URLs lead to that dialog.
- Impact: existing links keep working.

## Capabilities

### New Capabilities
- `ui-timelines`: the change, Shaping and session dialogs: timelines, row details, live activity, actions, their remote functions and request budget.

### Modified Capabilities
- `session-pool`: tool call diffs and output; the wait after an interrupt; delivery of Inputs stored through the queue; session reads and state events the dialogs need.
- `domain-contracts`: the tool-call update carries diffs and output; new event `session.state-changed`; `shaping.step-recorded` gains the step `progress`.
- `inputs`: a delivery can be stopped between two Inputs; a caller's write is stored with an Input.
- `shaping`: recording progress publishes an event, so it shows live.
- `requests`: request rows carry their origin and answer.
- `orchestrator`: the chat list can be read for one thread.
- `ui-shell-dialogs`: dialog kinds that follow live data without the "Content changed" banner; related rows without a dialog are not clickable.
- `ui-board`: rows open dialogs.
- `user-journeys`: the seed allowlist gains `seedTimeline`.
- `test-determinism`: a readiness check that runs before the page has hydrated is refused.
- `composition-root`: the timelines service, its item sources and the scripted agent seam of the dev fixtures.

## Impact

- **Code:** `packages/contracts`, `packages/session-pool`, `packages/inputs`, `packages/requests`, `packages/shapings`, `packages/orchestrator`, `packages/usage` (event switch), `apps/web` (new `features/timelines`; `dialogs`, `board`, `references`, `dev-fixture`, composition), `tests/`.
- **Database:** one migration of the `sessions` module: `session_activity.summary`, `session_activity.detail` and `sessions.hold_after`, all nullable.
- **APIs:** additive only: `SessionPool.session`, activity reads backwards and by row, a result for `ShapingSessions.ensure`, `RequestRow` fields, a `thread` option of `listMessages`, optional `proceed` and `inUnit` options of the Input delivery and queue, one event type.
- **Dependencies:** none added.
- **Depends in production on:** `mcp-tools-change` (#40) and `fix-loop` (#43) for unit and review records; #249, #53, #54 and #55 for the request, unit and review dialogs.
