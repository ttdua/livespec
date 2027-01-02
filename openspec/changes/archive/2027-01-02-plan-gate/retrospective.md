# Retrospective

## Wins

- The table "Who acts next" in the brainstorm made every wait a case with a trigger and a test. It also turned up waits outside this change, which went to #458 and #459.
- The final review over all tasks found what no task review could: a finished unit blocks the plan after a return from `build`. It went to #458 before the build tools exist.
- A real agent went from the Define gate to `build` with one round of requested changes, a pause and an edited approval.
- The verifiers compared sentences with code and found a missing notice, a wrong refusal code in the living spec and a contradiction about tags.

## Misses

- Several public contracts were missing from the Contracts table of the approved plan, so Tasks 4 and 6 stopped for the owner.
- The plan gave journeys to seven scenarios while the proposal promised one per user scenario. The reviews of the plan did not notice; the owner decided it at the end.
- An instruction of the parent in Task 7 made the tool refuse an empty scenario name, which a spec may hold. It cost a fix round.
- The merge script ticked the task of the full gate before the gate had run. It was reopened.

## Plan deviations

- Two apply iterations. The second changed one production file, tests and documents.
- Task 11 was split: the implementer wrote journeys and documents, the parent ran the real agent and the full gate.
- The fixes of the final review had a lane of their own.

## Skill and workflow compliance

- Every gate and every change of a public contract was decided by the user, except purely additive exports, which the user allowed in advance.
- A subagent ran `pkill -f pi-acp`, a pattern that could match processes of the user. The process list taken just before showed none.
- Two small commits with fixes of review minors (`86310f3d`, `a93d9640`) were not reviewed again; `apply.md` names them.

## Surprises

- The first attempts with a real agent failed in the scripts around it: a clone in the wrong folder and an environment that was not passed on.
- Load from other projects on the machine pushed tests over their 5 s limits. The same commits passed on a quieter machine.
- A label for screen readers made one recording stale.

## Promote candidates

- Before the plan gate, compare the Contracts table with every port the tasks touch.
- Before the plan gate, compare the list of journeys with the user scenarios of the specs.
- Briefs of subagents say that processes are stopped by PID, never by a name pattern.
