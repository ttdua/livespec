# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `outbox-platform`
**Iteration**: `2`
**Applied at**: `2026-12-21 03:45` (UTC) (iteration 1 at `2026-12-21 03:09`)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task review and final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.outbox-platform`
- **Worktree branch**: `outbox-platform`
- **Feature branch**: `outbox-platform` (the session already ran in a Worktrunk worktree on this branch, so the worktree branch and the feature branch are the same; finalize has no separate merge step and pushes this branch for the PR)
- **Base branch**: `main`

---

## Commits

- **Range**: `06493297..8a3da9aa` (this receipt's commit follows; `06493297` is the step 0 artifact commit; merge base with `main` is `3e7542b9`; iteration 1 `06493297..eb504bac` plus receipt `132cf528`, iteration 2 polish `8a3da9aa`)
- **Count**: `13` (including one lane merge)

---

## Tasks

- **Completed**: `21 of 21` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none (Task 5 added internal helpers without changing a contract: `domain/retention-options.ts`, `FailedEffectRow.svelte`, `retryFailedEffect.for(String(id))` because `form.for` takes a string key)

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `06493297..24481fee` | Approved | — |
| Task 2 | `sequential` | `4b848810..a6dce5f9` | Approved | — |
| Task 3 | `outbox-platform--task-3` | `06493297..a38b61b1` | Approved | `2e7e0907` |
| Task 4 | `sequential` | `55c3d07b..191fcc58` | Approved | — |
| Task 5 | `sequential` | `7f4643bc..a8931909` | Approved | — |
| Final review fix wave | `sequential` | `556f5c2c..eb504bac` | Re-review: all 8 findings addressed | — |
| Iteration 2 polish | `sequential` | `132cf528..8a3da9aa` | Re-review: all 5 items addressed | — |

---

## Review and evidence

- Final whole-branch review (`3e7542b9..556f5c2c`): Ready to merge with fixes (1 Important: `startEffects` read failed effects through the dev-decorated service; 9 Minor). Fix wave `eb504bac` addressed the Important and 7 Minor items; re-review found no open findings.
- Gate at `eb504bac` (implementer run): `bun run check` pass; `bun run test:journeys:replay` 175/175 pass.
- Rulings: accept Task 4 tests written after the implementation, with RED shown by mutating the commit listener (cost if wrong: an edge in duplicate-kind or retry tests never seen failing).
- Iteration 2 (user decision after iteration 1): fixed the deferred minors in this change: one source for the retention choices and default (`DEFAULT_OUTBOX_RETENTION_DAYS`, message, picklist and options derived from `OUTBOX_RETENTION_CHOICES`), one day constant, known-keys `Set`, a `7.5` refusal test (passes on existing code, pins behaviour), a counting scheduler in the wake test, the stop test asserting nothing is pending, the throwing-listener test asserting the committed row, `toThrow` for the duplicate kind, and a doc line on double attach. `bun run check` pass at `8a3da9aa` (8001 pass, 0 fail).
- Deferred to issue #267 (`periodic-task`): `guarded()` can reject if a custom scheduler throws; fixed together with one daily task runner shared with the usage sweep.
- Not done, by decision: double attach of one listener object (one caller attaches once; documented); Task 4 tests-after-implementation and the Task 5 spike as a test (process, nothing left in code).
- Noted, not changed: `retention-options.ts` and `app-settings.schema.ts` value-import the `@livespec/projects` root into client code; server modules are tree-shaken (client bundle has no `bun:sqlite`/`node:` strings). Same pattern as `@livespec/references`, `@livespec/durable-docs` and `@livespec/orchestrator` imports in other `features/*/domain` files; a repo-wide client-bundle guard is tracked in issue #268 (`client-bundle-guard`), not fixed here.
- Environment note: journey replay needed `chmod -R u+w .e2e/data` once to clear a read-only `.e2e/data/skills` from an earlier run (local only, ignored output).

---

## Next step

Run `/opsx-verify`.
