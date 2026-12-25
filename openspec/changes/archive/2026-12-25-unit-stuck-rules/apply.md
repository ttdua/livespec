# Apply Receipt

**Change**: `unit-stuck-rules`
**Iteration**: `1`
**Applied at**: `2026-12-24T18:39:30Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.unit-stuck-rules`
- **Worktree branch**: `unit-stuck-rules`
- **Feature branch**: `change/unit-stuck-rules` (created at the step 0 commit `66989bed`, because the session already ran in the worktree of branch `unit-stuck-rules`)
- **Base branch**: `main`

---

## Commits

- **Range**: `66989bed..c6ec901f` (this receipt follows it)
- **Count**: `17`, lane merges included
- `task check` on `c6ec901f`: the first run failed (exit 201) on the Rust test `steer_joins_text_blocks` of `pi-acp`, a 30 s frame timeout; the second run on the same commit passed (exit 0; 10243 unit tests pass, 4 skipped, 0 fail; Rust, Go and the web build pass). This branch changes nothing under `crates`.
- Final whole-branch review of `66989bed..3a3a5cd9`: approved with minor findings. Three were fixed in `e09a5625` and `c6ec901f`; the re-review of that range approved.

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `unit-stuck-rules--task-1` | `66989bed..800dd607` | approved, 2 doc minors fixed | `bc3302e5` |
| 2 | `unit-stuck-rules--task-2` | `66989bed..6def6b66` | approved, 1 test minor fixed | `6055f624` |
| 3 | `sequential` | `83ba1c4d..801e0606` | approved | none |
| 4 | `sequential` | `12b02042..d6dafa26` | approved, 1 minor fixed | none |
| 5 | `unit-stuck-rules--task-5` | `66989bed..c3a6387f` | PASS | `5731b236` |
| 6 | `sequential` | `d6dafa26..bf574677` | approved | none |

---

## Rulings

- Task 4 also tests a change that cannot be read during the episode check. Cost if wrong: one extra test.
- `units.resume` does not retry a failed check of a dropped unit that still holds a request id. Only ids stored before the update can be in that state, and the next change of the units or reviews checks them. Cost if wrong: one old request stays open until then.

---

## Notes for verify

- Found by the final review and fixed: an edit approved between the closing of the finding and the episode check kept the old request id. An applied edit now always gives it up.
- Commit `d6dafa26` also holds the tick of task group 4 in `tasks.md`.
- Open findings, not yet recorded outside this file:
  - `packages/prompts/src/core-skills/working.ts` tells the agent to call `report_stuck` for unit attempts, although the application raises that request. Proposed for #40, which adds that tool.
  - `steer_joins_text_blocks` (`crates/pi-acp/tests/steering.rs`) timed out once in `task check`. Proposed for #314.
  - Five composition test files repeat "read the content version, then answer". Proposed as a new issue for a shared test helper.
- Not changed: `Unreadable request row at start` has no timeout of its own, because `task test:unit` already runs with 30 s and 10 s would be stricter.

---

## Next step

Run `/opsx-verify`.
