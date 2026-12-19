# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `orchestrator-hardening`
**Iteration**: `2`
**Applied at**: `2026-12-19T14:05Z`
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
- **Count**: `24` (iteration 1: 19 commits and its receipt; iteration 2: three tidy commits `3eb4ac15`, `ae63c119`, `7b9f3dba` and this receipt)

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

Final whole-branch review (`86aded1b..69b5775e`): ready to merge, no Critical or Important, no fix wave.

Iteration 2 (user decision after the final review: fix the minors inside this change rather than defer them; `91b1fde3..7b9f3dba`, one implementer, one scoped re-review: approved, no findings):
- `routedAttempts` in `domain/attempt.ts`, used by `routed-marker.ts` and `run-entries.ts` (one routing-attempt list).
- One closed-change predicate in `change-repository.ts`.
- `after` → `afterCursor` in `chat-repository.ts`; unused `mark` option dropped from `testing/seed-history.ts`.
- Test hygiene: `abandoned` naming in the adapter test; exact candidate assertion and no stray assertion in `sweep.test.ts`.
- Multi-page sweeps end to end: "Restart sweep crosses pages" (250 top-level messages, 150 thread replies over 2 projects) and "Orphan pass crosses pages" (250 orphans among 300 submitted). Both passed at once: they pin existing behaviour, no bug found.
- `bun test packages/orchestrator packages/changes tests/web/composition` 883 pass, 0 fail; typecheck, lint and format:check clean.

Not done, by decision (cost without a business effect): `markRouted` throwing after a stored record (infrastructure failure, self-healing on replay); a second `routing.list` per orphan page (one bounded query); `RoutingLog.list` throw typing (no caller mistakes a throw for a missing record); the dev fixture writing routing without the marker (healed by the next sweep, design D1); `routingCandidates` ignoring `cursor.projectId` (single-project cursor, documented); test-only style points. Tracked elsewhere: #263 (`shapings.listOpen`), #261, #262, #260.

Measured store queries, 1 vs 1 000 messages: first `resumePending` 13 / 13, second 3 / 3; `pendingSubmissions(p)` 3 / 3; `unroutedOf` (1 vs 20) 3 / 3; `routeOrphans` 14 / 14; crash and upgrade second runs 3, equal to an empty store. Importing `@livespec/orchestrator/server` loads 0 `@earendil-works/*` modules (133 before).

---

## Next step

Run `/opsx-verify`.
