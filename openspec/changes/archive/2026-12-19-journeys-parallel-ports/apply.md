# Apply Receipt

> Written at the end of the apply phase. It marks the code implementation as complete and gives verify the state it needs.
> Each apply iteration overwrites it, and the iteration counter goes up.

**Change**: `journeys-parallel-ports`
**Iteration**: `1`
**Applied at**: `2026-12-19 01:29` (UTC)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.journeys-parallel-ports`
- **Worktree branch**: `journeys-parallel-ports`
- **Feature branch**: `change/journeys-parallel-ports`
- **Base branch**: `main`

---

## Commits

- **Range**: `2979bdd4..270b5f5c` (this receipt's commit follows)
- **Count**: `9`, including 2 lane merges

---

## Tasks

- **Completed**: `10 of 10` checkboxes in tasks.md are ticked `- [x]`
- **Remaining**: none

---

## Contract deviations

- none. `journeyApp`, `e2ePort`, `LIVESPEC_E2E_PORT` and the `e2e.config.ts` `app` entry match plan.md Contracts.
- Not a contract change: plan Task 1 Step 1 names the cache field `payload.keyedBy.appIdentity`, and the test reads it exactly that way.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `journeys-parallel-ports--task-1` | `2979bdd4..16f6e614` | approve with notes (2 minor; doc comment added in `16f6e614`, untyped JSON access accepted for test code) | `514e6da2` |
| Task 2 | `journeys-parallel-ports--task-2` | `2979bdd4..4ed0791c` | approve with notes (redundant `Number.isInteger` removed in `4ed0791c`; other notes informational) | `1f78d6f2` |
| Task 3 | `sequential` | `1f78d6f2..270b5f5c` | whole-branch review: approve with notes (chat-live flake, below) | — |

---

## Validation evidence

- `bun run check` passed at `99d61fe4`.
- Task 1: `bun run test:journeys:replay` passed 171/171 and `.e2e/cache` stayed untouched. The dev server ran on free port 60297.
- Task 2: `LIVESPEC_E2E_PORT=4500 bun run test:e2e` passed 168/168. The default-port runs had load-dependent failures in `board-live` and `chat-live`, which passed when run alone. Base `2979bdd4`: `playwright test --project=dev chat-live board-live --repeat-each 3` passed 57/57.
- Parallel check (task 3.3): both worktrees started at 01:18:05Z. Logs are `/tmp/jpp/main.log` and `/tmp/jpp/peer.log`.
  - Main, default port 4399: `test:e2e` passed 167 and failed 1, ending 01:23:30Z. `test:journeys:replay` passed 171/171, ending 01:26:48Z. Journey port: 58480.
  - Peer, `LIVESPEC_E2E_PORT=4500`: `test:e2e` passed 168/168, ending 01:23:22Z. `test:journeys:replay` passed 171/171, ending 01:26:38Z. Journey port: 58379.
  - The single main failure was `chat-live.e2e.ts` "New messages control": a `toBeVisible` timeout under parallel load. Run alone, it passed 14/14 (`/tmp/jpp/main-rerun.log`). Follow-up: #252. The whole-branch review found no shared state between worktrees: each worktree has its own data dirs, ports and Vite servers. The test does not use `newContext`.
- Peer worktree `tmp/ports-peer` and its branch have been removed.

---

## Next step

Run `/opsx-verify`. Known risk to carry into verify: `chat-live` "New messages control" can be flaky under parallel CPU load. It is not caused by this change, but the two-worktree Playwright scenario has had only one fully green run, the peer's.
