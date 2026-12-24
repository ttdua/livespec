# Retrospective: finish-after-finding-closed

## Wins

- The cause was one condition in the status derivation. Fixing it there also closed a gap the issue does not name: the change could leave the build phase while the round's commits were not merged.
- The plan review found, before any code was written, that a test would pick up the session of the closed implementer, and that a file outside the task's list would no longer type-check.
- Both halves of the change (status and finish, task text) had separate files and could be built at the same time.

## Misses

- The first proposal to the user named the order `stuck`, `running`, `done`. It would have made a unit that is green on its last round `stuck`. It was corrected when the brainstorm was written.
- The plan closed the finding before the commit in one test, while the spec has the commit first. Two plan reviews missed it; the task review found it.

## Plan deviations

- The order in that test, corrected in `plan.md`.
- One added test: open findings of another unit's own review do not count.
- The message of `unit-not-running` was changed after the final review, with the user's approval.

No contract differs from the plan.

## Skill/workflow compliance

- Every task passed its review before the next step; no hook was bypassed.
- The first review of task 1 had not opened the diff it was given. Its result was not accepted and the review was repeated.
- The code review gate was approved by the user.

## Surprises

- The units and the fix loop count open findings by different rules: the units also count every open finding of the unit's own reviews. The task text has to follow the units (design D5).
- `task check` failed once in Rust tests this change does not touch, on a very busy machine (#385).
- A finish does not see a finding that arrives while it runs `Verify` (#386).

## Promote candidates

- Give reviewers absolute paths for git-ignored review packages, and ask them to stop when one cannot be read.
