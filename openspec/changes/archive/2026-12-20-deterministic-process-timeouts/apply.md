# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `deterministic-process-timeouts`
**Iteration**: `1`
**Applied at**: `2026-12-20 06:29` (UTC)
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.deterministic-process-timeouts`
- **Worktree branch**: `deterministic-process-timeouts`
- **Feature branch**: `fix/issue-256`
- **Base branch**: `main`

---

## Commits

- **Range**: `8c93ffb2..892564d7` (before this receipt commit)
- **Count**: `13`

---

## Tasks

- **Completed**: `21 of 21` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `8c93ffb2..384ff392` | approve | n/a (on branch) |
| Task 2 | `sequential` | `c3753ec7..db4e2dc7` | approve | n/a (on branch) |
| Task 3 | `deterministic-process-timeouts--task-3` | `c3753ec7..c26acd49` | approve with notes | `60061001` |
| Task 4 | `deterministic-process-timeouts--task-4` | `c3753ec7..23d83cf5` | approve | `294b3b4b` |
| Task 5 | `deterministic-process-timeouts--task-5` | `c3753ec7..411bb7a0` | approve | `06d80c70` |
| Task 6 | `sequential` | `2bef24be..70748042` | approve (notes fixed in `70748042`) | n/a (on branch) |

Final whole-branch review over `8c93ffb2..892564d7`: approve.

## Validation evidence

- Load checks beside a parallel full `bun test`: acp-probe 3 tests × 50 = 150/150; sdk-probe "never answers" 50/50 (twice); bun-verify 2 tests × 50 = 100/100.
- Mutation check: a bare `timeoutMs: 200` probe test with a pid assertion fails R6 naming `acp-probe.test.ts`; a stale allow-list entry fails R6.
- `bun run check` passed after Task 6; affected packages re-run after the lane merges: 1701 pass, 0 fail.

## Deferred findings

- Task 3 review, minor: `expireAfter` leaves the probe running when its poll throws (only on an already failing test). Not fixed: affects failure paths only, and the plan accepts it for RED. Trigger: a leaked fake agent shows up in a CI run.
- Final review, minor: the three start-up polls (`expireAfter`, `untilStarted`, the sdk-probe loop) repeat one pattern over different signals. Not fixed: a shared helper would widen the `@livespec/contracts/testing` API for three callers in three packages. Trigger: a fourth caller or the bounds drifting apart.
- Final review, minor: R6 does not see deadlines passed through a helper parameter (e.g. `failure(scenario, 500)`). Not fixed: the user chose this scope at the plan gate, and it is documented in the `determinism-scan.ts` header. Trigger: another flake of the time class through such a helper.
- Nits (export order in contracts index files, import grouping in `system.test.ts`, `untilStarted` failure message detail): not fixed, cosmetic, format and lint pass.

---

## Next step

Run `/opsx-verify`.
