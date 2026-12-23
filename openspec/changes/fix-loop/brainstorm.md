## Design Summary

`fix-loop` makes the application run the subagents that build, review and verify a change, and drive a failing unit through at most five rounds before it asks the user. Scope, approved decisions and acceptance criteria come from issue ttdua/livespec#43 and are not reopened here.

**Intent.** A hard unit escalates by itself: the same implementer tries again, then a stronger model takes over, then it runs at the highest effort. The user is asked only when all of that has failed, and then sees every attempt.

**Round numbers (the one point settled in this brainstorm, user-approved).** A round is one finish receipt of the unit, so round 1 is the first build. The receipt, the `unit.attempt-finished` event, the usage metrics and the Stuck request all use this one number.

| Round | Session | Model | Effort |
|---|---|---|---|
| 1 | a new implementer | chosen by the decider | chosen by the decider |
| 2–3 | resume that implementer | unchanged | unchanged |
| 4 | a fresh implementer | chosen by the decider among higher tiers only; at the highest allowed tier already, among that tier | chosen by the decider; `xhigh` at the highest allowed tier |
| 5 | resume the round-4 implementer | unchanged | `max`, set directly, or the model's highest level when it has no `max` |
| after 5 | none | | a Stuck request to the user |

**Building a unit.**
- The main agent dispatches a unit whose build mode is `subagent`. The application records the start receipt, opens the implementer in the unit's worktree and gives it the task.
- The implementer commits and reports. The application then runs the finish: `Verify`, the merge into the change branch and `Verify` there.
- Red: the application starts the next round itself, with the failure as input. The main agent does nothing between rounds.
- Whether the loop goes on depends on the receipt's outcome, not on the unit's status: a green round that fixed a finding ends the loop although the unit stays `reopened` until that finding is closed.
- The main agent gets one message when the loop ends or halts: green (naming the findings still to be closed), Stuck, or a condition the implementer cannot fix. Such conditions are `Verify` that cannot run and uncommitted changes in the change worktree.
- `Verify` that cannot run after the merge is a red round by the merged rules. The round counts, but the application halts and tells the main agent instead of escalating.
- A finish refused before `Verify` for something the implementer can fix (uncommitted changes in the unit worktree, no commit, missing trailer) goes back to the implementer and uses no round.
- Round 4 receives the unit's brief, the report and failure of every earlier round, and the open findings, and is told that it owns the unit now.

**Fixing a review finding.** A finding on a finished unit reopens it. Once the change is in a build phase, the main agent dispatches the unit again and the fix is the next round of the same budget. A green round removes the unit's worktree, so the implementer's agent process ends there while its conversation is kept; the next round reopens the worktree and resumes that conversation in it.

**Units built inline.** The main agent fixes its own units in every round. They have the same five-round budget and Stuck request, but no change of session, tier or effort.

**Reviewing.**
- The main agent asks for a reviewer of the whole change or one unit, with an optional persona. The application opens the review round and a new reviewer session. A refusal by the review rules is the answer, and no reviewer runs.
- Every re-review is a new session. It receives the previous round's findings with how each was closed, and is limited to the diff from the commit reviewed last to the current head.
- The main agent asks for a verifier for a finding; the verifier is a new session.

**Stopping.** The application stops a subagent whose task no longer holds:
- the change returns to a phase before build: its implementers;
- the change leaves the phase a review ran in: that phase's reviewers and verifiers;
- the unit is dropped or its contract changes: its implementer;
- the change is abandoned: all of them;
- the user interrupts the main session: its running subagents, as today. No round starts until the main agent dispatches the unit again.

A review round whose reviewer is stopped, or dies, before completing is **cancelled**: it is neither clean nor counted against the review-round cap, and it does not block the next round. Findings it already recorded stay open and must be closed like any other. Without this, such a round would stay open forever and block every later review of the same subject.

A stop is not a failed attempt. Commits stay on the unit's branch, and the main agent is told what was stopped. Subagents whose task still holds keep running.

**Existing requirements involved.**

| Capability | Requirement | Effect |
|---|---|---|
| `decider-rules` | Fix loop steps | **changed**: round 1 is the first build, not the first fix; rounds 2–3 resume |
| `decider-rules` | Fix round four offer; Fix round four by rules | which work counts as round 4 follows the same numbering; the offer itself is unchanged |
| `session-pool` | Session decision | **changed**: in round 4 the decider also sees only the higher-tier offer (today only the rules fallback is limited), and requests carry the real attempt number and the models already tried |
| `session-pool` | Effort changes at milestones | **changed**: a subagent's effort may be set directly for round 5, also on a model whose cache an effort change breaks |
| `session-pool` | Resume after restart; Session lifecycle states and events | **extended**: a session can rest without an agent process and be resumed later; a replacement can be fixed to a model and effort |
| `review-findings` | Re-review after every finding is closed; Review-round cap; Review clean check; Phase exit check; Gate and unit adapters | **changed**: a round can be cancelled, as described under Stopping |
| `review-findings` | Review rounds at HEAD; Submitting findings; Closing findings | used as they are |
| `units-and-evidence` | Clean worktree and unit trailer | **changed** (found in the spec review): a finish may repeat without a new commit when only the environment failed after the merge |
| `units-and-evidence` | Finish receipt and unit merge | **extended** (found in the spec review): a finish records nothing when the unit's contract changed while it ran, or when it was cancelled |
| `units-and-evidence` | Fix-loop budget; Attempt events; Start receipt | used as they are |

