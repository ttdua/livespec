# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `ui-connections-projects`
**Iteration**: `1`
**Applied at**: `2026-12-14 13:45`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-connections-projects`
- **Worktree branch**: `ui-connections-projects`
- **Feature branch**: `change/ui-connections-projects`
- **Base branch**: `main`

---

## Commits

- **Range**: `2e6e8ead..c750bc68`, plus this receipt commit
- **Count**: `26` (two lane merge commits included)

---

## Tasks

- **Completed**: `33 of 33` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

All of these are internal contracts. None is public, so none needed a user decision. plan.md Contracts is updated for each one.

- `DevAdapters.adapters(env)`: the dev adapters now take the environment as an argument and no longer read `process.env`, because `tests/repo/config-env.test.ts` forbids reading `process.env` in app code.
- Dev fixture `seedProjects({ count, repositories? })`: added so the request-count check can store 1 and 20 projects without cloning. Named repositories let journeys seed projects without using the UI.
- Dev fixture `seedAccounts.dropAfterListings`, `seedRepositories.afterListing`, `seedClone.later` and the `hold-at:<percent>:<ms>` clone behaviour: some scenarios need an outside change partway through ("Connect fails", "Refresh lists again", "Retry after a failure", "Progress is shown"). These options script that change in `beforeEach`, because the `user-journeys` spec ("Seeding outside the agent") forbids fixture calls inside a journey.
- `run-clone-job` `rootOf`: a clone path that does not end in `/<owner>/<name>` now fails the job with `invalid-name` and removes the project. Before, the job fell back silently to the whole path (fix from the final review).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `2e6e8ead..c7584584` | Approved | n/a |
| 2 | `ui-connections-projects--task-2` | `3c7bf762..cafd7b91` | Approved | `2d7660f6` |
| 3 | `ui-connections-projects--task-3` | `3c7bf762..6024fe50` | Approved | `66a37170` |
| 4 | sequential | `690b28b2..9ce8a664` | Approved | n/a |
| 5 | sequential | `6da35eb6..0f90592c` | Approved after 2 fix rounds | n/a |
| 6 | sequential | `c0191327..ac7cd71c` | Approved | n/a |
| 7 | sequential | `ac7cd71c..8f96e4dc` | Approved | n/a |
| 8 | sequential | `2dc756b3..ea87885b` | Approved after 2 fix rounds | n/a |
| Final | sequential | `d0b0542b..c750bc68` (fix wave) | Final review "Ready to merge: Yes"; fix wave Approved | n/a |

Living specs were synced into `openspec/specs/` during apply (`2dc756b3`), as Task 8.1 requires: the journey checker reads every living spec.

Evidence at `c750bc68`:
- `bun run check`: exit 0 (typecheck, lint, format, 4894 tests, build).
- `bun run test:e2e`: 77 passed.
- `bun run test:journeys:replay`: 39 passed, 73 replayed, strict.

---

## Next step

Run `/opsx-verify`.
