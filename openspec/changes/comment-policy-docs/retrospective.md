# Retrospective

## Wins

- The policy check reads only the `- Comments:` bullet. Several of its words occur elsewhere in `AGENTS.md`, so a search over the whole file could have passed without the policy.
- The owner saw the whole diff of the files outside the repository before anything was saved, and a backup exists.

## Misses

- The first scan listed fewer files than needed. Examples with justifying comments, and the sentence that lets narrower skills win, were found later, partly by the plan review.

## Plan deviations

- None in the steps. Task 2 had no reviewer of its own; the whole-branch review covered it.
- Finalize merged in the worktree that already holds the feature branch, not in the main checkout.

## Skill/workflow compliance

- Verify was run by the parent session, not by a separate verifier agent.

## Surprises

- The first commit was refused by the pre-commit typecheck, because dependencies were not installed in the new worktree.
- `lint/exceptions.json` takes only suppressions, so no plain comment can be approved until #285.

## Promote candidates

- None.
