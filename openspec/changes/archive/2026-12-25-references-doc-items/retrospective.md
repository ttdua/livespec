# Retrospective: references-doc-items

## Wins

- Reading the publish path before the first question showed that an item source alone could not work: the events were published after the commit only. The design started from that fact.
- Mutation runs proved the two journeys that matter: without the version the prefilled chip says `changed`, and without the scenario mapping the chip opens nothing.
- The plan review found that every new capability would have read all living docs again.

## Misses

- The first verify found that main had moved in a way that made a spec sentence false (#391). Merging main before the first verify would have saved an iteration.
- The plan did not list the client import guard or the fixture type union, so two tasks stopped to ask.

## Plan deviations

- Task 6 was added in iteration 2, after the merge of #391.
- "Source of a scenario that is gone" got a journey; the plan had a unit test only.

## Skill and workflow compliance

- Every task had its own review, and both iterations had a whole-branch review. No contract deviation.

## Surprises

- Recording over a stale e2e entry acts twice: the entry must be deleted first.
- On a machine with a load average near 200, the e2e dev server and some unit tests ran out of time. `LIVESPEC_TEST_WORKERS=3` helped the unit tests; no limit was raised.

## Promote candidates

- Merge main before `/opsx-verify` when other changes land during apply.
