## Context

- `packages/decider-system-one/src/domain/wire.ts`: `riskQuestions()` and `readRisks()` exist and serve the session kind only. `effortWire` asks `effortQuestion(r)`; `effortFrom` returns no risk answer.
- `src/server/effort-decision.ts` (`askBatch`) already calls `riskFloor` after `effortLevel`, with `probabilities: undefined`. `riskFloor`, `RiskBlock`, `answeredDraft` and the stored JSON (`src/store/parse-stored.ts`) already support probabilities and the cause `answer`.
- `src/domain/rubric.ts` is at version 4. Fingerprints 1 to 4 are pinned in `tests/domain/rubric.test.ts`, with verbatim copies of versions 1 to 3.
- `EffortDecision` in `packages/contracts/src/ports/decider/port.ts` has no risk field, and `validateEffortDecision` drops unknown fields.

## Goals / Non-Goals

**Goals:** ask, read, apply and record the risk answers on the effort path by reusing the creation path's functions.

**Non-Goals:** see brainstorm.md. Also no change to `riskFloor`, the store or `session-pool`.

## Decisions

### D1. `EffortDecision` gains optional `riskProbabilities` (public contract)
The port is the only path from an entry's answer to the service. The field has the same name and shape as on `SessionDecision`, through one shared exported type `RiskProbabilities`, so the two cannot drift. `validateEffortDecision` uses the existing `validateRiskProbabilities`. It is optional, so existing callers, fakes and entries keep working.

Rejected: a separate port call for risk. It would double the calls per re-decision and could answer from another entry.

### D2. One set of risk questions for both request kinds
`effortWire` adds `riskQuestions()` and `effortFrom` reads them with `readRisks`. An absent answer is no probability; a malformed one makes the entry's answer invalid, so the next entry is asked.

Rejected: separate wording for re-decisions. Creation and re-decision answers would not be comparable against one threshold.

### D3. Rubric version 5 changes only the risk instructions
Each instruction inspects `work`, `facts`, `riskSignals`, `timeline` and `triggers`. The shared limits text tells the decider to answer from what those fields say, to judge the whole work whether done or remaining, and to leave out a part a later event or trigger says was dropped and will not ship. The last point is what lets the effort go down once the risky part is gone. The anchors, the threshold, the effort instruction and the levels stay as in version 4. A session request sends an empty timeline and no triggers, so its risk question reads as before.

The version covers the whole rubric, so effort and tier scores restart their tuning windows although their questions did not change. A version per question would avoid that but changes the recording and tuning contracts; it is not worth it before a release exists.

### D4. The floor uses the answers of this decision only
`askBatch` passes `answer.riskProbabilities` to `riskFloor`. The order stays: cut points, lowering check, floor, then `noop`. Nothing is read from earlier records, so no state or extra query is added.

### D5. No risk question without a call
Fix round 5, a single offered level and every `keep` return before an entry is asked and stay unchanged. When every entry fails, the current level is kept with no risk block.

## Risks / Trade-offs

- [An answer moving around 0.7 switches the floor on and off, and `flipFlopShare` counts recorded levels, so tuning may raise `lowerMargin`] → the existing revert undoes a rise that does not lower the share; the risk block shows the cause. Revisit when recorded risk blocks show floors switching on and off within a session: leave floored decisions out of the share, or adopt a sticky floor (issue: pending).
- [An old message about risk leaves the 20-event timeline] → the brief, the derived signals and later messages still count; accepted by the owner.
- [More tokens per re-decision] → two short questions, at most one call per batch.
- [Trigger text can push the risk answer up] → the floor only raises effort; its cost is tokens, and the next decision can lower it.

## Migration Plan

No schema migration. Rollback is a revert: older code reads the stored risk block, because its shape does not change.

## Open Questions

None.
