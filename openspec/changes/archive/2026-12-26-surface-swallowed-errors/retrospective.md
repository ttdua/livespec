# Retrospective: surface-swallowed-errors

## Wins

- Every site got one recorded outcome before any code was written, so the reviews compared the code with a table instead of arguing about each `catch`.
- Reviews of tests paid off: the first version of the new scenario tests could hang or leave a process on a busy machine (`3672812a`, fixed in `f66a4878`).

## Misses

- The first verification found five new scenarios asserted only in part. The task reviews had passed them, because the tests checked the log and not the outcome that must stay the same.
- Two silent handlers were missing from the tables of `design.md` until the verification.

## Plan deviations

- Task 11 and the capability `ship-and-merge` were added during apply, with the owner's approval, because #414 brought new swallowed errors to `main`.
- Task 11 has no final PASS from its reviewer. The open worry is that the text of a thrown value that is not an `Error` could reach the outbox `last_error`. It was kept: a scan of 69 throw sites found none that creates one.
- Two more silent sites in `pool-mutations.ts` were approved after the design.
- Verification ran twice: the first pass had warnings that were closed before finalize.

## Skill/workflow compliance

- `main` was merged, not rebased, so reviewed commits keep their hashes.
- Stray commit `36a7d196` was reverted by `35770c31`; the history was not rewritten.
- No git hook was bypassed.

## Surprises

- While this change was in progress, `main` gained new code of the kind it removes. Until the lint rule of #416 exists, only a scan finds that.
- The browser replay needed four runs on a busy machine and passed at once on a calmer one (#307).

## Promote candidates

- When a scenario says that an outcome does not change, assert the outcome as well as the log.
- A test that starts a process should clean it up in `onTestFinished`, which also runs after a timeout.
