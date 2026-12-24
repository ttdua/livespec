# Retrospective: unit-stuck-rules

## Wins

- Five issues shared one cause: acting on facts that are out of date. Handling them together avoided changing the same files five times.
- The withdrawal sits in one place, the shared commit. Every way a unit loses its Stuck request (end of the episode, edit, drop, plan rewrite, `continue`) follows it.
- Both new tests through the whole app passed at once. Each was then shown to fail with the behaviour removed.

## Misses

- The first spec promised that an answer of an earlier episode never counts, although the approved brainstorm names a case where it does. The spec review found it.
- An edit approved between the closing of the finding and the episode check kept the old request. The plan and the task reviews missed it; the final review found it.
- After that fix the spec was behind the code until the verification.

## Plan deviations

- Added: a test for a change that cannot be read during the episode check.
- Added after the final review: every applied edit gives up the Stuck request, not only an edit of a stuck unit.

No contract differs from the plan.

## Skill/workflow compliance

- Every task passed its review before it was merged or the next one started; no hook was bypassed.
- The parent committed twice while an implementer was working in the same worktree. One tick of `tasks.md` landed in the implementer's commit; no content was lost.
- The code review gate was approved by the user.

## Surprises

- `task check` failed twice on tests of packages this change does not touch, and passed when repeated (#314, #272).
- The working skill tells the agent to raise Stuck requests that the application already raises (recorded in #40).

## Promote candidates

- The parent makes no commit in a worktree while an implementer works there.
- After a fix wave that changes behaviour, compare the delta spec with the code before the verification.
