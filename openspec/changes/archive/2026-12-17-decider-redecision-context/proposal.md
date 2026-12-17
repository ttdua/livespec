## Why

An effort re-decision sees only its triggers and risk signals: no work brief, role, phase, creation decision or history, and it asks effort as a Choice question while creation asks an anchored Score question. Re-decisions are made on thin information and on another scale, so the creation-to-first-milestone gap that tuning reports is confounded. Milestones now reach the pool in production (#181), so this gap is about to carry real data.

## What Changes

**Effort re-decision request**
- From: state of `sessionId`, `currentEffort`, `targetMix`, `riskSignals`, `triggers`; effort asked as a Choice question.
- To: state of `workProfile` (role, current phase), `work` (the session's brief, same as its launch request), `facts`, `riskSignals`, a bounded `timeline` since creation (the creation decision and later effort decisions, unit attempts, reviews, received Inputs) and `triggers`; no `currentEffort`, no `targetMix`; effort asked as the shared anchored Score question.
- Reason: decide on the same information as creation plus what happened since, on one scale, without anchoring on the current level.
- Impact: additive optional fields on `EffortDecisionRequest`; System One entries receive a different effort request state and question type.

**Session rubric**
- From: version 3 (#182 added the `model` instruction, mode policies and tag meanings to version 2 of #183); effort instruction inspects `work`, `facts`, `workProfile`, `riskSignals`.
- To: version 4, shared by session and effort requests; the effort instruction also inspects `timeline` and `triggers`, and its focus tells how to weigh the timeline.
- Impact: tuning windows restart on version 4; no release exists, so no field data is lost.

**Single offerable effort**
- An effort request with one offerable level calls no entry and records that level as a policy decision.

**Recorded effort decisions and tuning**
- Effort records keep the rubric version.
- The creation-to-first-trigger gap is reported per rubric version; the raise guard and the raised/lowered shares use pairs of the current version.
- The rules-fallback and no-op shares count only trigger decisions the decider list was asked for; policy records count in no share (settles #160 follow-up 2).

**Not changed:** trigger kinds and batching, the eligibility policy, the cut points and `lowerMargin`, the risk floor, the `insertDecision` transaction handling (settles #160 follow-up 1).

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `decider-system-one`: *Request context* (effort request content, timeline), *Recorded decisions and events* (effort record keeps rubric version; per-session record read), *Session rubric*, *Session rubric levels*, *Rubric version* (version 4), *Single level questions* (effort request).
- `session-pool`: new requirements *Effort request work context*, *Effort request events*, *Failed work context read*.
- `decider-tuning`: *Tuning overview* (gap per rubric version, shares), *Quality guard on lowering* (pairs of the current version).

## Impact

- `packages/contracts`: `EffortDecisionRequest` gains optional fields (additive).
- `packages/decider-system-one`: rubric, effort wire, request building, effort decision and record, a store read of one session's records, tuning (`creation.ts`, `mix.ts`, overview, guard).
- `packages/session-pool`: effort request context (`effort-ask.ts` plus a new module), a change progress port.
- `apps/web` composition root: binds the change progress port to the change repository and the usage facts.
- No DB schema change, no new dependency, no UI change.
