## Context

A unit's status is derived on every read from its receipts and from review facts that `units` does not own (`packages/units/src/domain/status.ts`). Nothing is stored when a unit stops being `stuck`, and closing a finding writes nothing in `units`. The stored `stuckRequestId` therefore outlives the state it was raised for, and `raiseMissingStuck` treats it as "already asked".

Constraints:
- The store has one connection. A port that reads through the outer store cannot be called inside a transaction, so review facts are read before it.
- Writes to `requests` that belong to a units command go through the opener that `UnitRequests.transact` hands out (`docs/design/workbench/30-platform.md` §7, R3). A required reaction to an event has a recovery (R7).
- Every write of a change's units increases the plan version by 1.

## Goals / Non-Goals

**Goals:**
- A stored Stuck request id always belongs to the current episode, except in the window named under Risks.
- One place decides that a detached request is withdrawn.
- No schema change.

**Non-Goals:**
- Storing when an episode started, or the history of episodes.
- Making `reviews` and `units` write in one transaction.
- Re-reading the change's phase or pause after the effects of a finish: a pause during `Verify` would then refuse a finish that has already merged.

## Decisions

**D1. An event handler checks for the end of an episode.** `units` subscribes to `reviews.changed` and `units.changed`. For each unit of the change that holds a request id it derives the status again and detaches the id when the unit is not stuck. A change whose units hold no id costs one read of its units. A change that is not started is left alone: `requests` withdraws the open requests of a closed change itself.

`units.changed` is needed as well as `reviews.changed`: a rewrite can restore the contract that was merged, and a finding can be closed while its request is being raised. The write of the raise publishes `units.changed`, so the check that follows sees the closed finding. The check publishes `units.changed` itself only when it wrote something, so it ends after one more round.

Rejected: checking only on a refused `start`, because at that moment the unit is stuck and the end of the earlier episode can no longer be seen.

**D2. Each unit is checked in its own transaction.** One request that cannot be read or withdrawn then does not hold back the others, which is the rule #319 sets for answers.

**D3. The commit withdraws what a decision detaches.** The shared commit of `run-command.ts` compares the units before and after a decision. A Stuck request id that a unit held and no longer holds is withdrawn through the opener in the same transaction. The end of an episode, an applied edit or drop, a unit left out of a rewritten plan and `continue` all follow this one rule, so no command can forget it. After `continue` the request is already answered, and withdrawing a closed request does nothing (`requests` › `withdrawInUnit`).

For this, a dropped unit gives up its request id, and so does every edited unit, also one that is no longer stuck. Otherwise an edit approved between the closing of the finding and the check of D1 would carry an answered request into the episode its new contract starts, and the user would not be asked. A unit that is restored later and still has no budget left starts a new episode.

**D4. The request key uses the plan version.** The key becomes `stuck:<unit id>:v<plan version>`, with the version the transaction writes. It is new for every raise, and the raise and the stored id commit together, so the key no longer has to find an earlier request. The `v` keeps new keys apart from stored ones, which end in a receipt number.

**D5. `continue` for a unit that is not stuck detaches the request.** Today it changes nothing and leaves the answered id behind. This is a second chance to end the episode when the check of D1 failed.

**D6. The recovery checks episodes before it applies answers.** `resumeAnswers` and the `units.resume` effect first run D1 for every started change with an awaited request. An answer from an ended episode then finds no unit. A failed check in the event handler defers to the same effect.

**D7. Only a red last round raises Stuck in the finish.** `decideFinish` raises when the receipt is red and the unit is stuck. The existing raise on a refused `start` or `finish` covers the green case. The fix loop already goes through `start` when it refuses a stuck unit.

**D8. The record of a finish uses review facts read after its effects.** An effect command gets a step that reads port facts after the effects and again before every re-decision. `finish` reads the reviews there; `start` reads nothing. The step belongs to the command so that a failing read cannot cost a start its `Verify` run.

**D9. A finish without new work is refused again when it is recorded.** `decideFinish` repeats the rule of `checkFinish`: the head is still the start sha, more than the evidence is missing, and there is something left to fix. It refuses with `no-commits`, whether `Verify` was green or red, unless the finish merged something. That exception is needed for a round that adds no commit but merges the commit of an earlier red round: the merge is on the change branch, so the round has to be recorded.

`verify-cannot-run` is checked first, because it halts the build instead of sending the implementer back.

**D10. A start compares digests like a finish.** The check sits before `decideStart`, so an old `Verify` result cannot lead to `green-at-start` for the new contract.

**D11. `RequestAnswers.outcomes` returns ended and unread requests.** The adapter catches the error of each request. `units` logs one warning per unread request and counts it as a failure. A rejected call is still handled as today.

**D12. The store gets an operation that rearms an effect.** `units.resume` uses one fixed key. Rearming stores the effect, or makes the stored one pending and due now; one that is already pending keeps its schedule.

A `running` effect is rearmed too, because it may already have read past the new failure. `markDone` and `recordFailure` therefore only change an effect that is still `running`, and an ignored failure is not reported as failed. Without this, a failure during the run would wait for the next app start.

Rejected:
- Reading `store_effects` from `units` to look for an outstanding effect: it moves outbox rules into a module, and cannot cover the running case.
- Changing `enqueueEffect`: other modules rely on a reserved key blocking a second run.

A rearmed effect is reported to commit listeners as newly added, so the dispatcher wakes.

## Risks / Trade-offs

- [The check fails, and the unit is stuck again before the retry] → the old request stays attached. If it is open, its answer still fits the unit. If it was answered `stop`, the user is not asked again. If it was answered `continue` and D5 failed too, the retry restarts the budget. A crash alone does not cause this, because the app start checks before any session continues.
- [A finding opens between the read of the reviews and the commit of a finish] → the round is recorded as before this change. The window is one store read instead of a whole `Verify` run.
- [A request row that cannot be read blocks the end of its episode, an amendment that edits or drops that unit, and a plan rewrite that leaves it out] → the warning names the request, `units.resume` is retried and then listed as failed. Detaching without the withdrawal would leave an open question behind.
- [After a finding opens during a finish without a commit, the implementer gets `no-commits` without the text of the finding] → the refusal says that a finding is open; it is sent back at most three times in a round, the next refusal halts the build, and the main agent, which knows the finding, is told.
- [`units.resume` effects stored before the update keep their own keys] → each still runs and ends; no new ones are added.
- [Every review change now makes `units` read the units of that change] → one indexed read when no unit holds a request.

## Migration Plan

None. Ids stored before the update are checked at the first app start. A dropped unit that still holds an id is checked at the next change of its units or reviews, and `units.resume` retries a failed check of it only when the change has another awaited request. Only ids stored before the update can be on a dropped unit. Reverting the change leaves valid data: detached units get a request on the next refused `start`.
