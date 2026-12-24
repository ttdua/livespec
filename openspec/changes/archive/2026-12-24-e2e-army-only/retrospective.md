# Retrospective

## Wins

- No check was lost: 172 Playwright declarations map to 169 checks and 3 journeys, compared by script before anything was deleted.
- Running `e2e.yml` on the branch found a defect that no local run could show: a CI runner has no mouse, so hover styles stayed off.
- The reviews found checks that could pass without testing anything, such as a request count that stops growing at 2,000.

## Misses

- A clean-up command stopped the owner's Docker engine, because it killed whatever held a port. Later steps stopped only processes they had started, by recorded pid.
- The first long recordings gave no visible progress, so a running job looked stuck and was stopped twice.
- One overnight recording failed because the machine slept. Long runs now use `caffeinate`.

## Plan deviations

- `openPage`, its guard, `--bypass-lock` and the mouse flag were not planned. The reasons are in `apply.md`.
- `04-change-briefs.md` was edited by hand, because its generator cannot run.

## Skill and workflow compliance

- Every task had its own review, and the whole branch had a final one.
- The scenarios that need a running app were run again during verify.

## Surprises

- `screen.navigate` resolves before the app has hydrated, so a recording could take the page load for an effect of the step.
- Verify reproduced #331, a product bug that existed before this change: one extra `getBoard` request after an action.

## Promote candidates

- Run `e2e.yml` on a branch before the merge when the browser setup changes.
- Never stop a process by port.
