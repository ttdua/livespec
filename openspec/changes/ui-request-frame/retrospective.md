# Retrospective: ui-request-frame

## Wins

- One frame answers every request kind; a kind only registers its main view. Existing Shaping review, Stuck, Amendment and Scope requests became answerable without code of their own.
- Verification found a real defect that the task reviews had passed: opening a request over a chat with some of its chips sent up to 4 forge batches instead of 1 (fixed in iteration 2).

## Misses

- A comment on #249, written after the plan was made, was read only during finalize, after the owner's code review. It asked for the version of the prefilled chip, and the defect was real. It cost a third iteration and a second code review.

## Plan deviations

- Task 11 and a delta for `ui-chat` were added in iteration 3.
- `useChipRefresh` also reads held data again at the mount for timeline chips. `design.md` does not describe this; `apply.md` does.
- Other deviations are listed in `apply.md`.

## Skill/workflow compliance

- `main` was merged twice, not rebased, so reviewed commits keep their hashes.
- The second merge came after the owner's approval. Its conflicts were only in browser test support, so the code review was not opened again.
- No git hook was bypassed.

## Surprises

- SvelteKit sends an extra empty request for each repeated refresh of one batched query.
- `holdRoute` was changed on `main` twice while this change moved it, and conflicted both times.
- On a busy machine the journey `Project MCP opt-in / Opt out` failed once with `REPLAY_STALE`; the cause is not known (#360).

## Promote candidates

- Read the comments of the issue again before verify, not only when the plan is made.
