# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `forge-github`
**Iteration**: `1`
**Applied at**: `2026-12-09 00:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, parallel lanes in child worktrees)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.forge-github`
- **Worktree branch**: `forge-github`
- **Feature branch**: `change/forge-github`
- **Base branch**: `main`

---

## Commits

- **Range**: `62b63ee..59d9efe` (plus this receipt commit)
- **Count**: `30` (including lane merges and artifact tick commits)

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `squashMerge` behaviour (design D3, spec "GitHub squash merge", plan Task 3): the adapter now reads the pull request first and fails with `conflict` without a merge request when it is not open or its head differs. Recording showed GitHub answers a repeated merge with 200 and a malformed sha with 422. Decided by the user (approved 2026-12-08). Spec, design and plan updated in `6c3ef1d` and `2fd49df`; code in `9cb2019`. No public signature changed.
- `recordingFetch` (test-only, internal): gained `options?: { settleWritesMs?: number; sleep? }`. Record mode waits 8000 ms after each non-GET answer, because GitHub's open-issue list lags writes (probe: about 2 s, and 3 s was not enough for close). Plan Contracts and Task 5 updated in `48f83c1`.
- `GithubForgeFactory` wiring (D10): unchanged.
- Combined commit status: read with one `http.request` (`per_page=100`) instead of `http.all`, to match spec and design D3 (final-review fix `59d9efe`). No contract shape changed.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `forge-github--task-1` | `62b63ee..62edb40` | clean after fix round 1 | `ea77160` |
| 2 | `forge-github--task-2` | `62b63ee..6fb1fcb` | clean | `3f6dd57` |
| 3 | `forge-github--task-3` | `d9a7d0a..c4c18b2` | clean | `9804afc` |
| 3 (follow-up, squash merge pre-read) | `forge-github--task-3b` | `2fd49df..9cb2019` | clean | `ff006f4` |
| 4 | `forge-github--task-4` | `d9a7d0a..696828c` | clean after fix round 1 | `2fd360f` |
| 5 | `forge-github--task-5` | `60d382b..8903404` | clean | `db3c621` |
| 6 | `forge-github--task-6` | `60d382b..603f7ce` | clean after fix round 1 | `23351f0` |
| 7 | `sequential` | `6e38330..fe85939` | covered by final review | n/a |
| Final review fix wave | `sequential` | `3f7fc66..59d9efe` | all findings addressed | n/a |

Final whole-branch review: ready to merge with fixes. The fix wave addressed every fix-before-merge item; the other minors are parked (see the deferred list in the final review).

Fixture: `packages/forge/test/fixtures/github/contract.json` was recorded against `ttdua/livespec-forge-sandbox` (121 exchanges, 17/17 contract tests). Replay passes offline. The sandbox keeps leftover issues, pull requests and `livespec-fixture/*` branches from the recording runs.

Gate: `bun run check` exit 0 (2605 pass, 0 fail).

---

## Next step

Run `/opsx-verify`.
