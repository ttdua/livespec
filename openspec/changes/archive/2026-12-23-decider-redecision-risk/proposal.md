## Why

Risk that shows up after a session started cannot reach its effort. The risk questions `risk:irreversible` and `risk:security` are asked only at session creation; an effort re-decision gets the derived signal `migration` and nothing else. A chat message such as "this turned out to touch authentication" can therefore leave the session at `medium`, although the same words at creation would give at least `high`. Since `decider-redecision-context` (#184) a re-decision already sees the brief, the timeline and the triggers, so the decider now has what it needs to judge risk.

## What Changes

**Risk questions on effort re-decisions**
- From: an effort decision request asks only `effort` and MUST NOT ask a risk question.
- To: it asks `effort`, `risk:irreversible` and `risk:security`, with the same text and anchors as a session request.
- Reason: risk found after creation must be judged.
- Impact: non-breaking; an entry that gives no risk answer stays valid.

**Risk answer floor on effort re-decisions**
- From: only a derived signal floors a re-decided effort.
- To: a risk answer above 0.7 floors it at `high` too, and the risk block records the answers. The latest answers decide; an earlier answer floor is not carried over.
- Reason: creation and re-decision follow one rule, and low answers still let the effort go down.
- Impact: non-breaking.

**Session rubric version 5**
- From: the risk instructions name `work`, `facts` and `riskSignals`.
- To: they also name `timeline` and `triggers`, and say to judge the whole work, done or remaining, without a part that was dropped and will not ship.
- Reason: without this the decider is told to judge risk without looking at the new evidence.
- Impact: tuning counts only samples of the current version, so its windows restart.

**Effort answer contract**
- From: `EffortDecision` carries an effort, a reason and effort probabilities.
- To: it may also carry `riskProbabilities`, validated as on a session answer.
- Reason: the port is the only path for the answers.
- Impact: additive optional field.

The scenario "Effort request carries signals and no risk question" now holds only where no entry is called (a single offerable effort); the general case is the new scenario "Effort request carries signals and the risk questions". The name is kept because OpenSpec refuses to drop a scenario from a modified requirement.

Out of scope: new risk questions or signals, another threshold, stored risk state, risk data in tuning, and any change to which sessions or triggers are asked.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `decider-system-one`: the effort request asks the risk questions; the risk answers, floor and block cover effort decisions; rubric version 5.
- `domain-contracts`: an effort answer may carry risk probabilities, and they are validated.

## Impact

- `packages/contracts`: `EffortDecision` and `validateEffortDecision`.
- `packages/decider-system-one`: session rubric, System One wire, effort decision service.
- `packages/session-pool` and `apps/web`: no production change; one composition test.
- No dependency, database migration or UI change. Issue: #227.
