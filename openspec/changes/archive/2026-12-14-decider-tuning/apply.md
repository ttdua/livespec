# Apply Receipt

**Change**: `decider-tuning`
**Iteration**: `1`
**Applied at**: `2026-12-14T10:24Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer and final reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.decider-tuning`
- **Worktree branch**: `decider-tuning`
- **Feature branch**: `change/decider-tuning`
- **Base branch**: `main`

---

## Commits

- **Range**: `29024439..9f71e8c9` (from the step 0 scaffold commit; this receipt commit follows)
- **Count**: `25` (including 5 lane merges)

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `StateAction` (internal): gains `at?: Date` for the instant of a `pending` record (Task 5).
- Domain guard/revert units (internal): `guard` returns `{ holds, reason?, snapshot }`; `cooldownLeft` takes instants; `planMarginCheck` split from `planMargin` and may return `skip`; `lower-due` carries `pairs`; `stateOf` in `domain/tuning/state.ts`; extra files `revert-check.ts`, `cut-set-step.ts` keep `planStep` composition-only (Task 5).
- Tuning queue (internal): adds `run(fn)` so undo, owner edits and `setTargets` are serialised with steps; extra server files `tuning-types.ts`, `tuning-entries.ts`, `tuning-state-book.ts` (Task 7).
- `TuningLifecycleToken` (internal): `{ detach(); idle() }` instead of `{ detach }`, so disposal drains the queue (Task 8).
- `TuningOverview` (public, additive): each `ModeOverview.states` element gains optional `blocked?: { reason: string }` (e.g. `cooldown: 60 samples left`), required by spec › Tuning overview ("block … states, each with its reason"). User decision 2026-12-14: accepted as is.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `decider-tuning--task-1` | `29024439..2afc267e` | Spec ✅ · Approved | `025595e2` |
| 2 | `decider-tuning--task-2` | `29024439..fd22f934` | Spec ✅ · Approved | `468c28f5` |
| 3 | `decider-tuning--task-3` | `29024439..bf2d0039` | Approved after 1 fix round | `24b69717` |
| 4 | sequential | `2a68e3db..36f79e9c` | Spec ✅ · Approved | — |
| 5 | `decider-tuning--task-5` | `d38bf2db..76aba77e` | Approved after 1 fix round | `55e134f1` |
| 6 | `decider-tuning--task-6` | `d38bf2db..cfebd029` | Spec ✅ · Approved | `d44594ee` |
| 7 | sequential | `e5c3fb57..b81b4adc` | Spec ✅ · Approved | — |
| 8 | sequential | `64920b80..459a8436` | Spec ✅ · Approved | — |

Final whole-branch review (`29024439..eceac6be`): approve with fixes; one fix wave `eceac6be..edb86bec` (overview blocked state, band EPS, strict policy validation, undo clears awaitingCheck, two scenario-named tests); scoped re-review: all addressed.

Validation: `bun run check` fresh after the fix wave: typecheck, lint, format, 5245 pass / 0 fail, build done.

Deferred minors and debt (not blocking): T2 `groupsBy` naming, `localeCompare`, test helper params, file split; T3 bad stored role/milestone_kind untested; T4 creation-level comment, margin exact-share test, frontier-below-target test; T5 inline `states.find` in `refusedOutcome`, guard/revert missing-rounds asymmetry; T6 memory vs SQLite divergences (duplicate history id, state order, undefined fields), bare valibot error on bad target mode, migration literal order; T7 undo `RECENT=50` window, `setTargets` two writes (`TuningWrite` lacks targets), refused commit in undo mapped to `not-latest`; T8 seed test asserts count only, `Bun.sleep` in drain test, `Group<K>` derivation; final: `lower-margin` blocked reason untested, guard scenario test covers holds path only, purity test overlaps existing invariant, `DeciderStore` ~30 methods (extract a `TuningStore` port), a waiting revert check re-reads quality each decision.

---

## Next step

Run `/opsx-verify`.
