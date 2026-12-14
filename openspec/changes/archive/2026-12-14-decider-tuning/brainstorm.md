## Design Summary

The decider-tuning change tunes the stored effort cut points (`lowMax`, `mediumMax`, `highMax`), the tier cut points (`basicMax`, `broadMax`, `frontierMin`) and `lowerMargin` from recorded decisions. The goal is that work reaches the tier and effort its criteria call for, over a long time and without drifting to one side. The issue's "mix follows the owner's targets" serves that goal; it is not the goal itself.

Tuning **recalibrates Jev's score scale; it does not force the mix**. Jev decides which work needs which level from its rubric. Tuning moves a cut only when the realised mix has clearly left the target, and it never lowers spending when quality at the lower level is worse.

Five mechanisms, each against one risk:

| Mechanism | Rule | Against |
|---|---|---|
| Target band | Each level has a band of ±5 points around its target share. Inside the band nothing changes. | A real shift in workload (harder work) moves the mix inside the band, and Jev's judgement stands. Hard work is not pushed to `low` to fill 10%. |
| Long window | The latest 500 scored samples of a mode; tuning starts at 100; cooldown 100 samples per parameter. | A short burst of unusual work cannot pull a cut. |
| One effort sample per (session, phase) | See "Effort window" below. | A long main session dominating the window. |
| Cost asymmetry | A change that raises spending (more of a higher tier or effort) applies at once. A change that lowers spending applies only after two consecutive windows out of band and when quality at the lower level is not worse. A lowering is reverted when quality turns worse after it. | Noise can only cost money, never under-serve work. |
| Anchor | Each cut stays within seed ± 0.75 (and 0..3). A value outside is never stored; at the bound tuning stops for that parameter and shows a "calibration drift" warning for the owner. | Slow one-sided drift accumulating over months. |

### What enters a window

- **Jev's answered scores only** (tier score, effort score), never the tier or level a session ended up with. The independence rule (#150), the tier moves of `chooseModel`, the lowering margin, the move to the nearest offered level and the fix-loop `max` all act after the answer, so they never reach the windows.
- Decisions of **every role** enter. Excluding reviewer and verifier decisions would make the shared cut points miss the target over all sessions. The issue's criterion was revised to this in #148 during this brainstorm.
- A decision without a score never enters: entry `rules` (every entry failed, fix round 5, empty tier then rules from the start) or an answer without probabilities. A `tier-down` or a rules decision after `empty-tier` keeps Jev's tier score and enters.
- **Per mode**: a window holds the decisions of one mode only. The request carries the mode and its target mix, so Jev may score differently per mode.
- `frontierMin` is derived only from decisions where `frontier` was offered. A level whose target is 0% (`frontier` in `budget`, `basic` in `premium`) keeps its cut as none.

### Effort window

- One sample per (session, phase), because effort applies to a stretch of work.
- A subagent session is never re-decided, so its sample is the creation score.
- A main or Shaping session's sample for a phase is the score of its first milestone decision in that phase, when there is one. The session has read its context by then. Otherwise the creation score is used.
- Reason, from the owner: a session created from a bare reference ("issue #xx") is scored low at creation because Jev has no content yet. In livespec the request at creation carries no work description, and a main session receives its context only as its first Input. Tuning cannot fix that, because it recalibrates scale, not order. The request itself is tracked as follow-up #171 (`decider-work-brief`): the more Jev knows, the better its basis to decide.

### Metrics

Two metrics **decide**, and only to block or revert a lowering:

- first-attempt green rate and fix rounds per effort and tier of the implementer (from `usage-metrics`);
- the share of creation efforts raised at the next milestone (Jev correcting itself with more information).

The rest are **shown** next to each change line and in the read for the UI. None is applied until evidence supports it (pi-jev-pilot ADR 0005):

