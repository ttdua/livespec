# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `decider-work-brief`
**Iteration**: `1`
**Applied at**: `2026-12-14 22:15`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.decider-work-brief`
- **Worktree branch**: `decider-work-brief`
- **Feature branch**: `change/decider-work-brief`
- **Base branch**: `main`

---

## Commits

- **Range**: `b582736b..e671cb91` (this receipt is committed after it)
- **Count**: `22`

---

## Tasks

- **Completed**: `23 of 23` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `System One session state` (`state.facts`): the plan's Contracts row named the fix-round field `attempt`; the spec scenario "Fix round sent in words" and the rest of the row say fix round. Implemented as `facts.fixRound` in words; plan.md corrected (`bf9b32ea`). Internal wording fix, no user decision needed.
- `readLevels` / Score reading (internal): returns `Partial<Record<T, number>>` probabilities, because the lint rule forbids the type assertions the plan's full `Record` shape would need. Score reading lives in `domain/score-answer.ts` and shared answer helpers in `domain/answers.ts` to keep `wire.ts` under 400 lines.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `b582736b..291be9a3` | approved | n/a |
| 2 | sequential | `ba26aee9..34cdac4a` | approved | n/a |
| 3 | sequential | `e1537970..f56dfbf0` | approved after fix round 1 | n/a |
| 4 | sequential | `7e92fe8e..5fb03a4b` | approved | n/a |
| 5 | sequential | `f0f605c2..bea1cd02` | approved | n/a |
| 6 | sequential | `09029dd4..0cd66ada` | approved | n/a |
| 7 | sequential | `5cbc19d7..e414c931` | approved; gate fix re-review addressed | n/a |
| 8 | sequential | `1b7bf12c..18b3ebb7` | final whole-branch review: ready to merge | n/a |
| fix wave (review minors) | sequential | `cdac6892..e671cb91` | re-reviews: all addressed, no new findings | n/a |

---

## Validation

- `bun run check` at `e671cb91`: exit 0 (typecheck, lint, format:check, 5635 pass / 3 skip / 0 fail, build).
- Real-stack probe (Task 8.2): decider list on a SQLite deciders store → `createSystemOneDecider` → HTTPS POST `https://api.typesafe.ai/v1/systemone`, model `jev-latest` (answered by `jev-1.14.0`).
  - Request state held `workProfile`, `work` (change-main brief), `facts`, mode, candidates, `riskSignals`; no `targetMix`. Question types: `tier` score, `model` choice, `effort` score, levels as `{what, not_for, examples}`.
  - `fix-readme-typo` → tier `basic`, effort `low`; record rubric version 1, brief length 139, tier score 0, effort score 0.
  - `migrate-sessions-store` → tier `deep`, effort `xhigh`; record rubric version 1, brief length 381, tier score 1.89, effort score 2.01.
  - Neither record holds the brief text.
- Limitation: the full UI flow (start a change in the dev server → pool launch → ACP agent) was not run; it needs a cloned project, a pinned pack and a live ACP agent. Fallback evidence: session-pool tests on SQLite (open stores the bounded brief, replace and recovery keep it, launch sends brief and facts) and `tests/web/composition/main-session-request.test.ts` (the opener builds the change brief).

## Review minors

Fixed in the fix wave (`3f7fae18`, `e671cb91`), at the owner's request before verify:
- stored briefs tolerate unknown keys (`v.object`), so a rollback after a newer brief field still resumes; a wrong field type still fails as a corrupt row;
- an unsolicited `tier` answer when no tier is offered is ignored, not invalid;
- `brief.test.ts` asserts the Shaping source bounds; the test cast is replaced by narrowing;
- `isCurrentRubric` renamed `isCurrentSessionDecision`; the mutable `Cut` class replaced by pure folds; brief fields typed per kind (a misspelled or cross-kind key fails typecheck);
- import order tidied.

Kept by ruling: `parse-stored.ts` `countColumn` accepts negative or fractional numbers, like every other count column of the deciders store; only this code writes it. Tightening one column alone would split the store's style.

---

## Next step

Run `/opsx-verify`.
