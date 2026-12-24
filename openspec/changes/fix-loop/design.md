## Context

`units-and-evidence` owns receipts, the round count, the budget and the Stuck request. `review-findings` owns review rounds. `session-pool` owns agent sessions. None of them dispatches a subagent. This design adds the process that connects them.

Facts of the code that shape it:
- The effects dispatcher runs one effect at a time for the whole app (`packages/store/src/outbox/effect-runner.ts`), while a finish runs `Verify` twice, up to 10 minutes each.
- `InputQueue.enqueue` alone does not wake an idle session; `SessionPool.enqueue` does (`packages/session-pool/src/server/enqueue.ts`).
- A green finish removes the unit worktree and its branch (`packages/units/src/server/evidence-commands.ts`).
- Recovery replaces a `starting` session by a successor with the same task id, so a task, not a session id, identifies the work.
- The unit mutex is per unit, but every finish merges and verifies in the one change worktree.

## Goals / Non-Goals

**Goals:** one round number; a loop that continues from stored facts after a stop at any point; no unit or review that waits without someone being told.

**Non-Goals:** MCP tools (#40), scouts, UI, changes to the budget or Stuck rules (#333, #306).

## Decisions

**D1. A new package `@livespec/fix-loop`.** It follows `@livespec/scouts`: pure `domain/`, SQLite `store/`, `server/` with its own ports. It imports `@livespec/decider` for `fixLoopStep` and `@livespec/prompts` for task packets, and reaches units, reviews, sessions, changes, docs and git only through ports. *Alternative:* inside `session-pool`; rejected because the pool would then know units and reviews.

**D2. Stored state plus a driver, not outbox effects, runs the rounds.** Each unit has one build record. A driver performs the next step of a build from that record, one step at a time per unit, and is called after each write, on the events of D9 and at app start. *Why not effects:* a 20-minute finish would hold every other effect of the app, such as the delivery of the user's answers. Messages to the main agent and closing a reviewer or verifier stay in outbox effects, enqueued in the transaction that decides them. Closing or resting an implementer is done by the driver, from a `release` stored on the build: an effect could run after the unit was dispatched again and rest a session that already has new work.

**D3. Build states.** `starting(round)` → `building(round, task)` → `finishing(round)` → `starting(round + 1)`, `ended(green | stuck)` or `halted(reason)`. A report sets `reported` on `building`; the build moves to `finishing` only when the implementer's turn has ended, and no Input waits for its session, so no agent writes to the worktree while `Verify` runs. An event handler records a stop on the active build at once, in a short transaction that does not touch the pool, so leaving and re-entering a phase during a long `Verify` is not missed. A step writes its next state only when the stored one has not changed, so a stop recorded meanwhile always wins, except over a green receipt. Until the finish has ended the build stays active, so nothing else can start in that worktree.

**D4. Every step can be repeated.** The round comes from the unit's receipts, never from a counter here.
- `starting` skips the start receipt when the unit is already `running`. It reserves the session id and stores it before `pool.open`, which is idempotent by id, and enqueues the task under a key made of the session's task id, the dispatch number and the round.
- `finishing` stores the start receipt's sequence number; a finish receipt after it means the finish was already recorded.
- The task id is `unit:<unit id>:<reserved session id>`. A resumed session keeps it, and so does the successor recovery opens.

**D5. One finish at a time per change.** The driver queues finishes per change, because they share the change worktree.

**D6. Which session a round uses** is a pure function of the round and the latest session opened in the unit's current budget (*latest*):

| Case | Session |
|---|---|
| no latest session | new, decided normally; that of an earlier budget is closed |
| round 4 or above, latest opened before round 4 | new, round-4 candidates; latest is closed |
| otherwise, latest can be used | latest, reattached when it rests |
| otherwise | new, pinned to the model and effort of latest |

From round 5 the effort is the highest level: set on a session that is reused, pinned on a new one. A round-4 session opened late, in round 5 or above, is opened with fix round 4 in its work, so pool and rules limit its candidates without a second rule. A round that runs again falls in the last two rows, so round 4 never climbs a second tier. A session that never launched has no model: nothing is pinned and the decision is normal. A pin holds an effort and, optionally, a model; when its model is gone, the effort still applies.

**D7. The decider's round 4.** The pool applies `roundFourOffer` before it builds the request, so decider and rules see the same candidates. The tiers offered to the decider do not change: when it answers a tier without a candidate, the existing `empty-tier` path lets the rules choose inside the same offer. The pools' `candidates` leaves busy models out, so an offer made from it would fall back to a lower tier whenever the higher one is busy, a pinned session would change its model, and "no model" would look like "busy". `eligibleModels`, added to the model pools (decided by the owner during apply), lists the same models without the slot condition. The pool uses it for the offer, the pin and the `no-model` report, and waits when the wanted models are busy. Other launches keep choosing among free models. *Alternative:* filter in the session pool; rejected because the eligibility rule would live in two places. *Alternative:* restrict the offered tiers too; rejected because it would skew the tier samples `decider-tuning` learns from.

**D8. The fix round is the round number in the decider as well.** `fixRound` 1 is the first build and a retry starts at 2. *Alternative:* map round 1 to 0 at the boundary; rejected because the decider would then be told "several failures" after one.

**D9. What the driver listens to.**

| Source | Use |
|---|---|
| pool `onTurnEnded` | report → finish; no report → reminder, then halt |
| `session.ended` | replace a dead session; a closed one halts |
| `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged` | stops |
| `change.resumed` | continue a build that waited |
| `units.changed` | the unit was dropped or its contract changed |
| `review.finished`, `reviews.changed` | a review or a verification is complete |
| pool `onLaunchBlocked` | no model or no sandbox: halt instead of waiting forever |

Handlers only record a stop in the store and schedule the driver: `session.ended` is published inside the session's serial chain, so waiting there for the pool would deadlock. `onTurnEnded` is a listener on the pool instead of a domain event, because it has one consumer and #56 is adding a state event to the catalog.

**D10. Resting sessions.** `rest` ends the agent process and keeps the conversation id in the new state `resting`; `reattach` opens it again through the same path as the resume after a restart. Recovery leaves resting sessions alone.

**D11. The effort of round 5** goes through `DeciderList.decideEffort` with `fixRound: 5`. That policy already answers the highest level without a call and records it. The loop passes 5 for every later round too. When the record cannot be stored, the highest offered level is used. No milestone is involved, so the wait described in #160 cannot occur and no extra bound is added.

**D12. Reviews: record, round, session.** `openRound` needs the reviewer's session id, so the id is reserved first and `pool.open` accepts it. The dispatch record is stored before the round. A record still `opening` at app start is cancelled together with its round, because its caller never got an answer.

**D13. A cancelled round keeps its number and findings.** It is excluded where rounds are judged (cap, clean, stale, latest) and included where findings are (previous-round check, exit check, gate).

**D14. Review ranges.** `GitPort` gains `mergeBase` and `diffStat`. The first whole-change review starts at the merge base with the integration branch, so commits merged in from it are not reviewed. A first unit review covers the unit's own branch from its first start receipt to its latest finish. A re-review starts at the previous round's reviewed commit. Only rounds of the same phase count, as in the subject key of `review-findings`: otherwise a review done in `build` would leave the first review in `review` with an empty range, which could still satisfy `review-clean`.

**D15. Pack skills reach a subagent in its task packet.** The pack's reviewer skills are listed on its subagent policies, which the pool does not read. The adapter picks the policy of the persona (`tags:security`, `tags:perf`, `tags:ui`, else the first without a tag condition), materialises its skills and names them in the packet.

**D16. Messages go to the change's current main session** through `SessionPool.enqueue` with `background` delivery. Ends, halts and questions are `signal`; stops are `notice`, except `session-closed`, which is a `signal`; stops of reviews are always `notice`. A `notice` never wakes a session, so an interrupted main session keeps waiting for the user.

**D17. Two corrections in `units-and-evidence`.** `record` reloads the unit, so a result of the old contract would be stored under the digest of a contract amended meanwhile, and cancelling a finish after its merge would store a red receipt. Both become refusals (`unit-changed`, `cancelled`) that record nothing. A third change lets a finish repeat without a new commit when only the run in the change worktree could not run; otherwise a repaired environment would need an empty commit.

**D18. Start order.** Events are subscribed before the effects start. Then missed stops are recorded and half-opened dispatches cancelled, from the store alone; commands wait for this part only. The drivers open after the pool's recovery, because reattaching needs the daemon's origin and session states are only settled then. So a dispatch record found `opening` always belongs to the previous run. The time of the last interrupt comes from the change's timeline, so an interrupt whose event was missed still stops the loop.

**D19. Limits.** Three finishes sent back to the implementer in one round, three replaced sessions in one round, one reminder per round. A driver step that throws is retried after 1, 5 and 30 seconds. Past a limit the build halts and says why. These are constants, not settings.

**D20. Two findings of the final review.** The units cleanup removed a done unit's worktree and branch at every `start` or `finish` of the change. A unit becomes done when the finding under repair is closed, so the unmerged commits of that round were deleted. The cleanup now leaves a unit alone while its last receipt is a start. And an amendment can stop an implementer with uncommitted files, after which `start` refuses the worktree. The application does not commit or discard work it did not write, so the halt names the path and the main agent, which has a shell, decides.

## Risks / Trade-offs

- [`packages/session-pool` is also changed by #56 and #228] → pool additions live in new files where possible; whoever merges second rebases.
- [An agent cannot resume its conversation in a recreated worktree] → the reattach fails and the round runs in a new session pinned to the same model.
- [The change branch moves between opening a round and launching its reviewer] → the packet names the reviewed commit and tells the reviewer to check it out in its disposable copy; `review-stale` catches the rest.
- [A finish aborted by a stop of the app] → it records nothing and runs again at the next start; a merge without a receipt is already handled by `units`.
- [An agent that never answers holds its pool chain] → existing problem, #305. The build waits; interrupting the change still halts it.

## Migration Plan

Two additive migrations: `202701040000_sessions_dispatch_facts` and `202701040001_fixloop_create_tables`. Rolling back the code leaves unused columns and tables. A session left `resting` or a round left `cancelled` cannot be read by older code, so a rollback after the first dispatched unit needs the database backup.

## Open Questions

None.
