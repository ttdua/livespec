# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `effort-milestones-wiring`
**Iteration**: `1`
**Applied at**: `2026-12-16 00:27`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; Task 3 finished by the controller after the implementer stalled, with the user's approval)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.effort-milestones-wiring`
- **Worktree branch**: `effort-milestones-wiring`
- **Feature branch**: `change/effort-milestones-wiring`
- **Base branch**: `main`

---

## Commits

- **Range**: `5765e3e0..HEAD` (HEAD = the commit that adds this receipt; code ends at `73a6a5e8`)
- **Count**: `16` (15 before this receipt, including 2 lane merges)

---

## Tasks

- **Completed**: `11 of 11` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

> Contracts changed during apply, each with its reason. Cumulative:
> keep entries from earlier iterations. Write `none` if there are none.

- `createMaterialiser` lost-race rule (`packages/skills/src/adapters/materialiser.ts`, internal): a rename failing with `EACCES` while `<root>/v/<hash>` exists is treated as a lost race, like `EEXIST`/`ENOTEMPTY`. Reason: phase entries materialise several pack skills that share a hash folder; on macOS a rename onto an already locked winner folder fails with `EACCES`, so the second skill failed and the phase entry was `unavailable`. Recorded in plan.md Contracts; covered by `materialiser.test.ts` "a rename onto a locked winner folder returns the existing path".
- `deliverPhaseEntry` failure codes (internal): a throwing render or enqueue is logged as `render-threw` / `enqueue-threw` and returned as `unavailable`, so it stays post-commit (final review finding).

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 — requests triggers | `effort-milestones-wiring--task-1` | `5765e3e0..45a84cd9` | approved (2 minors fixed) | `df9f3986` |
| Task 2 — changes phase entry | `effort-milestones-wiring--task-2` | `5765e3e0..aa1075d8` | approved (1 minor fixed) | `24f8b986` |
| Task 3 — composition through the pool | `sequential` | `995c8695..3de062b7` | approved (Important: fixed sleeps → fixed) | n/a |
| Final whole-branch review | `sequential` | `5765e3e0..966999f4`, fix wave `966999f4..73a6a5e8` | approve-with-fixes → fix wave re-review approve | n/a |

---

## Validation

- `bun run check` (typecheck, lint, format:check, test, build) at `73a6a5e8`: exit 0, 6786 pass, 0 fail.

## Open follow-ups (parked, not in this change's scope)

- `packages/changes/src/server/start.ts` `deliverContext` (pre-existing) does not catch a throwing enqueue; the same `attempt` pattern would cover it.
- Minor test gaps: command-level enqueue-throw case in `phases.test.ts`; direct `packRepoOf` git-URL cases and a tighter path assertion in `tests/web/composition/phase-entries.test.ts`.

---

## Next step

Run `/opsx-verify`.
