# Retrospective

## Wins

- Reproducing first paid off: #388 and #371 were both shown on the old code before they were changed (`apply.md`, "Reproduced defects").
- The reviews of the specs and the plan found design errors before any code existed: two successors through a port keyed by change, Inputs stranded on an earlier session, a deadlock in the recovery.
- Breaking the behaviour on purpose showed which tests proved nothing. One composition test started the step it wanted to prove.

## Misses

- The plan listed three public contract changes wrongly or not at all; the final review found them.
- A public type was extended in task 9 before the user had decided. The implementer had announced it in a progress update that the parent missed.
- The delta specs overlooked a living scenario of `scout-results` that the rule about closed work changes.
- The first verification pass read 15 of 99 changed scenarios and had to be repeated in three parts.
- An implementer deleted files in `/tmp` by a prefix that other sessions use (`apply.md`, "Incident").

## Plan deviations

- Task 9 conflicted with task 7 in `wire-reviews.ts`. The lane was kept and the resolution reviewed on its own, instead of redoing the task.
- The implementer task also drops its phase sections; the plan had no step for that.

## Skill and workflow compliance

- Several tests of tasks 6, 7, 9 and 12 were written after the code and checked by mutations afterwards.
- The code review gate, the public contract decisions and the brainstorm gate were all decided by the user.

## Surprises

- `Scope.dispose()` makes every later `resolve` throw, also for cached instances. A step that runs during disposal needs its services resolved before.
- A sleeping laptop looks like a flaky browser test. Long runs need `caffeinate`.
- A test of `repo-git` races with a parallel check; it is recorded in #467.

## Promote candidates

- For lanes: a temporary directory of their own, and no deletion by pattern.
- For plans: compare the Contracts table with the package exports before the plan is reviewed.
