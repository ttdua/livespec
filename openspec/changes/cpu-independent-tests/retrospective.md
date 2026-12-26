# Retrospective

## Wins

- Measuring first changed the design. The issue proposed a fake `cargo`, but `cargo metadata` took 0.03 to 0.10 s, while the first run of a script a test had just written took 0.26 s (median), and 1.6 s when 20 started together.
- `release-preflight.test.ts` went from about 3 to 5 s to under 0.5 s, and `project-hooks.test.ts` from 21 to 61 s to 11 to 18 s (prototype, three runs each).
- The cause of the "Restart delivers unread Inputs once" failure (#327) is known, with evidence that no Input is lost.

## Misses

- The first version of the write then exec scan took 6 to 9 times as long as a comparable guard. The task review asked for a measurement, and the parent made one only then.
- The first acceptance script would have passed its series without looking at tests outside the change. Two such tests failed later in full runs and had to be added as task 6.

## Plan deviations

- Task 6 was added after the first acceptance runs, with the user's approval.
- The scans see more forms than planned. The reasons are in `apply.md`, "Contract deviations".
- A write counts only for a later `chmod` in the same or an enclosing block. #428 added a test that would have been refused although it only reopens a folder.

## Skill and workflow compliance

- Three lanes ran in parallel worktrees, each reviewed before its merge.
- The first verify failed on a test outside the change and was recorded as FAIL. The user chose to run it again; the second run passed.
- Twice the parent read the branch, or committed to it, while a subagent was still writing. One commit had to be split before any push.

## Surprises

- `rev-parse --show-toplevel` runs before most `GitCli` commands: 88 of about 331 git processes in one shipping test (#441).

## Promote candidates

- Measure the time of a new repository guard against an existing one before review.
- Wait for a writing subagent to finish before any git command in its worktree.
