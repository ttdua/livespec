# Apply Receipt

**Change**: `skip-unchanged-lint`
**Iteration**: `1`
**Applied at**: `2026-12-30 16:08`
**Executor**: `subagent-driven-development` for the first three commits; the parent session made the last two

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.skip-unchanged-lint`
- **Worktree branch**: `skip-unchanged-lint`
- **Feature branch**: `change/skip-unchanged-lint`
- **Base branch**: `main`

## Commits

- **Range**: `9dd4028a..5a9e9c2b`
- **Count**: `5`

## Tasks

- **Completed**: `6 of 6`
- **Remaining**: none

## Contract deviations

- `lint:ts` sources: listed folders instead of a root-level `**`, because go-task missed changes when an ignored folder was unreadable or changing (design D2). The owner asked for the small fix.
- Behaviour tests: cut from 36 to 11 cases at the owner's request to keep the change small. The other leaves are covered by the shape test in `scripts.test.ts`.
- Test projects live in `.task/` instead of `$TMPDIR`, where many leftover entries made go-task time out.

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `9dd4028a..5a9e9c2b` | Approve on `e008ac52`; its three minor findings are fixed in `5a9e9c2b`, which was not reviewed again | none |

## Next step

Verify, then the code review gate.
