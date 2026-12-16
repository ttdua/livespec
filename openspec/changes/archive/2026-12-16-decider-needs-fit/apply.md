# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `decider-needs-fit`
**Iteration**: `2`
**Applied at**: `2026-12-16 11:00`
**Executor**: iteration 1 `subagent-driven-development` (implementer `superspec.implementer`, task and final reviewer `superspec.task-reviewer`); iteration 2 `executing-plans` inline in the parent session (test-only edits and one internal refactor, TDD by hand)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.decider-needs-fit`
- **Worktree branch**: `decider-needs-fit`
- **Feature branch**: `change/decider-needs-fit`
- **Base branch**: `main`

---

## Commits

- **Range**: `5273971c..HEAD` (scaffold commit on the feature branch to this receipt's commit; implementation `040aeea9`, `e4be8dbe`, `b374a6bb`; iteration 2 `d22e1f81`; task ticks and receipts)
- **Count**: `10` (9 before this receipt, plus this receipt)

---

## Tasks

- **Completed**: `10 of 10` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `5273971c..040aeea9` | Needs fixes → ruled: the one Important finding (candidate efforts may hold `max` at the port) is addressed at the wire in Task 3 | n/a |
| Task 2 | sequential | `1a57b5cf..e4be8dbe` | Approved | n/a |
| Task 3 | sequential | `ad330f47..b374a6bb` | Approved | n/a |

Final whole-branch review over `5273971c..059e4ae7`: ready to proceed, no Critical or Important findings.

Rulings:
- The three tasks ran sequentially in one worktree, with no lane worktrees, because the tasks are small. If that was wrong, the only cost is wall time.
- Task 1, the `max` effort at the port: effort filtering lives at the wire (`candidate-facts.ts` with `offerableEfforts`, tested with a mixed list and with `max` alone). The port request is internal; neither the rules nor `session-choice.ts` reads candidate efforts. The final review confirmed this is harmless. If it is wrong, the fix is one filter in `requests.ts`.

Deferred minors (the final review judged each one acceptable to leave):
- `launch.test.ts` casts efforts as `string[]`.
- `rubric.test.ts` checks the focus with `toContain` only.
- The acceptance test does not assert the tier `broad`.
- `fit` is computed twice, in `candidateState` and in `modelQuestion`.
- The three-questions test compares sorted keys.
- The spec scenario "Candidates pass through unchanged" is covered by `wire.test.ts` "session state holds profile, …", "Fit does not reorder the candidates" and `decisions.test.ts` "candidates pass through unchanged and in order"; no test carries the exact scenario name.

---

## Iteration 2

Trigger: verify iteration 1 was PASS_WITH_WARNINGS with three suggestions; the owner chose to address them before finalize.

- `d22e1f81` (range `e7da9e29..d22e1f81`):
  - `domain/wire.test.ts`: new test "Candidates pass through unchanged". It asserts every candidate state in order, three candidates, and covers a known and an unknown score source, a known and an unknown cost, and known and unknown efforts. A mutation that reverses the candidates makes it fail.
  - `server/system-one-session.test.ts`: the acceptance test also asserts tier `broad`.
  - `domain/model-question.ts`: the option facts (`id`, `tier`, `cost`, `fit`) come from `candidateState`, so `fit` has a single source. This is a refactor covered by "Option describes the candidate".
  - `session-pool/src/server/launch.test.ts`: the efforts cast uses `Effort[]`.
- Checks: `bun test packages/decider-system-one packages/session-pool/src/server/launch.test.ts` gave 634 pass and 0 fail; `bun run typecheck`, `bun run lint` and `bun run format:check` all exited 0.
- Not done, on purpose: tightening the `rubric.test.ts` focus check, because the fingerprint already pins the text; the sorted keys in the three-questions test, because key order is not part of the contract.

## Next step

Run `/opsx-verify`.
