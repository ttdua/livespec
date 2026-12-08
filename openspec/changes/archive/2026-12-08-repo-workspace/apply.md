# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `repo-workspace`
**Iteration**: `1`
**Applied at**: `2026-12-07T15:56Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.repo-workspace`
- **Worktree branch**: `repo-workspace`
- **Feature branch**: `change/repo-workspace`
- **Base branch**: `main`

---

## Commits

- **Range**: `3f8a878..HEAD`. HEAD is the commit that adds this receipt; the last code commit is `2675ddb`.
- **Count**: 25, including this receipt.

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `git-cli` helper modules (internal): added `args.ts`, `exec.ts`, `paths.ts` and `repo.ts` so that `git-cli.ts` keeps one responsibility. `readCommit` reads trailers with `%(trailers:only,unfold)` instead of `interpret-trailers`, using one process per call. Recorded in the plan.md Contracts.
- `refs.ts` (internal): `RepoRef`, `ChangeRef`, `UnitRef` and `ProjectClone` live in `src/workspace/refs.ts`. Recorded in the plan.md Contracts.
- `credentialEnv` (internal): returns `GIT_CONFIG_COUNT=4`. The two new entries are `core.hooksPath=/dev/null` and `core.fsmonitor=`, added by the final review security fix (design D2).
- `bunCommandRunner` (public, behaviour only, signature unchanged): the child environment is an allow-list (`PATH`, `HOME`, `TMPDIR`, `LANG`, plus `opts.env`) instead of all of `process.env`. Final review fix I3; design D2 and the README are updated.
- Spec amendments during apply:
  - The requirement "Git CLI adapter" gains the sentence about hooks and the filesystem monitor, plus the scenario "Planted hook does not see the token".
  - The new requirement "Origin re-check before credentialed calls" comes with the scenario "Rewritten origin is refused".
  - Both close a token-exfiltration finding from the final review and reuse the code `invalid-name`, with no public shape change.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `3f8a878..05c6ff3` | approved (1 minor fixed) | n/a (sequential) |
| Task 2 | sequential | `db4630e..8520ba9` | approved after 1 fix round | n/a (sequential) |
| Task 3 | sequential | `a90b9cd..b9fc07f` | approved after 1 fix round | n/a (sequential) |
| Task 4 | sequential | `8c483b5..3d677d8` | approved after 1 fix round | n/a (sequential) |
| Task 5 | sequential | `ff4843f..0fac3de` | approved (minors applied) | n/a (sequential) |
| Task 6 | sequential | `7833f3f..991f8fa` | approved | n/a (sequential) |
| Final fix wave | sequential | `c8e0190..6b4bf0c` | re-review: ready to merge, host pinning recorded as a known limitation | n/a (sequential) |

---

## Next step

Run `/opsx-verify`.
