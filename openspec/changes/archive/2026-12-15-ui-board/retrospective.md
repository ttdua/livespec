# Retrospective: ui-board

## Wins
- Two lists, live, with a fixed request budget: the request-count e2e gives equal counts for 1 and 20 rows on both views.
- Layering held: a pure `domain/`, a thin `board.remote.ts`, and action rules in a unit-tested `runBoardAction`.
- The writer lanes ran in parallel (tasks 1∥2, 5∥6, 7∥8) in separate worktrees, with no merge conflict.
- The e2e checks found a real product bug (an extra `getBoard` read after a command) before merge.

## Misses
- The first live-token design (`<boardVersion>.<shapingsVersion>#<tick>`) could not be compared with what `getBoard` read. It took three fix rounds in task 7 to replace it with a per-project `<epoch>.<count>` stamp.
- A task 1 implementer committed on the feature branch instead of its lane. The commit was moved by cherry-pick and the feature branch reset.
- The plan's first seed design could not reach `build` or `Shipped` on the bundled pack: the plan and ship gates block it. The plan reviewer caught it, and a fixture `GateStatus` was added.

## Plan deviations
- The live token became a per-project epoch stamp (internal contract). design D3/D6 and the plan Contracts are updated.
- `BoardList` dropped its unused `kind` prop.
- `boardActionSchema` was tightened to id-shaped strings in a strict object (a user-approved follow-up).
- The user decided against a Fixes group: closed changes go to `Closed` with `Shipped`/`Abandoned` on each row.

## Skill/workflow compliance
- Every task was reviewed by `superspec.task-reviewer`. The final whole-branch review and a scoped re-review were clean.
- Verify ran fresh (gate, Playwright, journeys) and came out PASS.
- Every remaining trade-off has an issue (#199, #200, #201, plus comments on #56 and #198).

## Surprises
- Fixed test ports (4399, 4410) collided with another worktree's dev server, so runs had to wait for the ports (#199).
- A pre-existing flaky journey ("Project list / Projects are listed") came from random UUID ordering on equal `created_at`. It is fixed in the seed and cherry-picked from `fix/project-list-order`.
- The journey cache key includes the app origin, so recordings made on other ports do not replay.

## Promote candidates
- Live tokens that a query result must be compared with should come from one shared, process-epoch-qualified counter, never from a per-stream tick.
- Dev seeds that create several rows ordered by time must not rely on the same millisecond when ids are random.
