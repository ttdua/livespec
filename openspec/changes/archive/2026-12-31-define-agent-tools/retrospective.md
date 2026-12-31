# Retrospective

## Wins

- The final whole-branch review found a hole that no task review could see: an open Define gate could be approved after its delta became invalid or empty. It was reproduced before the fix.
- Two runs with a real agent found what scripted agents cannot: no tool said what a reference looks like, and later that a new change has no reference to copy yet.
- Checking the guard inside the transaction of the write was decided in the design, so the lanes did not have to rework it.

## Misses

- The plan did not list every export that other packages needed; the user confirmed them after the fact (`plan.md`, "Supporting exports").
- The first verification found one warning and four suggestions that the task reviews had passed, among them tests that asserted less than their scenario.
- A refusal for open findings did not name them, although the spec said so.

## Plan deviations

- The check on approval (`gate-conditions-unmet`) was added after the final review, as a decision of the user.
- The development fixtures approve gates of changes without content, so they needed a seam of their own.

## Skill and workflow compliance

- Every gate and public contract decision was made by the user.
- Some tests were written after the code; the task reports name them.
- Small findings of passed reviews and the last tool hint were read by the parent only.

## Surprises

- An agent start fails with `ENOENT` when the environment is not passed on.
- "Merged on the forge during a push" reaches its 5 s limit on a loaded machine, on the unchanged base too.

## Promote candidates

- Run a real agent once before the final review, not after it: tool descriptions can only be tested that way.
- When a scenario has several THEN parts, let the task review name the assertion of each part.
