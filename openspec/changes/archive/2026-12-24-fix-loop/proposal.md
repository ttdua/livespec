## Why

Units, receipts, review rounds and agent sessions exist, but nothing runs a subagent on them: no implementer, reviewer or verifier session is ever opened, a red `Verify` leads nowhere, and the escalation of D25 is only a function nobody calls. Two merged specs also count rounds differently, so a unit would become stuck before its last escalation step. This change opens those subagents, drives a failing unit through five rounds without a turn of the main agent or the user, and gives a round one meaning everywhere.

## What Changes

- **New:** the application builds a dispatched unit round by round. It records the start receipt, opens or resumes the implementer, takes its report, runs the finish, and starts the next round after a red one.
- **New:** reviewer and verifier dispatch. Every re-review is a fresh session limited to the diff since the last reviewed commit.
- **New:** subagents whose task no longer holds are stopped, without counting a failed attempt.
- **New:** the main agent gets one message when a loop ends or halts.

**Round number**
- From: `decider-rules` counts round 1 as the first fix; `units-and-evidence` counts it as the first finish receipt.
- To: a round is one finish receipt; round 1 is the first build, rounds 2 and 3 resume, round 4 is a fresh session on a higher tier, round 5 resumes it at `max`.
- Reason: receipts, events, metrics and Stuck already use this number.
- Impact: changes the decider rules only; no implementer session exists in production yet.

**Round 4 candidates**
- From: only the rules fallback is limited to higher tiers.
- To: the decider list is limited to the same candidates.
- Reason: D25 limits the choice itself, not only its fallback.
- Impact: non-breaking. Round 4 and replaced sessions wait for a busy model instead of taking another one.

**Review round states**
- From: a round is open or completed.
- To: a round can also be cancelled, when its reviewer was stopped or died.
- Reason: an abandoned round would block every later review of its subject.
- Impact: non-breaking; readers of the state handle one more value.

**Session states**
- From: a live session always has an agent process.
- To: a session can rest without one and be reattached later.
- Reason: a green round removes the implementer's worktree, while a later finding resumes its conversation.
- Impact: non-breaking.

## Capabilities

### New Capabilities
- `fix-loop`: dispatch of implementers, reviewers and verifiers, the rounds of a unit, what each round's session, model and effort are, stops, halts, messages to the main agent, and recovery after a restart.

### Modified Capabilities
- `decider-rules`: the round number in work profiles, effort, build mode, fix loop steps and the work brief; the performance persona.
- `decider-system-one`: the words a round is sent as.
- `model-pools`: a list of the eligible models regardless of free slots.
- `session-pool`: opening with an id, unit, attempt history and a pinned model; round 4 candidates; resting and reattaching; the direct effort of round 5; turn end and launch blocked listeners; the end reason of interrupted subagents; continuing a turn cut by a restart; the unit on usage records.
- `review-findings`: cancelled review rounds.
- `units-and-evidence`: a finish records nothing when the contract changed while it ran or when it was cancelled; it can repeat without a commit after an environment failure.
- `domain-contracts`: merge base and diff size on `GitPort`.
- `composition-root`: wiring of the fix loop.

## Impact

- **New package** `@livespec/fix-loop` (migration module `fixloop`). No new third-party dependency.
- **Code:** `packages/{contracts,decider,decider-system-one,model-pools,repo-git,reviews,session-pool,units}`, `apps/web/src/lib/server/composition`.
- **Database:** new tables `fixloop_*`; new nullable columns on `sessions`.
- **Unblocks:** `mcp-tools-change` #40, whose tools call this service, and the attempts shown by #54.
- **Out of scope:** the MCP tools (#40); scouts; advisory reviewers in define and plan (proposed to #40); a Stuck request after a green last round (#333); any screen. No scenario here has the user as its actor, so there is no user journey.
