# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `units-and-evidence`
**Iteration**: `1`
**Applied at**: `2026-12-15 12:40`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer` with the `requesting-code-review` method)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.units-and-evidence`
- **Worktree branch**: `units-and-evidence`
- **Feature branch**: `change/units-and-evidence`
- **Base branch**: `main`

---

## Commits

- **Range**: `c5b6f3c8..f2b2f91a` (plus this receipt commit)
- **Count**: `22`

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Final gate on `f2b2f91a`: `bun run check` exit 0 (typecheck incl. svelte-check 0 errors, lint, format:check, `bun test` 6095 pass / 0 fail, web build).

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

---

## Notes

- Task 8's first implementer was stopped by the user after the code was written and before the commit; the controller ran the full gate on the tree, a second implementer committed it and wrote the report. No TDD RED evidence exists for Task 8; Task 5 tests were written after the code and backed by 15 mutation checks.
- Deferred minors (not fixed, follow-up candidates): cycle check `grey.indexOf` O(depth) per edge; fake `appendReceipt` accepts an unknown unit while SQLite throws; worktree removal after a green finish is not retried after a crash; `lock` records the current phase rather than the event's; orphaned amendment warn can repeat on re-decide; `ChangeSpec.known` keeps requirements the delta removes; gather re-runs consume ids and advisor calls on retry; a few untested guards (isPlanSide, missing-digest throw, orphan warn, rejecting cancel).

---

## Next step

Run `/opsx-verify`.
