# Finalize Receipt

**Change**: `move-tests-out-of-src`
**Finalized at**: `2026-12-22 23:58`
**Outcome**: `pr-created`

---

## Branch state

- **Branch**: `change/move-tests-out-of-src`
- **Base branch**: `main`
- **Final state**: `pr-open`
- **PR URL**: `https://github.com/ttdua/livespec/pull/287`

---

## Workspace

- **Worktree**: `/Users/naicoi/Projects/oss/livespec.move-tests-out-of-src` (branch `move-tests-out-of-src`, merged fast-forward into the feature branch at `3371fc73`)
- **Cleanup**: `preserved (harness-owned)`. The worktree is outside the folders the cleanup step may remove, so it and its branch stay. After the PR is merged: `wt remove move-tests-out-of-src` and `wt remove change/move-tests-out-of-src`, from the `main` worktree.

---

## PR comment

- **PR comment status**: `posted`

---

## Code review

- **Code review**: `approved with notes` (owner, in chat). The one note asked for a better PR title. It changed no code and no requirement, so the gate did not reopen.
- **Reviewer tier**: human (project owner); before that `superspec.task-reviewer` per task and for the whole branch
- **Commit range reviewed**: `f20b2911..3371fc73`

---

## Tests

- **Baseline status at finish**: `passing`
- `task check` in the worktree before the gate, and again on the feature branch after the merge: exit 0 both times; 8078 pass, 0 fail, 4 skip.
- The first push was refused by the pre-push hook: 1 of 8082 tests failed, `held batch failure ends the turn once` in `packages/session-pool/tests/acp/turns.test.ts`, with a load average around 50 on the machine. Cause: the fake agent drops a `finish` that arrives before it has taken the prompt (readiness class). It is older than this change: on a clean clone of `main`, a fake agent that takes the prompt 100 ms late fails the same test. Not fixed here, because this change alters no test logic; an issue is proposed to the owner.
- E2E was not run here. It runs on `main` after the merge.

---

## Notes

- The branch also carries the archive of `upgrade-bun-1-5` (`c579e63e`), so its specs land before the ones of this change.

---

## Next step

Wait for PR review. After approval, run `/opsx-archive` on this branch, push the archive commits, then squash-merge the PR. After the merge, watch the `e2e` run on `main` for `e2e-ok`. #280, #281 and #282 can start then.
