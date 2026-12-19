# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `orchestrator-hardening`
**Iteration**: `1`
**Applied at**: `2026-12-19T13:40Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator-hardening`
- **Worktree branch**: `orchestrator-hardening`
- **Feature branch**: `orchestrator-hardening` (the session already ran in a Worktrunk worktree on this branch, so the worktree branch and the feature branch are the same; finalize has no separate merge step and pushes this branch for the PR)
- **Base branch**: `main` (`6723c465`)

---

## Commits

- **Range**: `86aded1b..HEAD` (`86aded1b` is the step 0 scaffold commit; the range covers the five lane merges, the task ticks and this receipt)
- **Count**: `20` (19 before this receipt)

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `ChangeRepository.lastStepAt` / `stepsOfKind` options: the inline `{ openOnly?: boolean }` shape was named `StepReadOptions` and exported from `packages/changes/src/server/ports.ts` to share it between the port and both repositories (internal; plan.md Contracts updated).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `orchestrator-hardening--task-1` | `86aded1b..6952ad78` | approved, spec ✅ (minors fine to leave) | `9e65c346` |
| Task 2 | `orchestrator-hardening--task-2` | `69ec669d..7dae7c74` | approved, spec ✅ (minors fine to leave) | `6f2b2f64` |
| Task 3 | `orchestrator-hardening--task-3` | `86aded1b..e2a53106` | approved, spec ✅ | `559010cf` |
| Task 4 | `orchestrator-hardening--task-4` | `86aded1b..2fa9c162` | changes needed (lowering not detected) → fixed in `2fa9c162`, then clean | `ed18873f` |
| Task 5 | `orchestrator-hardening--task-5` | `e9a974a0..b50e8a42` | approved, spec ✅ (minors fine to leave) | `7552ef33` |
| Task 6 | `sequential` | gate only, no code commit | `bun run check` exit 0 (7871 pass, 0 fail, build ok); `test:journeys:replay` 171/171, 218 replayed, cache unchanged | — |

Final whole-branch review (`86aded1b..69b5775e`): ready to merge, no Critical or Important, no fix wave. Minors left for the next edit of their files: shared `routedAttempts` helper for `routed-marker.ts` and `run-entries.ts`; rename `after` in `chat-repository.ts` to `afterCursor`; fold the duplicated closed-change predicate in `change-repository.ts`; drop the unused `mark` option of `testing/seed-history.ts`.

Measured store queries, 1 vs 1 000 messages: first `resumePending` 13 / 13, second 3 / 3; `pendingSubmissions(p)` 3 / 3; `unroutedOf` (1 vs 20) 3 / 3; `routeOrphans` 14 / 14; crash and upgrade second runs 3, equal to an empty store. Importing `@livespec/orchestrator/server` loads 0 `@earendil-works/*` modules (133 before).

---

## Next step

Run `/opsx-verify`.
