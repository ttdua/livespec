# Retrospective

## Wins

- The cases of #456 were reproduced on the wired app before the design was written. They showed that one rule, checks inside the transaction of the answer, solves all of them.
- The independent verifier found what the task reviews and the final review had passed: the raw text of a gate could hide a changed reference.
- A run with a real agent proved that names, priority, notes and comments reach their receivers.

## Misses

- The cause of that defect was a ruling of the parent in Task 7: references were replaced by their labels before the texts were compared. It was made to keep ids off the screen, and nobody asked what else it hid.
- The first fix paired lines too narrowly, the second had two regressions. Pairing was designed in the third iteration, not before the first.
- A scenario asked the board for a priority it never showed. The spec review compared it with no living spec of the board.

## Plan deviations

- Three apply iterations instead of one; iterations 2 and 3 changed only the raw text, tests and documents.
- Task 10 was split: the implementer wrote journeys and documents, the parent ran the full gate and the real agent.

## Skill and workflow compliance

- Every gate was decided by the user.
- The parent twice started dependent steps in parallel: Task 6 was merged while its correction was still being written, and Task 9 was dispatched before its worktree existed. Both were noticed and repaired.
- Some small fixes of passed reviews were read by the parent only; `apply.md` names them.

## Surprises

- Recordings of timelines hold the version of the prompt set, so a change of a skill text makes them stale.
- Full browser replays take about 25 minutes. Running them in every task cost hours.
- `tests/repo/lint-skip.test.ts` can fail on a busy machine, also without this change.

## Promote candidates

- When a view transforms content before comparing it, ask in the review which differences the transformation removes.
- Tasks replay only the browser files they touch; one full replay at the end.
- Compare a scenario that names another screen with the living spec of that screen.
