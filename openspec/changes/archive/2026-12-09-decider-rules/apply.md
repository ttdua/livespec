# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `decider-rules`
**Iteration**: `1`
**Applied at**: `2026-12-09 04:20`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and final reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.decider-rules`
- **Worktree branch**: `decider-rules`
- **Feature branch**: `change/decider-rules`
- **Base branch**: `main`

---

## Commits

- **Range**: `7e40225..<receipt commit>` (implementation `7e40225..ba9b8a0`, plus this receipt commit)
- **Count**: `20` (19 before the receipt: 11 code commits, 8 tasks.md tick commits, then the receipt)

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

- `ChooseModelInput`, `BuildModeInput`: new public type exports, added in the final-review fix wave. They name the existing parameter types of `chooseModel` and `decideBuildMode`, with no shape change. Recorded in plan.md Contracts.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `7e40225..7492b84` | Approved | n/a (sequential) |
| 2 | sequential | `da8d415..0e5f7ea` | Approved after fix round 1 (additive file inference) | n/a |
| 3 | sequential | `4a146b7..c864390` | Approved | n/a |
| 4 | sequential | `2a6835a..569acf6` | Approved | n/a |
| 5 | sequential | `77d7626..89bcba0` | Approved | n/a |
| 6 | sequential | `89bcba0..c172a98` | Approved | n/a |
| 7 | sequential | `a7983fc..1ab290a` | Approved | n/a |
| 8 | sequential | `a820ca9..33d25f3` | Approved | n/a |
| 9 | sequential | `136275f..3d13ef5` | Approved | n/a |
| final | sequential | `7e40225..c273796`, then the fix wave `c273796..ba9b8a0` | With fixes → fix wave re-review Approved (round-four effort clamp when the offer and the model share no level) | n/a |

---

## Validation (fresh, at ba9b8a0)

- `bun run lint`: pass. `bun run format:check`: pass. `bun run build`: pass.
- `bun run test`: 2889 pass, 0 fail (340 files).
- `bun run typecheck`: one error, `tests/web/composition/github-forge.test.ts(29)` (`AppAdapters` is missing the verify fakes). It already exists on the base `b258264`, outside this change, and `main` fixes it in `d9aecbe` (#124). Because of it, `bun run check` stops at typecheck until the branch takes `main`. Finalize should merge or rebase onto `main` before the PR's CI.

## Rulings (from the SDD ledger)

- The `roundFourOffer` parameter is named `implementerTier`, while the `Work` field is `previousTier`. The names differ by role and the types are the same. If wrong: a rename.
- The pre-existing typecheck error is not fixed on this branch, and `main` is not merged here. If wrong: finalize must merge `main` before CI.
- Final review: when the round-four offer and the model share no effort, the clamp falls back to the model's own efforts. If wrong: a round-four session runs one level below `xhigh` on such a model.

Deferred minors, accepted by the final reviewer:
- The tier-rank helper is duplicated in `choose-model.ts` and `fix-loop.ts`.
- `walk(usableOnly)` takes a boolean flag.
- The tests cast `ModelRef` values.
- There are no boundary rows for build mode (`mainFit` 0.6, context 0.59).
- There is no positive test that `frontier` is kept when the switch is on.

---

## Next step

Run `/opsx-verify`.
