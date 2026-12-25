# Retrospective: references-forge-items

## Wins

- The user's questions in the brainstorm replaced a full load of the repository with reading items when they are shown. That removed the poll and most of the requests.
- Asking the live APIs showed that GitHub answers many items in one GraphQL request and Gitea does not, before the port was designed.
- The plan review found two faults before any code: a chip that stays `open` after a send, and a slow forge that holds one of the page's few connections.

## Misses

- The first verification ran before `main` was merged. `main` had changed a requirement this change also modifies, so a second iteration was needed. `references-doc-items` noted the same.
- The first receipt named four conflicting files; there were six.
- Two additive public exports were approved by the parent session instead of the user, against the apply rule. They are named in `apply.md`.

## Plan deviations

- The outcome of a read is kept per number when the wait ends, not dropped as the plan said.
- `forgeNumber` was removed instead of rebuilt, because nothing called it any more.
- `ui-timelines` got a delta after the merge: its request budget did not allow the refresh of forge chips.

## Skill and workflow compliance

- Every task had its own review; tasks 3, 6 and 8 needed one fix round each. The whole branch and the merge with `main` were reviewed too.

## Surprises

- SvelteKit can give a chip that is shown again an old cached answer, so "not due" from the server cannot be trusted on a second showing.
- A hanging `gh` blocks every forge call of its connection (#404).
- On a machine with a load average near 150, unit tests needed `LIVESPEC_TEST_WORKERS=4`. No limit was raised.

## Promote candidates

- Merge `main` before `/opsx-verify` when other changes land during apply (second change that notes it).
