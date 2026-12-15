# Retrospective: decider-work-brief

## Wins
- The live System One run during verify proved the whole path: change start → pool launch on `pi-acp` → Jev Score questions with the structured brief → decision record with rubric version 1 and brief length 238.
- Jev separated two briefs clearly in the probe: a README typo got tier `basic` / effort `low` (scores 0 / 0), a store migration got `deep` / `xhigh` (1.89 / 2.01).
- Reading the System One docs before coding changed the design for the better: a structured JSON brief instead of markdown, Score questions for the ordered tier and effort scales.

## Misses
- Subagents ran with the session cwd set to the feature checkout, so Task 1's commit and report first landed in the wrong worktree; recovered by fast-forward and `reset --keep`, then every dispatch carried absolute paths.
- The whole-change gate found three test failures the task reviews could not see: a `toEqual` on the whole open request and composition fixtures that applied the new sessions migration before older modules' migrations.
- Requirements carrying tables failed `openspec validate --strict`; caught only at verify.

## Plan deviations
- `facts.attempt` in the plan's Contracts was a wording slip for the fix round; implemented as `facts.fixRound` in words.
- Score reading moved into `score-answer.ts` and `answers.ts` to keep `wire.ts` small; `readLevels` returns `Partial<Record>` because lint forbids the casts.
- A fix wave before verify (owner request): stored briefs tolerate unknown keys, unsolicited `tier` answers are ignored, brief fields typed per kind.
- Spec requirements split after verify to pass strict validation; no behaviour change.

## Skill/workflow compliance
- Brainstorm, final and code review gates were human-approved; internal spec and plan reviews ran before the gates.
- TDD evidence was partial on Task 3 (no separate RED run for `wire.test.ts`) and Task 6 (tests and code written in one pass); both flagged in the reports and covered by review.

## Surprises
- The first live run decided by `rules`: Jev asked for `broad`, the pool had only a `deep` model, so the empty-tier rule applied. The record keeps Jev's scores, so tuning still learns from it.
- `wt remove` reports a branch merged into the feature branch as unmerged, since it compares with `main`.

## Promote candidates
- Dispatch prompts for implementers in a separate worktree must pin the cwd and absolute paths from the start.
- Spec requirements should keep tables inside scenarios, so `--strict` passes without a later split.
