## Design Summary

A fix round that has started can always be finished, even when the finding it works on is closed meanwhile. Scope and acceptance criteria come from issue ttdua/livespec#370.

**Problem.** A finding reopens a merged unit and a fix round starts. When the finding is closed before the round finishes, the unit counts as `done`, although its round is still open:
- `finish` answers `unit-not-running` and `start` answers `unit-done`, so the round's commits stay on the unit branch and livespec cannot merge them;
- the build halts;
- the change can leave the build phase, because every unit counts as `done`.

**Intent.** No commit of a round is left behind silently. This has to hold before the tools of #40 give agents `close_findings` and `dispatch_subagent`.

**Status.** A unit whose round is open for its current contract is not `done`. It is `running` until the round finishes, whatever happens to its findings. While it is `running`:
- units that depend on it cannot start, because the code they build on may still change; one that has already started goes on;
- the change cannot leave the build phase.

A unit without an open round keeps today's status. In particular, a green last round of the budget with no open finding is still `done`, not `stuck`.

**Finishing.** Every round ends through `finish`, however its finding was closed (`fixed`, `rejected`, moved or deferred):

| The round has | `Verify` | Result |
|---|---|---|
| new commits | green | the commits are merged; the unit is `done` |
| no new commit | green | a green receipt; the unit is `done` |
| either | red | a red round, as today: the next round starts, or the unit is `stuck` after the last one |

A round without a new commit is accepted only when the unit already has a green merged finish for its current contract and none of its findings is open. While a finding is open, `no-commits` is refused as today. The accepted finish still runs `Verify`, records a receipt and counts as a round.

**Discarding commits.** There is no discard command. To drop the work of a rejected finding, the main agent sends the implementer a note; the implementer moves the unit branch back to where the round started and reports. The round then ends as one without a new commit. If nobody sends that note, green commits are merged.

**Fix loop.** Such a build ends `green` instead of halting. When a task is given to an implementer of a merged unit that has no open finding and no failed finish to repair, it says so, and says that the implementer may report without a new commit.

**Existing requirements involved.**

| Capability | Requirement | Effect |
|---|---|---|
| `units-and-evidence` | Derived unit status | **changed**: an open round for the current contract keeps a unit from `done` |
| `units-and-evidence` | Clean worktree and unit trailer | **changed**: one more case in which a finish without a new commit is allowed |
| `units-and-evidence` | Worktree of a unit being fixed | **changed**: the protection stays; its text says that closing the finding makes the unit `done`, which is no longer true |
| `units-and-evidence` | Every unit done before leaving build; Start receipt | rules unchanged; they now also hold back a change, or a dependent unit, during such a round |
| `units-and-evidence` | Finish receipt and unit merge; Fix-loop budget | used as they are |
| `fix-loop` | Implementer task | **changed**: the task says when no finding is left to fix |
| `fix-loop` | Finishing a round | rule unchanged; a scenario is added for a finding closed during the round |
| `review-findings` | Closing findings | used as it is |

## Alternatives Considered

### Alternative A: Every round ends through `finish`
- **Approach**: the open round decides the status, and `finish` merges whatever is green, however the finding was closed.
- **Pros**:
  - keeps the rule that only a green `finish` merges a unit
  - receipts stay complete and unchanged
  - no new command, receipt kind or stored data
- **Cons**:
  - the commits of a rejected finding are merged unless someone asks the implementer to drop them

### Alternative B: A discard command
- **Approach**: the main agent can end a round by discarding its commits.
- **Pros**:
  - the intent to discard is explicit and recorded
- **Cons**:
  - needs a new kind of receipt, a migration, a command, a tool in #40 and a rule on whether a discard uses a round
- **Why not chosen**: a note to the implementer gives the same result with what exists.

### Alternative C: The disposition decides
- **Approach**: `fixed` merges the commits; any other disposition discards them.
- **Pros**:
  - nobody has to act
- **Cons**:
  - units would have to know the dispositions of the reviews
  - a round may fix several findings closed in different ways
  - work that is still useful could be deleted without anyone asking
- **Why not chosen**: it can lose work, which is what this change prevents.

### Alternative D: Keep `done` and only let `finish` through
- **Approach**: the status stays as it is; `finish` accepts a `done` unit that has an open round.
- **Pros**:
  - smallest change
- **Cons**:
  - dependent units could start, and the change could leave the build phase, while commits are not merged
- **Why not chosen**: `done` would still be wrong for the unit.

## Agreed Approach

Alternative A, approved by the user. It removes the cause, a unit that counts as `done` while its round is open, and keeps `finish` as the only way to merge.

## Key Decisions

- A unit with an open round for its current contract is `running`, also after its findings are closed.
- Dependent units and the exit of the build phase wait for that round.
- The disposition of the finding does not change how the round ends.
- A round without a new commit may finish once the unit has been merged and no finding is open; it runs `Verify` and counts as a round.
- Discarding goes through a note to the implementer.
- A finding closed before the round's start receipt is recorded leaves nothing to finish: the start is refused with `unit-done` and the build halts with that code, as today.

**Out of scope**
- A discard command.
- #333: the Stuck request raised when the last round is green and its finding is still open.
- #306: a unit that is stuck again after its Stuck request was answered.

## Open Questions

None.
