## Why

The decider is never told about risk: every caller sends `riskSignals: []` and `risky` is never set in production, so a session that writes a data migration can be decided `low` like a copy fix, and tuning can push risky work further down. Effort is the care each step needs (#171), and in livespec the care that matters is for mistakes that pass the checks, get released and cannot be undone by reverting the code.

## What Changes

**Derived risk signals**
- From: every caller sends `riskSignals: []`.
- To: livespec derives the signal `migration` from file paths (`migrations/` directory or `.sql`): for a main session from the files of its change's active inline units, for an implementer session from its own files; recomputed at launch and at every effort re-decision. The decider receives each signal with its meaning, never the matched paths.
- Reason: a migration mistake is applied on release and survives a revert; the path rule is exact.
- Impact: non-breaking; the session pool reads the inline units' files through a new port.

**Risk questions**
- From: the session request asks `tier`, `model` and `effort`.
- To: it also asks the noul questions `risk:irreversible` and `risk:security`, anchored on what the decider can read (descriptions, signals, path names as hints only), under rubric version 2.
- Reason: the decider judges irreversibility and security better from the work's description than any path rule.
- Impact: non-breaking; `SessionDecision` gains optional risk probabilities.

**Effort floor**
- From: a valid answer is final; nothing raises its effort.
- To: a derived signal, or a risk answer above the rubric's threshold, raises the decided effort to at least `high`, at creation and, for signals, at every effort re-decision; the floor is part of the decision, like the cut points. When every entry fails, the rules see the work as risky, so their existing risk floor applies.
- Reason: the cost is asymmetric, and tuning alone could move risky work below `high`. Reverses the earlier "no risk floor" decision of `decider-system-one`.
- Impact: risky sessions spend more; others are unchanged.

**Recorded for audit**
- Each session and effort decision records the signals sent, the risk answers and whether the floor raised the effort, inside the stored effort data (no schema change).

Not in scope: path signals for auth, public API/CLI or release; a user risky flag; `risk:ambiguous`; a `security-review` need (#182); risk in build-mode decisions; tuning reading risk data; a stored or tunable threshold.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `decider-system-one`: request context sends derived signals with meanings and asks the two risk questions; rubric version 2; the effort floor after the cut points on session and effort decisions; "valid answer is final" admits the floor; records hold the risk data.
- `decider-tier-scoring`: effort at creation applies the floor; the session decision record holds the risk data.
- `session-pool`: the launch and the effort re-decisions send the session's derived risk signals, and the rules fallback receives the work as risky when a signal is present.
- `decider-rules`: derives risk signals from files, with the meaning of each signal.
- `domain-contracts`: `SessionDecision` carries optional risk probabilities, validated from 0 to 1.

## Impact

- `packages/decider`: risk signal derivation and meanings (pure).
- `packages/contracts`: `SessionDecision.riskProbabilities`, validation, scripted fake.
- `packages/decider-system-one`: rubric v2 (risk questions, threshold, effort instruction), wire mapping, floor in session and effort decisions, record risk block in the effort JSON.
- `packages/session-pool`: risk signals of a session at launch and in `effort-ask.ts`; a port for the inline units' files; risky work for the rules thunk.
- `apps/web` composition: the port implemented over the units repository.
- Rubric version 2 restarts the tuning windows (they count only the current rubric version).
- No dependency, no DB migration, no public API or CLI change.
