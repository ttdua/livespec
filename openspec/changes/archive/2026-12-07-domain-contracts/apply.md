# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `domain-contracts`
**Iteration**: `1`
**Applied at**: `2026-12-07 12:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.domain-contracts`
- **Worktree branch**: `domain-contracts`
- **Feature branch**: `change/domain-contracts`
- **Base branch**: `main`

---

## Commits

- **Range**: `11b41a5..HEAD` (HEAD = the commit that adds this receipt)
- **Count**: `25` (24 before this receipt, plus the receipt commit)

---

## Tasks

- **Completed**: `38 of 38` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `describeForgeContract` (public, suite functions row): gained an optional third parameter `options?: { readonly searchTimeoutMs?: number }` (default 5000), used as the search test timeout; the former 4000 ms cap on `ForgeSubject.settleMs` was removed. Reason: the spec bounds the search retry only by the fixture's settle time, and GitHub search can lag more than 4 s. Backward compatible. Decision: approved by the user during apply; plan.md Contracts updated.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `11b41a5..a0cb507` | approved | n/a |
| 2 | sequential | `8387c53..44fef44` | approved | n/a |
| 3 | sequential | `7c2faf0..d4f8c69` | approved after 1 fix round | n/a |
| 4 | sequential | `177ce4d..ea1a61e` | approved | n/a |
| 5 | sequential | `11ff0fe..618b47a` | approved | n/a |
| 6 | sequential | `78bf57c..921d255` | approved | n/a |
| 7 | sequential | `9ae64c8..6381248` | approved | n/a |
| 8 | sequential | `ba1a684..a450818` | approved after 1 fix round | n/a |
| 9 | sequential | `a1d246e..0ca3ca0` | approved | n/a |
| 10 | sequential | `1993c3f..0b87533` | approved | n/a |
| final review fix wave | sequential | `a88250b..1eebf25` | whole-branch: ready to merge | n/a |

Tasks ran sequentially in one worktree (ruling: avoids per-lane installs and merges; costs only wall-clock time).

Rulings recorded during apply:
- Mid-publish unsubscribe stays a documented fake detail of `InMemoryEventBus`, not a contract case (spec is silent).
- `GitPort.merge`/`fastForward` refuse a dirty worktree with `dirty` (documented on the port; callers merge in clean worktrees).
- `UsagePort.list`/`deleteBefore` keep bare `Promise` results; usage-metrics decides on an `unavailable` code before its first consumer.
- Parked minors: verify types without `readonly`, duplicated suite helpers, suite label naming, hand-listed fields in the usage fake's `sameRecord`.

Gate: `bun run check` green, 260 tests pass, only the expected `adapter_missing` build warning.

---

## Next step

Run `/opsx-verify`.
