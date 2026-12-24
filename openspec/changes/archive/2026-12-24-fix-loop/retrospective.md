# Retrospective: fix-loop

## Wins

- Ten lanes, each implemented and reviewed by separate agents, merged without a rework of the package split.
- The final whole-branch review found two defects that every task review had missed. Both were reproduced through the wired app before they were fixed.
- The first verification found a gap in the spec itself: a review range that could be empty in a new phase.

## Misses

- The units cleanup deleted unmerged commits once a round could be open while its finding was closed. No task owned the interaction between `units` and the loop.
- `candidates()` of the model pools hides busy models. The design assumed it listed every eligible one, which cost task 6 three fix rounds.
- Parts of tasks 8, 9 and 10 were written before their tests; the tests were checked afterwards by removing the behaviour.

## Plan deviations

See "Contract deviations" in `apply.md`. The public ones are `ModelPools.eligibleModels`, `roundFourShortlist` and `LoopRound.phaseId`.

## Skill/workflow compliance

- Every lane passed its review before it was merged; no hook was bypassed.
- One public export (`roundFourShortlist`) was added before the user was asked, and confirmed afterwards.
- The code review gate was approved by the user.

## Surprises

- Closing a finding during its fix round leaves the round's commits with no way to merge (#370). The status order behind it is older than this change.

## Promote candidates

- For a change that spans packages, plan one review of the cross-package states, not only of each task.
