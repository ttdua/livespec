# Retrospective

## Wins

- The version bug was only suspected from the code. The plan made its two journeys fail first, and they did, with `changed` on a chip just sent.
- Reviews of the documents found the false `No open …` texts of the redirect search before any code was written.

## Misses

- The parent told the user that the related panel says `Unavailable` when its read fails. That came from a reviewer's note and was wrong; it was corrected and is part of #432.
- The first test for the read order of `getShaping` caught only one of the two ways to break it. A second round made it independent of scheduling.

## Plan deviations

- The search states `Searching…` and `Search unavailable` were added after the brainstorm. Two technical checks cover them instead of journeys, because they need a held and a failed request.
- No contract deviation.

## Skill/workflow compliance

- Tasks 1 to 3 ran in parallel worktrees, each with its own review. The review of Task 4 was closed by the parent with fresh build evidence.

## Surprises

- The load of the machine (up to about 200) cost more time than the change. It caused start failures of the dev server and time-limit failures in tests this change does not touch.
- One of these was not only load: a clone test aborts after a fixed 300 ms, which can come before the clone starts (#272).

## Promote candidates

- Before a recording or a replay on a busy machine, wait for a lower load; a dev server that is not ready within 60 s runs no test at all.
