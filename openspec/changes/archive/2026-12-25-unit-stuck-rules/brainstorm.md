## Design Summary

A unit that needs the user's decision must have exactly one open Stuck request about its current
stuck episode, and a start or finish must not record a result from facts that are out of date.

A **stuck episode** lasts from the moment a unit becomes `stuck` until it is no longer `stuck`.
A Stuck request asks one question: may this unit have more fix rounds? Once the episode is over,
the question has no meaning, whatever the answer.

After this change:

- **Requests follow the episode (#306).** When a unit is no longer stuck, its Stuck request is
  detached from it, and withdrawn with a reason if it is still open. When the unit becomes stuck
  again, the next refused `start` or `finish` raises a new request. While the unit stays stuck
  after `stop` or a withdrawal, nothing new is raised.
- **A green last round does not ask (#333).** A finish raises the request only when its last round
  is red. When a green, merged last round leaves the unit stuck, for example because its finding is
  still open, the next refused `start` or `finish` raises it.
- **A start checks the contract again (#345).** When the contract changed while `Verify` ran, the
  start is refused with `unit-changed` and records nothing.
- **A finish checks the review again (#386).** Findings that arrive during `Verify` count. Without
  a new commit the finish is refused with `no-commits`; with one, the merged round stays recorded
  and the unit is not done.
- **One unreadable request does not block the others (#319).** The readable answers are applied,
  the warning names the unreadable request, and at most one `units.resume` effect is outstanding.

Two notes on issue #306 add cases to cover: a unit that becomes stuck because its contract changed
after a green last round (from #246), and an answer from before the current episode that must not
restart its budget (from #239).

### Example: unit `form`, budget 5

1. Round 5 is green and finding A is open: `form` is stuck, and nobody is asked yet.
2. The main agent dispatches `form`: refused with `unit-stuck`, and request R1 is raised.
3. The agent closes A: `form` is `done`, and R1 is withdrawn.
4. Finding B is opened and `form` is dispatched: refused, and request R2 is raised.
5. The user answers R2 with `continue`: the budget restarts, the main agent is woken, and its next
   dispatch runs round 1 in a new implementer session.

### Specified requirements this change alters

| Capability | Requirement | Change |
|---|---|---|
| `units-and-evidence` | Fix-loop budget | A finish raises Stuck only after a red last round. The request belongs to one episode instead of one budget, and ends with it. |
| `units-and-evidence` | Start receipt | Refused with `unit-changed` when the contract changed during `Verify`. |
| `units-and-evidence` | Clean worktree and unit trailer; Finish receipt and unit merge | The record is decided on review facts read after `Verify`. |
| `units-and-evidence` | Unit amendments | An applied edit or drop of a stuck unit also withdraws its open Stuck request. |
| `units-and-evidence` | Units changed event | Detaching a Stuck request is also a write that publishes. |
| `units-and-evidence` | Missed request answers are applied; Failed request answers are retried | Failures are reported per request, at most one retry effect is outstanding, and an answer of an earlier episode is not applied. |
| `fix-loop` | Messages to the main agent | A `green` message no longer says that a Stuck request was raised. |
| `composition-root` | Units answer recovery wiring | Also wires the check that ends an episode. |

Kept as specified: who may close a finding and how (`review-findings`: Closing findings); how an
answer reaches and wakes the main agent (`requests`: Inputs reach the asker); sessions per round
(`fix-loop`: Session, model and effort per round); resume after a restart (`session-pool`).

## Alternatives Considered

### Alternative A: End the request with the episode
- **Approach**: `units` checks again when reviews or units change and at app start, and detaches
  and withdraws the request of a unit that is no longer stuck.
- **Pros**:
  - Every waiting Stuck request is a decision the user really has to make.
  - An old `continue` cannot restart a later budget.
  - No data migration.
- **Cons**:
  - `units` reacts to review changes, which it does not do today.
  - A question can leave "waiting for you" without an answer.

### Alternative B: Detach only when an answer arrives while the unit is not stuck
- **Approach**: Keep the request until the user answers it.
- **Pros**:
  - The smallest change; no question disappears by itself.
- **Cons**:
  - After `stop`, a closed finding and a new finding, the unit is stuck and nobody is asked.
  - The user can answer a question that no longer has an effect.
- **Why not chosen**: The defect of #306 remains on that path.

### Alternative C: Compare the time of the answer with the start of the episode
- **Approach**: Store when findings open and close, and ignore older answers.
- **Pros**:
  - Exact, with no reaction to review changes.
- **Cons**:
  - Needs new stored times and a migration in `reviews`.
  - Obsolete requests stay in "waiting for you".
- **Why not chosen**: More cost across modules, and the user still sees obsolete questions.

## Agreed Approach

Alternative A, agreed by the user on 2026-12-24. The user still decides on every restart of a
budget: it restarts only on `continue` or on an approved amendment that edits the stuck unit.

## Key Decisions

1. **The agent keeps its right to close a finding, also as `rejected`.** This already makes a stuck
   unit `done` today. The withdrawn request keeps the reason that the unit is no longer stuck, so
   the user can trace it.
2. **Only the Stuck request of that unit ends.** Amendment requests, finding decisions and gates
   are not affected. If another finding is open or the last round was red, the unit is still stuck
   and its request stays open.
3. **A withdrawal sends nothing to the main agent.** The action that ended the episode usually ran
   in its turn or already woke it, so a message would only cost a turn.
4. **#333 decides the overlap with #386.** A finding that arrives during a green last round raises
   no request at the finish; the next refused `start` or `finish` raises it. This replaces the last
   acceptance point of #386, which allowed for it.
5. **`continue` does not dispatch the unit.** The main agent does, as specified today.
6. **Known limit.** The check runs after the review change is stored, not together with it. If it
   fails and the unit is stuck again before the retry, `units` cannot see that the episode changed,
   and the old request stays attached. The design states how small this window is and what remains.

## Open Questions

1. **Return to an earlier phase does not free a stuck unit.** "Unit amendments" names it as a way
   out after `stop`, but rewriting the plan keeps the used budget and the request, so the unit is
   still stuck. Proposal: keep it out of this change and open an issue `stuck-unit-replanned`
   (acceptance: a stuck unit whose contract is rewritten after a return to plan can be started
   again, and its old Stuck request is no longer waiting). It decides when a budget restarts
   without the user's answer, a rule of its own.
