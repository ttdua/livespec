# Retrospective

## Wins

- Reviews before the code found design faults that tests would not have: an issue named only for comparison would have received a public comment, and a source restored to an earlier text would have been skipped.
- Three tasks ran in parallel worktrees and merged without a conflict.

## Misses

- Issue titles reached the Shaping agent outside data blocks. This was first deferred as a hardening item and fixed only after the owner asked about the open items. The review of that fix found a second path, the labels of chips in a message.
- design.md first said that rolling back the code was harmless. An older binary does not start on a migrated database.

## Plan deviations

- `routing_issue_links` has a `kept` column that the plan did not have. Without it, a later redirect could remove a link to a closed change.
- Task 2.4 (titles inside data blocks) was added after the first apply.
- The production comments the plan asked for or allowed were removed, because the owner's rules changed during the work.

## Surprises

- E2E and Rust tests timed out many times while other worktrees loaded the machine. Each failure was traced to a timeout, and the suites passed once the load had fallen.

## Follow-ups

- #308: replay a new Shaping's routing without the forge.
- #309: bound the context of a Shaping session.
- #46: close the linked issues after a merge. The routing skill already says so.
