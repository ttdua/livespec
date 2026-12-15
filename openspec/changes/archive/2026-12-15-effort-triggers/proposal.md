## Why

A running main or Shaping session re-decides its effort only at a closed list of milestones (phase, gate, answer to a stuck report or scope decision). A user message such as "this turned out to be a security fix", an orchestrator instruction, a CI failure or a review comment never moves the effort, and even at a milestone the decider receives an empty context, so it decides without seeing what changed. This change fixes when a session re-decides its effort and gives the decider the information that triggered it.

## What Changes

**Effort triggers**
- From: only the three milestone kinds ask the decider; every other Input never asks.
- To: the trigger list is fixed in the spec as the milestones plus `chat` (a user instruction), `instruction` (an orchestrator instruction), `ci-failed` (a CI-failure signal) and `review-comment` (a review-comment signal). CI success, dependency merged and `notice` never trigger.
- Reason: new information about how hard the work is reaches the decider.
- Impact: non-breaking; producers opt in by passing a trigger kind with the Input.

**Batched per step**
- From: one call per milestone id.
- To: the triggers that arrive during a step are decided in one effort request at the step boundary; one decision per batch, each trigger id decided once. A milestone absorbs the pending triggers into its own decision.
- Reason: one decision with all the information instead of several partial ones.
- Impact: non-breaking.

**Trigger content sent to the decider**
- From: the effort request carries only the target mix and risk signals.
- To: it also carries the batched triggers (kind and bounded text).
- Reason: the decider can only weigh what it sees.
- Impact: the System One request state gains a `triggers` field; the `EffortDecisionRequest` contract is unchanged.

**No hold for new triggers**
- From: (milestones only) the Input is held until no turn runs.
- To: milestones keep that; a new trigger's Input is delivered at once and only its effort decision waits for the step boundary.
- Impact: chat stays non-blocking.

**Records**
- From: an effort record holds one milestone id and kind.
- To: it holds every trigger kind and id of its batch.
- Impact: migration of the `deciders` store (existing milestone rows are carried over).

Lowering stays allowed under the existing cut points and `lowerMargin`. No effort override is parsed from chat. The runtime trigger setting proposed in issue #160 is dropped by the owner: the list is fixed in the spec, with no store, read, write or UI.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `decider-system-one`: *Effort re-decision policy* (trigger list, batch, dedupe per trigger id), *Request context* (triggers sent), *Recorded decisions and events* (trigger kinds and ids per record).
- `session-pool`: *Input delivery through the pool* (optional trigger with an Input), *Effort changes at milestones* (new triggers batched at the step boundary without holding the Input).
- `decider-tuning`: *Never tuned automatically*, *Tier window*, *Effort window per phase segment*, *Quality guard on lowering*, *Lowering margin tuned on flip-flops* and *Tuning overview* now speak of trigger decisions instead of milestone decisions; the tuning rules themselves do not change.

The kept scenario name *Chat message never asks* (in `decider-system-one` and `session-pool`) now covers a chat Input enqueued without a trigger; a chat with a trigger asks (*Chat message asks*). The Purpose line of `session-pool` ("re-decides effort only at milestones") is updated at archive to "re-decides effort at effort triggers".

## Impact

- `packages/decider-system-one`: `domain/redecision.ts`, `domain/context.ts`, `domain/wire.ts`, `domain/records.ts`, `server/effort-decision.ts`, `server/effort-record.ts`, `server/requests.ts`, `server/ports.ts`, store (migration, rows, parsing), fakes and the store contract suite, `domain/tuning/samples.ts` and `domain/tuning/margin.ts`.
- `packages/session-pool`: `domain/values.ts`, `domain/milestone.ts`, `server/enqueue.ts`, `server/milestones.ts`, `server/delivery.ts`, `server/updates.ts`, `server/deps.ts`, store records.
- No new dependency; no change to `@livespec/contracts`. Producers (chat routing, CI, review, orchestrator) wire the trigger kind in their own changes. Follow-up after #171: reuse the work brief in the re-decision request.
