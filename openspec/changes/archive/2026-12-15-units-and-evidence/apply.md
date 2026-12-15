# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `units-and-evidence`
**Iteration**: `3`
**Applied at**: `2026-12-15 16:20`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer` with the `requesting-code-review` method)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.units-and-evidence`
- **Worktree branch**: `units-and-evidence`
- **Feature branch**: `change/units-and-evidence`
- **Base branch**: `main`

---

## Commits

- **Range**: `c5b6f3c8..bb295856` (plus the receipt commits)
- **Count**: `31` implementation and test commits
- **Iteration 2 range**: `2b59cbaf..01a31c9a` (spec addition a1e5aee6, fixes cd7a2bb0..01a31c9a)
- **Iteration 3 range**: `20292685..bb295856` (verify warnings W1, W2: tests only)

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Final gate on `01a31c9a`: `bun run check` exit 0 (typecheck incl. svelte-check 0 errors, lint, format:check, `bun test` 6108 pass / 0 fail, web build).

---

## Contract deviations

- `BaseRunView` / `UnitsView.units[].baseRun` (public, user decision 2026-12-15): was `VerifyResult & { state: "running" | "finished" }` (optional), which forced an `outcome` on a running run; now required `{ state: "missing" } | { state: "running"; runId } | { state: "finished"; result: VerifyResult }`, a lifecycle union where each state carries only its own data. Recorded in plan.md.
- `VerifyRunListing` (internal): union by `state`; a running listing has no `result`.
- `VerifyResult.runId` (internal): optional; a Verify run that never started (runner refused) has no run id instead of a fake one.
- Domain decide functions (internal): take service-shaped facts (`decideFinish` takes the already-run unit run, merge and change run; `decideApplyAmendment` takes digest, new id, advice, `restartFrom`, `doneNames`, `known` from the caller); `open-amendment` follow-up variant unused; `buildIssues` ignores dropped units; `deriveStatuses`, `UnitView`, `UnitsView` types added.
- `createUnitsService` (internal, transitional): returned a partial service during Tasks 5–6; complete since Task 7. Minimal `listUnits` landed in Task 5 instead of Task 7.
- Effect-command mutex (internal): keyed by the identity of the service `deps` object; composition shares one deps object (`UnitsDepsToken`) between the service and `attachUnitsLifecycle`.
- Receipt actor (internal): derived from `sessionId` (`agent` when given, else `application`); `UnitsService` ctx has no actor field.
- `VerifyRunsDeps` (web adapter, internal): takes a required `logger`.
- `AppAdapters.unitsExitCheck` (web, internal; user decision while merging main): optional replacement of the units exit check, used only by the dev fixtures.
- Migration name (internal): `202612270000_units_create_tables` (was `202612250000_…`, renamed to sort after main's migrations).
- `packages/repo-git/src/index.ts` (internal): extra exports used by the web adapters; `changeRef` in `main-session-request.ts` exported and reused by `change-refs.ts`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `c5b6f3c8..a65f56e8` | approved (minor title fix) | n/a |
| Task 2 | sequential | `a65f56e8..51ba7894` | approved after 1 fix round | n/a |
| Task 3 | sequential | `51ba7894..bf8d7585` | approved after 1 fix round | n/a |
| Task 4 | sequential | `bf8d7585..f10d6889` | approved | n/a |
| Task 5 | sequential | `f10d6889..66cd6113` | approved | n/a |
| Task 6 | sequential | `66cd6113..25e19681` | approved | n/a |
| Task 7 | sequential | `25e19681..6c29c513` | approved after 1 fix round (user contract decision) | n/a |
| Task 8 | sequential | `6c29c513..3acfb321` | approved | n/a |
| Final review fix wave | sequential | `3acfb321..f2b2f91a` | all findings addressed | n/a |
| Iteration 2 follow-up | sequential | `a1e5aee6..01a31c9a` | approved, 1 minor fix round | n/a |
| Iteration 3 verify warnings | sequential | `20292685..bb295856` | approved | n/a |

---

## Notes

- Task 8's first implementer was stopped by the user after the code was written and before the commit; the controller ran the full gate on the tree, a second implementer committed it and wrote the report. No TDD RED evidence exists for Task 8; Task 5 tests were written after the code and backed by 15 mutation checks.
- Iteration 2 (user-approved, before verify): spec "Unit contract" gained "Removed requirement cannot be covered" (a1e5aee6); `ChangeSpec.known` now comes from the docs with the delta applied; done-unit worktrees are cleaned best effort on start, finish and amendments (recovers a crash after a green finish); the lock records the change's current phase and iteration as a consistent pair (`change.phase-entered` carries no iteration); the fake repository rejects a receipt of an unknown unit like SQLite; guard tests added (isPlanSide, missing digest, orphan warn logged once, rejecting cancel, continueStuck on reloaded state).
- Iteration 3 (user-approved, after verify iteration 2): W1 — test for scenario "Refused finish is traced" (span `units.finish` with `change.id`, `unit.id`, `error.code: dirty-worktree`), passed first run, no code change; W2 — design.md D12 adapters audited point by point against `unit-advisor.ts`, `unit-requests.ts`, `unit-workspace.ts`, `unit-verify-runs.ts`, `units-adapters.ts`: no mismatch; the only untested behaviour (`changeRefsOf`, refs from the clone path) got a test. Base-run command matching uses the same `redactAndTail(…, Infinity)` as the runner (`packages/repo-git/src/verify/context.ts:41`).
- Merge of `origin/main` into the feature branch (after finalize, PR #208 conflicted): text conflicts in `compose.ts` and `wire.ts` resolved by keeping both sides (units and notifications); `DecisionContext` gained `triggers` on main (`unit-advisor.ts` passes `[]`); the units migration was renamed `202612270000_units_create_tables` to stay after main's `202612260000_inputs_ack_line`; the dev board fixtures (from main) walk changes through every phase without units, so the composition gained an optional `unitsExitCheck` adapter (user decision) that the fixtures replace with a check reporting no issue; the `composition-root` delta was rebuilt on main's living requirement (notification scenarios kept) with a new scenario "Units exit check can be replaced". `bun run check` after the merge: exit 0, 6475 pass / 0 fail.
- Accepted and not fixed: cycle check worst case O(V·E) (at most 8 units); gather re-runs consume ids and advisor calls on a lost-version retry.
---

## Next step

Run `/opsx-verify`.
