# Retrospective

## Wins

- The cause in #292 was inferred, not reproduced. Delaying the garbage line by 1 s reproduced it before any fix, and the same delay proved the fix.
- The wider guard led the final review to a second test of the same class: the late response test of the System One client. An 80 ms stall reproduced it.

## Misses

- The first allow-list reason for the late response test was wrong: it assumed the response timer starts after the deadline. The final review caught it.
- Findings were reported as having no tracking issue before GitHub was searched. #290 and #272 already covered two of them.
- `hook-env.test.ts` failed once because a test file was swapped while `task test:unit` was building in the same worktree. It was first reported as a possible flaky test.

## Plan deviations

- The code was written before the change was opened, once it was clear that the living spec had to change. Apply checked it against the base commit instead of writing it again.
- Step 9 and task 1.7 (the late response test) were added after the final review, with the user's approval.

## Skill/workflow compliance

- Apply, verify and finalize ran in the existing worktree on `bug/issue-292`, not on a branch named after the change. This was approved in the plan, and finalize used the pull request option of the escape hatch.

## Surprises

- R6 also reported five calls in the System One client tests, a package the issue does not mention.

## Promote candidates

- Do not change files in a worktree while a build or test task runs there.
- Search the issue tracker before calling a finding untracked.
