## Design Summary

The project board replaces the two placeholder views of the project shell (`Shapings` and `Changes`, today `ViewPlaceholder`) with two live lists that share one row layout. It is the user's answer to "what is going on in this project, and what waits for me?" (GitHub issue ttdua/livespec#51; design: `10-user-and-web-ui.md` › Project board, `20-agents.md` › Shaping list and page).

**Changes list**

- Not a kanban: one list grouped by phase, with no drag and drop. A phase moves only through its gate or checks, so the board offers no way to move a change.
- Group order:
  1. **Not started**: changes that are created and not started. They have no phase yet. Start lives here.
  2. One group per phase of the flow, in the pinned flow's order (for the bundled `agent-skills` pack: define, plan, build, review, ship). Shaping is not a change phase; Shapings have their own list. An empty group is hidden.
  3. **Closed**: every closed change, folded by default. Inside the group each row shows its outcome so the two are told apart at a glance: **Shipped** (merged) or **Abandoned**. Ordering inside the group stays the same.
- **No Fixes group.** A fix is a change without a spec delta, not a separate kind (living spec `change-lifecycle` › "One change type", "Spec phase without a spec delta"). It moves through the same phases as any other change and lands in Closed (as Shipped) when it is completed. This departs from the issue text ("Fixes and Closed folded") by the user's decision in this brainstorm.
- Row: a dot when something waits for the user, the change name, its linked issues, one status line listing every reason (what waits for the user, running workers, external waits, blockers, paused), and the time since the change last changed. A click opens the change page.
- Within a group, rows waiting for the user come first, then the most recently updated.
- Actions on the row: **Start** on a change whose status is `ready`; **Pause** on a started, open change that is not paused. Resume and other lifecycle actions belong to the change page, not the board. A paused row shows the `paused` reason. "Init specs" stays in the project settings (`ui-settings-library`).

**Shapings list**

- Grouped by derived Shaping status, in order: `waiting-for-you`, `investigating`, `discussing`, `queued`, then `approved` and `declined`, both folded.
- Same row layout: the dot, the title, its sources (issues, PRs, chat), one status line, and the time since the last update. A Shaping has no Start and no priority (`20-agents.md`).
- Within a group the same ordering applies: rows waiting for the user first, then the most recently updated.

**Live behaviour**

- Rows update live while the board is open: a status, phase, new row or new waiting item appears without a reload.
- "Waiting for you" counts both changes and Shapings.

**Living specs involved**

- `change-lifecycle`: "Change list read" (`listChanges`), "Board version", "Derived status", "Status reasons", "Start pins the workflow pack" (Start is a user action), "Pause and Resume". The board **alters** "Change list read": each row must also carry the time of its last change (its latest timeline row), which the read does not return today. Everything else is consumed as specified.
- `shaping`: "Shaping list read" (`listShapings`), "Shapings version", "Shaping derived status"; consumed unchanged.
- `ui-shell-dialogs`: "Project navigation", "Live data over SSE", "Remote functions follow the platform rules", "Remote arguments and mutations follow the platform rules"; the board follows them.
- `user-journeys`: one journey per user scenario, with the recorded cache committed.

## Alternatives Considered

### Alternative A: Group fixes into a separate Fixes lane
- **Approach**: Put started changes without a spec delta (past their first `specify` phase) in a Fixes group, as the original board sketch shows.
- **Pros**: Matches the sketch in `10-user-and-web-ui.md`.
- **Cons**: It reintroduces a change kind that the living spec removed ("One change type"). A change still in `specify` cannot be classified yet. It also needs an extra delta read on every board load.
- **Why not chosen**: The user decided that fixes are ordinary changes. A completed change goes to Closed like any other.

### Alternative B: Only the board version for live updates
- **Approach**: Refresh the board only when the change board version or the Shapings version moves.
- **Pros**: Uses the existing counters as they are.
- **Cons**: Status reasons that come from signals (open requests, workers, CI) do not append timeline rows, so these rows would go stale. That breaks the "Rows update live" criterion.
- **Why not chosen**: It fails an acceptance criterion.

### Alternative C: Separate reads per list
- **Approach**: Use one query for changes and one for Shapings, each with its own live stream.
- **Pros**: Each list loads only its own data.
- **Cons**: It departs from the settled `getBoard(projectId)` decision of the issue and doubles the live streams.
- **Why not chosen**: The issue settles one `getBoard` query and one live query per project.

## Agreed Approach

Use one board read per project, returning every Shaping row and change row with their status reasons, issues and times. Add one live board version per project that moves whenever anything a row shows can change, and refresh the read when the version moves. Changes are grouped as Not started → phases of the flow → Closed (folded, each row marked Shipped or Abandoned); Shapings are grouped by status, with approved and declined folded. Start and Pause act on the clicked row optimistically and refresh the board in the same request. This follows the settled scope of #51, with one user decision: no Fixes group, and every closed change goes to Closed, marked Shipped or Abandoned.

## Key Decisions

- No Fixes group. Fixes are changes without a spec delta and follow the same phases (user decision, departs from the issue's "Fixes" group).
- Closed changes (merged and abandoned) form one **Closed** group, folded by default. Each row is marked **Shipped** (merged) or **Abandoned**, so the outcome is visible inside the group (user decision).
- Not-started changes form a **Not started** group before the phase groups (proposed by the agent, accepted: they have no phase).
- The Shaping group order is `waiting-for-you`, `investigating`, `discussing`, `queued`, `approved` (folded), `declined` (folded) (proposed by the agent).
- The board shows Start (status `ready`) and Pause (started, open, not paused) only. Resume is not on the board (issue scope).
- The time since the last change of a change row is its latest timeline row. This alters the living requirement "Change list read" of `change-lifecycle`.
- The board version must also move on status signals (requests, sessions), not only on timeline rows, so that rows update live.
- Linked issues of a change come from the Shaping that created or amended it (the issues the brief marks as covered by that change). A change with no Shaping shows no issues.

## Open Questions

- None.