- the creation-to-first-milestone score gap per role and mode (evidence for #171);
- the share lowered at the next milestone;
- findings per review and stuck count per implementer tier and effort;
- cost per unit and cache loss after an effort change, per effort and tier;
- rules fallback and no-op shares;
- flip-flops;
- user overrides, when recorded.

### lowerMargin

- Tuned only on flip-flop: in one session, the level goes A→B→A across three consecutive milestones.
- When the flip-flop share of the re-decision window exceeds 10%, the margin rises by 0.05, up to 0.3. It is never lowered automatically.
- A rise is reverted when the next window's share is not lower.

### Visible and reversible

- One displayed line per change, for example `decider tune: standard effort cuts 0.38/0.98/1.83 → 0.42/1.05/1.90 (mix low 3% out of band) · undo`.
- Every change is recorded (parameter, from, to, cause, instant, the metrics shown) and the history is readable in one call.
- An undo restores the previous value and blocks that parameter for one cooldown.
- A manual edit of a cut by the owner is recorded with cause `user`, starts a cooldown, and tuning resumes after it. User overrides on a change, unit or launch never pass through the decider, so they never enter a window.

### Target mix

A domain setting per mode, editable, each mix summing to 100:

- effort: seeded 10/30/40/20 for all three modes;
- tier: seeded from `MODE_TARGETS`, with `frontierCap` as the frontier share.

Editing a target clears the cooldown of that mode.

## Alternatives Considered

### Alternative A: Pure position-rule tracking (the issue's first reading)
- **Approach**: After every cooldown, set the cuts to the position-rule values of the latest window. Revert when the new cuts fit the next 40 decisions worse than the old ones (counterfactual).
- **Pros**: Simplest; the mix always matches the target; deterministic.
- **Cons**: The mix is forced whatever the work is. A run of hard work pushes 10% of it to `low`, and a run of trivial work raises 20% of it to `xhigh`. The counterfactual revert almost never fires, because new cuts fitted on the latest window nearly always fit the next 40 better. It measures stability, not effect. There is no quality signal, and cuts can drift one way over months.
- **Why not chosen**: It optimises the proportion instead of putting each task at the right level, which is the owner's goal.

### Alternative B: Quality-driven tuning
- **Approach**: Move the cuts from outcome metrics: raise when first-attempt green drops at a level, lower when it holds.
- **Pros**: Aims directly at the right level per task.
- **Cons**: Outcomes are slow (a unit needs many decisions before it finishes) and noisy, and they depend on the model as much as on effort. The windows are small. With nothing to anchor it, the scale could wander.
- **Why not chosen**: Not enough evidence yet (ADR 0005). Quality is used here only as a guard against lowering.

### Alternative C: Filter windows by role (the issue's original criterion)
- **Approach**: Keep reviewer and verifier decisions out of the tier window by a recorded role.
- **Pros**: Matches the original issue text.
- **Cons**: The reason given (tier shifted by the independence rule or `chooseModel`) does not reach Jev's scores. The shared cuts would then miss the target over all sessions.
- **Why not chosen**: Replaced by "Jev's scores only, all roles" (#148 revised).

## Agreed Approach

Calibration within a band with cost asymmetry and an anchor (the Design Summary). It keeps Alternative A's position rule for the value of a change, so the issue's criterion "the new cut points equal the position rule's values" still holds whenever a change happens. It adds the band, the long window, the per-(session, phase) effort sample, the quality guard on lowering and the anchor. Together these stop the forcing of the mix and the long-run drift. Quality signals move from "shown" to "applied" only with evidence.

## Key Decisions

1. **Scores, not outcomes, fill the windows**, from every role. Only decisions without a score are excluded (#148 revised).
2. **Window per mode**: 500 samples, minimum 100, cooldown 100 per parameter. Effort and tier are counted separately with the same values.
3. **A parameter is a cut set**: the effort cuts of a mode, the tier cuts of a mode, or `lowerMargin` of a mode. A change writes the whole set through the same validated `saveParameters` / `saveTierParameters`, so the cuts stay in order. At most one change per tuning step, across every parameter: a revert first, then the set furthest out of band.
4. **Change value = the position rule** (`floor((p × n + 50) / 100)` at cumulative target shares), reused from `decider-rules`, not rewritten.
5. **Band ±5 points**, raise at once, lower after two consecutive out-of-band windows and only when the quality guard holds; a lowering is reverted by the quality guard.
6. **Anchor seed ± 0.75**; at the bound, stop and warn.
7. **Effort sample per (session, phase)**, with the first milestone score preferred for main and Shaping sessions.
8. **Target mix per mode as data**, edits clear the mode's cooldown; owner edits of cuts are recorded with cause `user` and start a cooldown.
9. **`lowerMargin`** only rises on flip-flops, up to 0.3.
10. **Never tuned**: the offered ceiling `xhigh`, fix round 5 `max`, the closed milestone list, user overrides.
11. **Follow-up #171**: send a work brief at session creation (out of scope here).

### Existing requirements involved

- `decider-system-one` › *Recorded decisions and events*: the session and effort records must also keep the session role and the phase kind, so the effort window can sample per (session, phase) and the UI can show the mix per role. This is an additive change to that requirement; no existing scenario changes.
- `decider-system-one` › *Effort parameter seed* and `decider-tier-scoring` › *Tier parameter seed*: unchanged. Tuning writes through the same validation, and seeding still never overwrites.
- `decider-system-one` › *Effort level from cut points* and `decider-tier-scoring` › *Tier from stored cut points*: unchanged. They keep reading stored parameters.
- `decider-rules` (`cutPointsFor`, the rules fallback's own window): unchanged; only the position helper is reused.
- `usage-metrics` › *Unit rounds* and *Cache metrics*: read only, through a port with an in-memory fake.
- `domain-contracts` › *Domain event catalog*: gains one event for an applied tuning change (additive).

## Open Questions

None blocking. Numbers (band 5 points, window 500, cooldown 100, anchor ± 0.75, flip-flop 10%, margin step 0.05 up to 0.3) are starting values stored as data and may be revised from the shown metrics.