**Goals:** no user or main-agent action between two rounds; one round number everywhere; a restart neither loses nor repeats a round.
**Non-goals:** the MCP tools that call this (`mcp-tools-change` #40); scouts; advisory reviewers in the define and plan phases; the Stuck and unit screens (#54); choosing which reviews run (the pack and the main agent).
**Anti-goals:** a unit that stops moving without anyone being told; a stop counted as a failure; an agent choosing its own round, model or effort.

## Alternatives Considered

### Alternative A: A round is one finish receipt (chosen)
- **Approach**: Round 1 is the first build; five receipts, then Stuck.
- **Pros**: One number in receipts, events, metrics and Stuck. The merged budget works unchanged.
- **Cons**: One resume fewer than the design table read literally. The merged `Fix loop steps` requirement changes.
- **Why not chosen**: Chosen.

### Alternative B: A round is one fix
- **Approach**: The first build is not a round; three resumes, then the fresh session and `max`; Stuck after six receipts.
- **Pros**: Matches the wording of the design table and of `decider-rules`.
- **Cons**: Changes the budget in `units-and-evidence`, the event's round number and the usage metrics, or keeps two numbers for one attempt.
- **Why not chosen**: More merged behaviour changes, for one extra attempt on the original model.

### Alternative C: The main agent drives each round
- **Approach**: Every red result goes to the main agent, which dispatches the next round.
- **Pros**: The main agent can adjust the task between rounds.
- **Cons**: One main-agent turn per round, and the escalation depends on an agent following the table.
- **Why not chosen**: The table has one correct answer, so the application applies it. The main agent can still send a note to a running implementer (#40).

## Agreed Approach

Alternative A, with the application driving the rounds instead of Alternative C. The receipt already is the durable record of an attempt, so counting receipts gives every part of the product the same number and lets the loop continue from stored facts after a restart.

## Key Decisions

**Approved by the user**
- A round is one finish receipt; round 1 is the first build.
- The application starts the next round after a red finish.
- The decider sees only the higher-tier offer in round 4.
- Round 5 sets the effort directly.
- Inline units have the budget only, with no escalation.
- A session that dies during a round is replaced on the same model, and the round number does not change.
- Reviewer, verifier and stop behaviour as above.
- This change provides the service; the tools stay in #40.

**My calls, to check while reading**
- **Upper bound asked by #160:** none is added. The loop never goes through a milestone, so a slow decider cannot hold a round there.
- **After Stuck is answered `continue`:** the new budget starts at round 1 with a fresh implementer, which receives the reports of the earlier budget.
- **A pack with another `fix_rounds`:** the table is applied by round number and stops at the pack's cap. Rounds above 5 keep the round-4 session at its highest effort.
- **A review round can be cancelled.** This adds behaviour to the merged `review-findings`; the alternative is a review blocked forever by a dead reviewer.
- **A resting implementer** has no agent process between a green round and a later finding, and is not resumed at app start. Its conversation is kept until the change closes.
- **A round whose earlier session cannot be resumed** (stopped, dead or lost) runs in a new session on the same model and effort, with the earlier reports. The table's round-4 and round-5 rules still apply.
- **An implementer that ends its turn without a report** is reminded once; after that the main agent is told, so the unit does not wait silently.
- **An app restart during an implementer's or reviewer's turn** tells the resumed agent to continue its task, because a task it had already read is not sent again.
- **No model or no sandbox for a subagent** halts the build or cancels the review and tells the main agent, instead of waiting without a word. Waiting for a free slot is normal and halts nothing.
- **A paused change** starts no round. A report that arrives while it is paused is processed on resume.

## Open Questions

None block this change. Two limits are left as they are and need an owner:
- **Stuck after a successful last round.** When round 5 fixes a finding and is green, the finding is still open at that moment, so `units-and-evidence` raises Stuck although the fix worked. Proposed issue: `last-round-green-stuck`, "Do not raise Stuck when the last round is green and only its finding is still to be closed".
- **Advisory reviewers in define and plan** are not dispatched by this change. Proposed owner: #40.
