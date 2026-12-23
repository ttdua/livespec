# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `durable-request-answer`
**Iteration**: `1`
**Applied at**: `2026-12-23T11:04Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task reviews, whole-branch review and re-reviews by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.durable-request-answer`
- **Worktree branch**: `durable-request-answer`
- **Feature branch**: `change/durable-request-answer` (created at the scaffold commit `6bf78b92`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (`d98086b2`)

---

## Commits

- **Range**: `6bf78b92..fbe9265a` (the commit of this receipt follows and changes only this change directory)
- **Count**: `10`

---

## Tasks

- **Completed**: `15 of 15` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Gate, run by the parent on `fbe9265a`: `task build:web && task check` exits 0 (unit: 8243 pass, 4 opt-in smoke tests skipped, 0 fail; lint, Rust, Go and web build pass).

---

## Contract deviations

No entry of the plan's Contracts table changed. Internal additions:

- `applyOrDefer` in `resume-answers.ts`: the catch, log and store path shared by the two event handlers.
- `errorNameOf` moved from `stuck-requests.ts` to `error-name.ts`, now shared.
- `AmendmentAnswer` and `decideApplyAmendment`: narrowed to `approve | reject`; a withdrawal reaches them as `reject`. Package-internal.

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `1` | `sequential` | `6bf78b92..ccc1d33e` | PASS (3 minors) | n/a |
| `2` | `sequential` | `07acae03..ad423b00` | PASS after 1 fix round (tests only) | n/a |
| `3` | `sequential` | `05fe24cc..67b55010` | PASS after 1 fix round | n/a |
| whole branch | `sequential` | `6bf78b92..b5e9358b` | Ready (4 minors) | n/a |
| final cleanup | `sequential` | `b5e9358b..dbdd1c39` | re-review PASS | n/a |

---

## Evidence that the tests detect the fault

Each production line was removed for a moment and the named test failed; all were restored.

| Removed | Failing test |
|---|---|
| `background` delivery in `requestInputsOf` | an answer effect finishes while the agent never takes the delivery |
| `startUnits` before `startEffects` | Budget restarts before the answer is replayed |
| `unitsEffectContribution` | The composed dispatcher runs the units.resume effect |
| Guard of `decideContinue` | an event and the recovery at once restart the budget once |

A stop is simulated by disposing the app before any effect ran, not by killing the process.

---

## Rulings

- Apply ran in the existing change-named worktree; the feature branch was created at the scaffold commit, as for `requests-in-unit`. Cost if wrong: finalize steps done by hand.
- Plan Task 1 Step 2 assumed that an `awaited` enqueue settles the wake. It does not, so the test waits 30 ms before it checks that nothing happened, as other tests in that file do. Cost if wrong: one test edit.
- The modified "Composition root" block keeps its old list of handler contributions; the two added wiring requirements state the additions. `orchestrator-forge-routing` edits the same block. Cost if wrong: one sentence at archive.

---

## Deferred findings

| Finding | Decision | When |
|---|---|---|
| One unreadable request row fails the whole outcomes read, and repeated failures add one `units.resume` per start | Not now: needs a corrupt row and a change of the port contract | Proposed issue `isolate-unreadable-request-answers`, waiting for the owner's approval |
| The 30 ms window in `recovery.test.ts` can miss a regression under load | Not now: it cannot fail falsely | When #305 changes this code |
| A hung delivery holds its session's chain and `pool.dispose()` | Not here: older than this change | #305 |
| A failed trigger write can skip one effort decision | Not here: the answer still arrives | `ui-timelines` (#56) stores both in one transaction |
| An approved amendment refused as `invalid-amendment` stays pending | Not doing: no way to reach it was found | Revisit when `staleAtApply` or `gatherApply` changes |

---

## Next step

Run `/opsx-verify`.
