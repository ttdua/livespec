## Why

The project screen still shows placeholders for its two main views: `Shapings` and `Changes`. The user cannot see what is happening in a project, what waits for them, or start and pause work without another tool. The domain reads the board needs (`listChanges`, `listShapings`, board and Shapings versions) are already merged. The board turns them into the user's main view of a project: grouped lists that update live and put waiting work first.

## What Changes

- **Changes list** at `/projects/<id>`. Changes are grouped as `Not started`, then one group per phase (ordered by phase kind: specify, plan, build, review, ship), then `Closed`, which is folded. Empty groups are hidden. There is no Fixes group: a fix is a change without a spec delta and follows the same phases.
- **Closed outcomes:** each row in `Closed` is marked `Shipped` (merged) or `Abandoned`.
- **Shapings list** at `/projects/<id>/shapings`, grouped by derived status: `Waiting for you`, `Investigating`, `Discussing`, `Queued`, then `Approved` and `Declined`, which are folded.
- **Row:** a waiting-for-you dot, the name, linked issues (sources for a Shaping), one status line listing every reason, and the time since the last change. Within a group, waiting rows come first, then the most recently updated.
- **Row links:** a click opens the change page or Shaping page. Until `ui-timelines` fills those routes, they show a placeholder.
- **Actions:** `Start` on a `ready` change and `Pause` on a started, open, unpaused change. Both are remote `command`s with an optimistic override on the clicked row, and both refresh the board in the same request.
- **Remote functions:**
  - `getBoard(projectId)`: one `query` that returns every row.
  - `watchBoard(projectId)`: one `query.live` that yields a board token. The token moves on any project event that can change a row, including requests, sessions and CI, not only on timeline rows.
  - A request-count test checks that 1 and 20 rows cost the same number of requests.
- **Change list read gains `updatedAt`:** the time of the change's latest timeline row.
- **Shapings gain a change issues read:** for every change of a project that an approved Shaping created or amended, the issue numbers the brief marked as covered.
- **User journeys:** one e2e Army journey per user scenario, with the recorded cache committed. Live updates and request counts are checked in Playwright.

## Capabilities

### New Capabilities
- `ui-board`: the project's Changes and Shapings lists, with groups, row content and ordering, Start and Pause, the live board token, and the board's remote functions and request budget.

### Modified Capabilities
- `change-lifecycle`: "Change list read" also returns each change's last update time (its latest timeline row), read with a fixed number of queries.
- `shaping`: the service surface gains the read `changeIssues(projectId)`, and a new requirement defines it (issues covered per created or amended change, in one call).

## Impact

- `apps/web`:
  - New feature `src/lib/features/board/` (domain, server service, schemas, `board.remote.ts`, hooks, components).
  - The `Changes` and `Shapings` route pages are replaced.
  - New placeholder routes for the change and Shaping pages.
  - Composition root wiring.
  - Dev fixture: a board seed, a settable status-signal source, Shaping signals, and a fake main-session port so Start does not spawn agents.
- `packages/changes`: `ChangeRow.updatedAt`, plus one repository method for the last step times of a project (SQLite repository, in-memory fake and contract suite).
- `packages/shapings`: `changeIssues` read (domain mapping plus service read).
- Tests: `bun test` units; Playwright `board-live.e2e.ts` and `board-request-count.e2e.ts`; journeys `tests/journeys/board-*.journey.ts` with `.e2e/cache/`.
- No new dependency, no DB schema migration, and no change to public CLI.
