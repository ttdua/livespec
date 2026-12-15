# Apply Receipt

**Change**: `ui-board`
**Iteration**: `1`
**Applied at**: `2026-12-15 11:53`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer` with the `code-reviewer.md` method)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-board`
- **Worktree branch**: `ui-board`
- **Feature branch**: `change/ui-board`
- **Base branch**: `main`

---

## Commits

- **Range**: `02ba77e0..HEAD` on `ui-board` (HEAD is the commit that adds this receipt)
- **Count**: 37, including lane merges, the receipt and its updates

---

## Tasks

- **Completed**: `32 of 32` checkboxes in tasks.md
- **Remaining**: none

---

## Contract deviations

- **`BoardList` props** (internal): the `kind` prop was dropped. It was unused, because every row already carries its own `kind`. Found in the Task 5 review.
- **`boardActionSchema`** (internal): tightened to a strict object with id-shaped strings (the `parseId` rule), as a user-approved follow-up after the final review.
- **`apps/web` dev seed `seedProjectsOn`** (internal, not a plan contract): waits 2 ms between adds. This fixes the pre-existing flaky journey "Project list / Projects are listed" (a random id ordering ties on `created_at`). It is cherry-picked from `fix/project-list-order` (`e7c17e51`) so this branch's journey replay is stable.
- **Board live token** (internal; affects `Board.version`, `BoardService.version`, `boardTokens`, `isStale`, the new `BoardStamps`/`BoardStampsToken`):
  - **Before:** the token was `<boardVersion>.<shapingsVersion>#<tick>`, with a per-stream tick.
  - **After:** the token is one per-project stamp, `<epoch>.<count>`. It is counted by a singleton subscribed to `BOARD_EVENTS`, read before the rows by `getBoard`, and yielded on change by `watchBoard`. `isStale(boardVersion, token)` is now `token !== boardVersion`.
  - **Why:** a tick per stream could not be compared with what `getBoard` read. That caused an extra re-read after a command (breaking single-flight) and could hide refreshes: a failed command plus a signal, a signal after the single-flight read, or a reconnect. The epoch prevents a collision after a restart. design.md D3/D6 and the plan Contracts are updated.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-board--task-1` | `02ba77e0..e4cd5a72` | Approved after 1 fix round | `70dc7e6f` |
| 2 | `ui-board--task-2` | `02ba77e0..1033c136` | Approved | `7703cb9a` |
| 3 | sequential | `7ff6edb6..cc9f317e` | Approved, minors fixed | n/a |
| 4 | sequential | `e371de13..a3f33bb0` | Approved, minors fixed | n/a |
| 5 | `ui-board--task-5` | `82adc2f7..d128b61c` | Approved after 1 fix round (a11y) | `d2b8eefd` |
| 6 | `ui-board--task-6` | `82adc2f7..867fca05` | Approved | `128899d2` |
| 7 | `ui-board--task-7` | `934f776c..da8b53ca` | Approved after 3 fix rounds (live token redesign) | `229b0f2e` |
| 8 | `ui-board--task-8` | `934f776c..7b044835` | Approved | `956e3537` |
| Final review | sequential | `b7679011..15aa985d` | With fixes, then Ready to merge (scoped re-review) | n/a |
| Follow-up (user-approved) | sequential | `a593fa88..11f02ac8` | `boardActionSchema` now validates the id shape (the same rule as `parseId`, strict object); 4 unit tests; board Playwright 11/11 and board journeys 14/14 re-run | n/a |

---

## Validation (fresh, on `ui-board` HEAD before this receipt)

- `bun run check`: exit 0, with 5931 pass and 0 fail across typecheck, lint, format, tests and build.
- `bun run test:e2e` (Playwright): 114/114 at `956e3537`. The board files were run again after the final fix: 11/11.
- `bun run test:journeys:replay`: 115/115 (strict, `CI=1`).
- **Pre-existing flaky journey:** `Project list / Projects are listed` (connections-projects) also fails intermittently on `change/ui-board` before this change, when run in a batch. It is not caused by this change.

---

## Scenario ↔ journey matrix (user scenarios of `ui-board`)

| Scenario | Journey |
|---|---|
| Changes list groups / Groups in flow order | `tests/journeys/board-changes.journey.ts` |
| Changes list groups / A change without a spec delta stays in its phase group | `board-changes.journey.ts` |
| Board group display / Empty groups are hidden | `board-changes.journey.ts` |
| Board group display / Closed is folded | `board-changes.journey.ts` |
| Closed outcome / Shipped and abandoned are told apart | `board-changes.journey.ts` |
| Change row details / Row shows every reason | `board-changes.journey.ts` |
| Board row links / Row opens the change page | `board-changes.journey.ts` |
| Board row order / Waiting rows come first | `board-changes.journey.ts` |
| Start from the board / User starts a ready change | `board-changes.journey.ts` |
| Start from the board / Blocked change offers no Start | `board-changes.journey.ts` |
| Pause from the board / User pauses a running change | `board-changes.journey.ts` |
| Pause from the board / A waiting change can be paused | `board-changes.journey.ts` |
| Shapings list groups / Shapings grouped by status | `tests/journeys/board-shapings.journey.ts` |
| Board row content / Shaping row | `board-shapings.journey.ts` |

Technical scenarios run in Playwright: `tests/e2e/board-live.e2e.ts`, `board-actions.e2e.ts` and `board-request-count.e2e.ts`. Package and domain scenarios run in `bun test`; the plan's "Scenario → test" table lists each one.

---

## Next step

Run `/opsx-verify`.
