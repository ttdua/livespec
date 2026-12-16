## Why

The decider chooses the model inside the tier (the `model` question), but it is asked with a one-line instruction and incomplete facts: no tag meanings, no fit of each candidate to the work's needs, no score source, no per-model efforts and no selection criteria. It cannot pick by fit, or explain the pick. The workbench design already fixes how a model should be chosen (needs against scores, then the mode's cost policy); this change sends that information and those criteria so the decider can apply them.

## What Changes

**Candidate facts sent to the decider**
- From: each candidate carries id, tier, scores and cost.
- To: it also carries its `fit` to the work profile's needs (the `decider-rules` formula, as a fact), whether its scores were set by the user or a decider, and the efforts that model supports.
- Reason: the decider needs these facts to judge fit and cost.
- Impact: non-breaking; `ModelCandidate` gains two optional fields.

**Tag meanings in the request**
- From: tags appear only as score keys.
- To: the session request state carries every capability tag and operating trait with its meaning.
- Reason: lets the decider read a need from the brief (a migration needs `data`).
- Impact: non-breaking.

**The model question follows the rubric**
- From: a Choice question "Which candidate model fits this work best?" with criteria `model: <id>`.
- To: a Choice question with a structured instruction (question, fields to inspect, focus on needs against scores, the mode's policy, ranking within each tier, implementer model and `reviewerIndependence` as context only) and one summary per candidate (tier, cost, fit, strongest tags); the rubric version becomes 2.
- Reason: the criteria from the workbench design reach the decider.
- Impact: rubric fingerprint changes; nothing is released, so no version 1 data needs keeping.

Unchanged: the model inside the tier is the highest model probability (`decider-tier-scoring`), the decider's valid answer stays final, and the rules path (`decider-rules`) is untouched. Issue #182's `need:<tag>` questions and code-side choice by fit are dropped (see `brainstorm.md`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `decider-system-one`: *Request context* (tag meanings, candidate fit, score source and efforts; the `model` question), *Session rubric* (the model question joins the rubric, version 2), *Rubric version* (version 2 pinned).
- `model-pools`: *Candidates for a decision* returns each candidate's score source.
- `session-pool`: *Session decision* sends each candidate's own offered efforts to the decider list.

`decider-tier-scoring` and `decider-rules`, listed in #182, keep their requirements.

> Rebase note (2026-12-16): `decider-risk-signals` (#223) merged first and took rubric version 2 for the risk questions, so this change ships as version 3; the fingerprints of versions 1 and 2 stay pinned.

## Impact

- `packages/contracts`: `ModelCandidate` gains `scoresSource?` and `efforts?`.
- `packages/model-pools`: `candidates()` maps `scoresSource`.
- `packages/session-pool`: `launch-decision.ts` keeps each candidate's efforts in the request.
- `packages/decider-system-one`: `domain/wire.ts` (candidate state, tag meanings, model question), `domain/rubric.ts` (model instruction, mode policies, tag meanings, version 2) and their tests.
- No schema migration, no new dependency, no public API or UI change.
