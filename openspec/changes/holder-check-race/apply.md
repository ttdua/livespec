# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `holder-check-race`
**Iteration**: `1`
**Applied at**: `2026-12-23 21:15 (+07:00, 2026-12-23T14:15Z)`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task reviews, whole-branch review and fix re-review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.holder-check-race`
- **Worktree branch**: `holder-check-race`
- **Feature branch**: `change/holder-check-race` (created at the scaffold commit `049d15f5`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (fast-forwarded to `a7bb4bdc` before the scaffold commit)

---

## Commits

- **Range**: `049d15f5..c683a8e9` (the commit of this receipt follows and changes only this change directory)
- **Count**: `8` (6 code, test and docs commits, 2 change-directory commits)

---

## Tasks

- **Completed**: `12 of 12` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Gate:

| Check | Commit | Result |
|---|---|---|
| `task check` in one run | `93255b69` | exit 0 (unit: 8434 pass, 4 skipped, 0 fail) |
| `task lint`, `test:unit`, `test:rust`, `test:go`, `build:web`, run one by one | `c683a8e9` | each exit 0 (unit: 8434 pass, 4 skipped, 0 fail) |
| `task e2e:playwright` | `93255b69` | 173 passed |
| `task e2e:journeys:replay` | `c683a8e9` | 176 passed, 220 steps replayed, cache unchanged |

After `93255b69` only docs, doc comments and two test timeouts changed.

These gates did not pass on every run. The machine had a load average of 130 to 200 from other sessions. Failed runs, all in code this change does not touch unless noted:

- `task check` on `910a5954`: 4 `pi-acp` tests ("stdout never closed" and similar). On `c683a8e9`: once `session pool acceptance > Restart delivers unread Inputs once`, once 2 `pi-acp` steering tests. The session pool file then passed 12 of 12 runs alone.
- Journeys: five starts ended in `APP_UNREACHABLE` (dev server not up in 60 s). One full run had 175 of 176, with a click that timed out in `App settings form / Shaping limit above the total is refused`. One run of two files failed `App settings form / Change the outbox retention` and `Delete project action / Confirmation names the repository`; the latter is a journey of the delete UI, which this change does not edit. Its trace shows the click on `Delete project` landing with no effect. The cause was not established; a click before the page was ready is the likely one. Both passed in both full runs.

---

## Contract deviations

none

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `1` | `sequential` | `049d15f5..fae3e1a5` | PASS (2 minors, fixed in task 2) | n/a |
| `2` | `sequential` | `326d9f7b..0b42777e` | PASS (no open defect) | n/a |
| `3` | `sequential` | `24d32f15..93255b69` | covered by the whole-branch review | n/a |
| whole branch | `sequential` | `049d15f5..93255b69` | PASS (2 minors, 4 notes) | n/a |
| final fix wave | `sequential` | `93255b69..c683a8e9` | re-review PASS | n/a |

---

## Open points for verify

- The remote form's mapping of `gone` and `refused` has no unit test. Playwright covers a held and an already deleted project. "Gone after a refusal" is tested only in `deleteProjectOutcome`.
- `composition-root` › *Composition root* still describes the holder sources as built on the store and the pack guard as passed to the project service. Left as decided in `design.md` (Risks). Trigger: the next change that edits that requirement.
- Not doing: a shared helper for merging holder sources (`guarded-projects.ts`, `workflow-pack-guard.ts`, `list-packs.ts`). It would widen the public API of `@livespec/packs` for one line. Trigger: a fourth place.
- Unrelated flaky test, waiting for the owner to approve an issue: `Restart delivers unread Inputs once` waits for the first prompt and then a fixed 100 ms before it checks that both Inputs were sent (class: time).
- Work can still start on a project deleted a moment earlier: #325.

---

## Next step

Run `/opsx-verify`.
