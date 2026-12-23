# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `requests-in-unit`
**Iteration**: `1`
**Applied at**: `2026-12-23 15:19 (+07:00, 2026-12-23T08:19Z)`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task reviews, whole-branch review and fix re-review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.requests-in-unit`
- **Worktree branch**: `requests-in-unit`
- **Feature branch**: `change/requests-in-unit` (created at the scaffold commit `df53da34`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main`

---

## Commits

- **Range**: `df53da34..b6d6858d` (the commit of this receipt follows and changes only this change directory)
- **Count**: `11` (6 code, test and docs commits, 2 lane merges, 3 change-directory commits)

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Gate: `task check` exits 0 on `b6d6858d` (unit: 8150 pass, 4 opt-in smoke tests skipped, 0 fail; Rust, Go, lint and web build pass).

---

## Contract deviations

No entry of the plan's Contracts table changed. Internal deviations from plan steps, noted in `plan.md`:

- `withStuckRequest`: lives in `with-stuck-request.ts` instead of `stuck-requests.ts`, which would import `run-command.ts` in a cycle.
- Test world `setup`: returns `storePath` instead of `db`; root tests cannot import `kysely`.
- Task 4 Step 3: the proof uses two mutations, one per order of the raise; the plan named the wrong row.
- `StuckRequests.transact` doc: states only the contract. `design.md` was corrected; it had promised the rationale there, which the coding standard forbids.

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `1` | `sequential` | `df53da34..e0d17925` | PASS (2 minors, fixed in task 2) | n/a |
| `2` | `requests-in-unit--task-2` | `7fa22a5f..23754117` | PASS (3 minors: 2 fixed in `22180155`, 1 deferred) | `616336b5` |
| `3` | `requests-in-unit--task-3` | `7fa22a5f..93c95b0d` | PASS (3 minors, fixed in `22180155`) | `7df5378e` |
| `4` | `sequential` | `cb2396f4..cc2ce4da` | PASS (no open defect) | n/a |
| whole branch | `sequential` | `df53da34..cc2ce4da` | PASS (3 minors, fixed) | n/a |
| final fix wave | `sequential` | `cc2ce4da..b6d6858d` | re-review PASS | n/a |

---

## Open points for verify

- Atomicity is proven for a failed insert on either side of the transaction, not for a killed process; SQLite's rollback covers that case.
- Found, not caused by this change, reproduced with a throwaway test: a stuck unit whose finding is closed becomes `done` but keeps its `stuckRequestId`. If that request is answered `continue` meanwhile, nothing changes, and a later finding makes the unit stuck again with no new request. Needs its own issue; waiting for the owner's approval to open it.
- Deferred: `FakeStuckRequests` takes its snapshot before the transaction starts, which matters only for concurrent `transact` calls. Trigger: the first test that runs them.
- Not doing: a test for the `units` fallback in `withStuckRequest`; every last-round finish test already takes it.
- Not doing: the internal error text "not started" also covers a closed change; the caller sees `change-closed` on the next call. Revisit when `unit-requests.ts` is next changed.

---

## Next step

Run `/opsx-verify`.
