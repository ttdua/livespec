## Context

`deriveStatus` (`packages/units/src/domain/status.ts`) returns the first status that applies and tests `done` before `running`. `done` looks at the latest finish receipt and the review facts, not at a start receipt recorded after that finish. Everything else follows from the status: the refusals of `start` and `finish`, dependent units, the exit check of the build phase and the fix loop's dispatch.

`checkFinish` (`packages/units/src/domain/evidence.ts`) refuses a finish whose head is the start sha, and does not know the unit's findings.

## Goals / Non-Goals

**Goals:**
- Put the rule in the status derivation, so that every reader of the status gets it.
- Leave public signatures and stored data unchanged.

**Non-Goals:**
- Changing the order of the other statuses.
- Changing how the fix loop reacts to a refused finish.

## Decisions

**D1. `done` requires that no round is open; the order of the statuses stays.** The existing predicate `isRunning` (last receipt is a start receipt for the current digest) becomes a condition of `done`. Testing `running` or `stuck` before `done` was rejected: with `stuck` first, a unit that finished green on its last round would be `stuck`.

**D2. The review facts become part of `UnitState`.** `checkFinish` needs the number of open findings, which `unitStateOf` can take from the facts the command already reads. `FinishResults` then no longer carries `review`, because `decideFinish` receives the same facts through `UnitState`. No additional port call is made.

**D3. "Nothing left to fix" is a second, separate exception to `no-commits`.** It sits next to `onlyChangeRunMissing` and requires a green merged finish for the current digest and no open finding. It reads the number of open findings, not `latestClean`: a review round in progress makes `latestClean` false but gives the implementer nothing to fix.

The merge step needs no change. When the head is already on the change branch, the merge is skipped and the receipt records the head. When an earlier red round left commits on the unit branch, they are merged now.

**D4. The cleanup keeps its own check for an open start receipt.** With D1 a unit with an open round is not `done`, but one case remains: a contract that was changed, started and changed back is `done` while its last receipt is a start receipt for the other contract. The check in `worktree-cleanup.ts` protects that worktree.

**D5. The fix loop reads findings once per task and uses the units' rule to decide that nothing is left.** Two sets differ:
- findings to fix: open findings routed to the unit, as today;
- findings that keep the unit from `done`: those, and every open finding of the unit's own review rounds, whatever its route (`unitReviews` in `packages/reviews/src/server/adapters.ts`).

The statement "nothing is left to fix" needs the second set to be empty; otherwise the task would promise a finish that is refused with `no-commits`. The second rule is repeated here on purpose: asking the units service for it would change its public view. If `unitReviews` changes, `unitFindings` has to follow; until then a difference costs at most a refused finish, not a wrong merge.

The statement also needs the unit's latest finish to be green, which is stricter than D3 (any green merged finish for the contract): after a red finish there is a failure to repair, so the task shows that instead.

Both sets come from one read, so a finding closed in between cannot produce a task that contradicts itself.

## Risks / Trade-offs

- [The commits of a rejected finding are merged when nobody asks the implementer to drop them] → accepted in the brainstorm; `Verify` has to be green, and a review of the change still sees them.
- [A dependent unit waits when an implementer never finishes the round] → the fix loop halts a silent build with `no-report` and tells the main agent, which can dispatch the unit again; the round then continues without a second start receipt.
- [A dependent unit that already runs can finish its round, but after a red finish its next start is refused with `unit-blocked` and its build halts] → the same as today while the dependency is `reopened`; the wait now also covers the rest of the open round, and the main agent dispatches the unit again afterwards.
- [A finding is closed after the task was delivered, so the task still lists it] → the finish accepts a round without a commit all the same; the main agent can send a note.
- [A contract changed and changed back during a round leaves commits on the unit branch of a `done` unit] → unchanged by this change; the build is stopped with `unit-changed`, the main agent is told, and D4 keeps the commits.

## Migration Plan

None. Status is derived on every read, so a unit already caught in this state becomes `running` after the update. Reverting the change restores the old behaviour without touching stored data.
