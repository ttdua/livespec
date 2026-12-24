# Retrospective

## Wins

- Every plan task was reviewed on its own, and the whole branch once more. The whole-branch review found what the task reviews could not: a migration name `main` had overtaken, and a hung command that froze the live updates of a page.
- Verification that read the code again found requirements that green tests had missed: rows without a kind (iteration 1), and a scout that lost its task in its label after a restart (iteration 3).
- Rewriting the Playwright checks for e2e Army lost no check; the review found each as strong as before or stronger.

## Misses

- Verification took four iterations, two of them `FAIL`.
- The parent caused some of the rework: a dispatch that limited `RichText` too much, a fix that made short secret paths visible in places, and two browser suites started at once in one worktree.
- The first migration name ignored the order across modules. It was renamed three times, because `main` kept adding migrations.

## Plan deviations

- Playwright went away on `main` while this change was open, so task 13 was done twice.
- `fix-loop` added the session state `resting` and cancelled review rounds, which the timelines had to learn after they were done.
- The contract deviations are in `apply.md`; the owner approved the public ones.

## Skill and workflow compliance

- Lanes, reviews and receipts followed the skills. The owner approved the code review gate in chat.
- Unpushed history was rewritten to drop unrelated text the recording model had put into a cache entry, and later to rebase onto `main`.

## Surprises

- The recording model several times appended adverts and text in other scripts to the `summary` of a cache entry. Four such entries are on `main` already (#360).
- On a busy machine, tests this change does not touch fail with timeouts. `task check` on the merged branch passed on the third run.
- An agent names files under the resolved working directory, so diff paths stayed absolute behind a symlink.

## Promote candidates

- Check the migration order against `main` right before every merge, by a script.
- Refuse committed cache entries with text outside the Latin script (#360).
- Say in the workflow which worktree is authoritative, so that a subagent does not stop to ask.
