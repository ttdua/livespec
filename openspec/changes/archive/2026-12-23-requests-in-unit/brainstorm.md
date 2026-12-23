## Design Summary

### Intent

A Stuck or amendment request is part of the command that causes it. Today three commands write it before or after their own transaction, so a crash or a refusal can leave a change or unit that waits for the user with nothing to answer, or a request in "waiting for you" that belongs to nothing. This change makes the command and its request commit together or not at all, as rule R3 of `docs/design/workbench/30-platform.md` §7 requires (#246).

### Goals

- Returning a change past its iterations cap records the `stuck-raised` row and opens the Stuck request together.
- A finish that uses the last fix round records the receipt, opens the Stuck request and stores its id on the unit together.
- Requesting an amendment opens the request and stores the pending amendment together; a refused amendment opens nothing.
- A unit that becomes stuck without a finish still gets its Stuck request.

### How a unit becomes stuck without a finish

A unit can finish green on its last round and be `done`, with no request. When a reviewer then opens a finding on it, its derived status becomes `stuck`, because the budget is used and it is no longer done. No command of `units` ran at that moment, so no request exists. Today the request is raised when the agent next calls `start` or `finish` and is refused with `unit-stuck`. This was confirmed with a throwaway test against the current code.

That raise is therefore normal behaviour and stays. It opens the request and stores its id together. The refusal is returned whether or not the raise succeeds, and the next refused call tries again.

### Failure behaviour

- If the request cannot be opened, the command fails as a whole and records nothing. A repeated `finish` runs `Verify` again and skips a merge that is already on the change branch.
- A change left by an earlier crash with a `stuck-raised` row but no request gets its request on the next over-cap return. A repeated over-cap return otherwise returns the same request id and adds no row, as today.

### Non-goals

- `reviews`: its review-round Stuck request and finding decision request have the same problem and are tracked in `review-requests-in-unit` (#303), which builds on this change.
- Delivering answers durably (#239) and withdrawing requests of closed changes (#238).
- Raising the Stuck request at the moment a finding is opened.
- Any change to the text or options of the requests, or to the screens.

### Anti-goals

- A stuck unit whose user is never asked, because a path that looked like a repair was removed.

### Living specs touched

- `requests`: **extended** with opening a request inside the caller's transaction. "Gate and Stuck queries for changes" is **altered**: the iterations-cap Stuck request is raised inside the return's transaction.
- `change-lifecycle` / "Change iterations cap": **altered**. The row and the request commit together.
- `units-and-evidence` / "Fix-loop budget": **altered**. The receipt, the request and its id commit together, and the raise on a `unit-stuck` refusal, until now unspecified, is stated.
- `units-and-evidence` / "Unit amendments": **altered**. The request and the pending amendment commit together.
- `units-and-evidence` / "Units changed event": **altered**. A finish that raises Stuck increases the plan version once instead of twice. "A refused command MUST NOT change the version or publish" gets one exception: a `unit-stuck` refusal that raises the missing request.
- `composition-root` / "Iteration cap raises a stored Stuck request": unchanged and relied on.

## Alternatives Considered

### Alternative A: Open in the command's transaction and keep the raise on a refused start or finish
- **Approach**: the three commands open their request in their own transaction. A `unit-stuck` refusal still raises a missing request, in one transaction with its id.
- **Pros**: closes the crash windows named in #246; keeps the only path that asks the user about a unit stuck by a late finding; stays within `requests`, `changes` and `units`.
- **Cons**: "a refused command leaves no request" needs one stated exception; for a late finding, the user is asked only when the agent next tries the unit.
- **Chosen** (see Agreed Approach).

### Alternative B: Raise when the finding is recorded
- **Approach**: recording a finding on a unit with a used budget raises the Stuck request in the same transaction.
- **Pros**: the user is asked as soon as the unit is stuck; no exception for refused commands.
- **Cons**: `reviews` has to write into `units` inside its transaction, a new dependency between two aggregates.
- **Why not chosen**: wider than #246, for a delay that ends at the agent's next call.

### Alternative C: Remove the raise on a refused start or finish
- **Approach**: only a last-round finish raises, as the direction in #246 suggests.
- **Pros**: least code; a refused command never writes.
- **Cons**: a unit stuck by a late finding never gets a request. The user cannot answer `continue`, and only an amendment or a return to an earlier phase frees it.
- **Why not chosen**: breaks existing behaviour that the user depends on.

### Alternative D: Outbox effect
- **Approach**: the command enqueues an effect that opens the request later.
- **Pros**: allowed by the rule (R4); no cross-module write in the transaction.
- **Cons**: the request does not exist when the command answers, but an over-cap return has to answer with its id and an amendment is stored with it.
- **Why not chosen**: the callers need the request id at once.

## Agreed Approach

Alternative A. If the request cannot be opened, the user's or agent's decision does not stand on its own, which is the test §7 sets for writing in the same transaction. The raise on a refused `start` or `finish` stays because it is the normal path for a unit stuck by a late finding, not a repair of a missed step.

## Key Decisions

- A command and its request commit together or not at all, for all three commands.
- The raise on a `unit-stuck` refusal stays, is written in one transaction with the stored id, and is specified as the one exception for refused commands. Its failure never replaces the refusal.
- The `amendment-request-orphaned` warning goes, because the situation it reports can no longer occur.
- Requests stay idempotent by key, so a repeated command returns the existing request.
- Gate requests cannot be opened this way: they need review findings and evidence checks that the three commands do not.
- The §7 table and the R5 example that names `reraiseStuck` are updated. The two `reviews` places are added to the table with their issue.

## Open Questions

None.
