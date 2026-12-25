# decider-tuning Specification

## Purpose

Defines the bounded automatic tuning of the decider's stored parameters in `@livespec/decider-system-one`:
- windows of Jev's answered tier and effort scores per project mode, with one effort sample per session and phase segment;
- target mixes and a tuning policy as data, seeded and editable;
- cut points from the position rule, changed only when the realised mix leaves a band, with raises applied at once and lowerings guarded by quality and reverted when quality turns worse;
- an anchor to the seed with a drift stop, cooldowns, one change per step and `lowerMargin` raised on flip-flops;
- a history with display lines, undo, owner edits, the `decider.tuned` app event, an overview and the `QualitySignals` port.

## Requirements


### Requirement: Tuning in the decider module
`@livespec/decider-system-one` SHALL provide a tuning service that tunes three parameters per project mode (`budget`, `standard`, `premium`): the effort cut set (`lowMax`, `mediumMax`, `highMax`), the tier cut set (`basicMax`, `broadMax`, `frontierMin`) and `lowerMargin`. The tuning logic SHALL live in the module's pure `domain` code under the existing purity guard. A tuned value MUST be written only through the store's validated parameter writes, which refuse what `saveParameters` and `saveTierParameters` refuse.

#### Scenario: Tuning writes through the validated store
- **WHEN** a tuning step computes an effort cut set whose `lowMax` equals its `mediumMax`
- **THEN** nothing is stored, the stored cuts are unchanged, and one warning is logged

#### Scenario: Tuning logic is pure
- **WHEN** the purity guard scans `packages/decider-system-one/src/domain/tuning`
- **THEN** it reports no impure call and no import other than `@livespec/contracts`, `@livespec/decider` and relative paths

### Requirement: Never tuned automatically
Tuning MUST NOT change the offered effort ceiling `xhigh`, the fix-loop round 5 `max`, the effort trigger kinds fixed by `decider-system-one`, or a user override on a change, unit or launch. Such overrides do not pass through the decider and MUST NOT enter a window.

#### Scenario: Only stored parameters change
- **WHEN** a tuning step applies a change
- **THEN** the only stored values that differ are the effort cuts, tier cuts or `lowerMargin` of one mode

### Requirement: Tier window
The tier window of a mode SHALL hold the tier scores Jev answered, never the tier a session ended up with. It takes:
- one sample per session decision of that mode with a tier score and an entry other than `rules`;
- one sample per rules decision reached after `empty-tier` that carries `answeredBy` and a tier score.

Decisions of every session role SHALL enter. Only session decisions asked under the current rubric version SHALL enter; a record without a rubric version counts as version 0. A decision without a tier score MUST NOT enter. A decision that chose no model MUST NOT enter, and of several decisions of one session only the latest that chose a model SHALL enter. The window SHALL keep the latest `window` samples.

#### Scenario: Reviewer decisions enter
- **WHEN** a mode has 60 scored implementer decisions and 50 scored reviewer decisions
- **THEN** the tier window of that mode holds 110 samples

#### Scenario: Rules decisions never enter
- **WHEN** a session decision is decided by the rules after every entry failed
- **THEN** it adds no sample to the tier window

#### Scenario: Answer without probabilities never enters
- **WHEN** an entry answers a session request with a tier, model and effort and no probabilities
- **THEN** the decision adds no sample to any window

#### Scenario: Tier down keeps Jev's score
- **WHEN** a session decision requested `deep` from a tier score of 1.9 and used `broad` by `tier-down`
- **THEN** the tier window gains a sample with score 1.9

#### Scenario: Rules after an empty tier
- **WHEN** an entry answered tier score 1.2 and effort score 1.5, the requested tier was empty, and the rules decided with `answeredBy` set
- **THEN** the tier window gains the sample 1.2, and the effort window gains nothing from that decision

#### Scenario: Modes are not mixed
- **WHEN** 120 scored decisions are recorded in mode `standard` and 30 in mode `budget`
- **THEN** the `standard` tier window holds 120 samples and the `budget` window 30

#### Scenario: Window keeps the latest samples
- **WHEN** a mode has 620 scored session decisions, each session with 10 trigger decisions, and `window` is 500
- **THEN** the tier window holds the latest 500 session decisions

#### Scenario: Older rubric never enters
- **WHEN** a mode has 80 scored session decisions under rubric version 0 and 30 under the current version 1
- **THEN** the tier window of that mode holds 30 samples

#### Scenario: Refused decision never enters
- **WHEN** a session decision with tier score 0.4 ended with `no-candidate` because its tier was busy, and the same session is decided again with tier score 0.5 and gets a model
- **THEN** the tier window gains the sample 0.5 only

#### Scenario: Launch decided on two models counts once
- **WHEN** a session was decided on `model-a` with tier score 1.1, the model was disabled before the launch, and the session was decided on `model-b` with tier score 1.3
- **THEN** the tier window gains the sample 1.3 only, and the effort window holds one sample for segment 0 of that session

### Requirement: Effort window per phase segment
The effort window of a mode SHALL take one sample per session and phase segment, from the latest `window` sessions of the mode whose session decision was asked under the current rubric version (a record without one counts as version 0) and chose a model (the latest such decision of the session), keeping the latest `window` samples. A trigger decision is an effort decision recorded with at least one effort trigger. The segments of a session are defined as follows:
- Segment 0 starts at the session's creation.
- Each trigger decision whose batch holds a `phase` trigger starts the next segment, and its own decision belongs to that segment. A phase transition is known to tuning only through such a recorded decision; a session that records none (a subagent, or a model flagged `effort-change-breaks-cache`) has segment 0 only, as before this change, since no effort decision of its milestones was recorded either.

A sample SHALL come from a scored decision, meaning an entry other than `rules` with an effort score:
- the sample of a segment is the first scored trigger decision inside it;
- when segment 0 has none, its sample is the creation score;
- a later segment without one gives no sample.

The sample's instant is that of the decision it comes from.

#### Scenario: Subagent gives its creation score
- **WHEN** an implementer session is created with effort score 1.2
- **THEN** the effort window gains one sample 1.2 for that session

#### Scenario: First milestone replaces the creation score
- **WHEN** a main session is created with effort score 0.2 and its first gate milestone in that phase is scored 1.4
- **THEN** segment 0 of that session gives the sample 1.4, not 0.2

#### Scenario: One sample per phase segment
- **WHEN** a main session has three scored gate milestones, then a phase milestone scored 1.0, then an answer milestone scored 2.0
- **THEN** the session gives two samples: the first gate score and 1.0

#### Scenario: Chat decision counts as a trigger decision
- **WHEN** a main session is created with effort score 0.2 and its first decision in that phase is a scored batch of one `chat` trigger with score 1.1
- **THEN** segment 0 of that session gives the sample 1.1

#### Scenario: Batch with a phase trigger starts a segment
- **WHEN** a main session has a scored `chat` decision 0.9, then a scored decision 1.6 of a batch holding a `phase` and a `chat` trigger
- **THEN** the session gives two samples: 0.9 and 1.6

#### Scenario: Kept level gives no sample
- **WHEN** every entry fails at the phase milestone that starts a segment and no other trigger decision follows in it
- **THEN** that segment gives no sample

#### Scenario: Session of an older rubric gives no sample
- **WHEN** a main session whose session decision has no rubric version has a scored gate milestone
- **THEN** that session gives no effort sample

#### Scenario: Session decided again counts once
- **WHEN** a session has one decision that ended with `no-candidate`, one that chose a model, and one scored effort decision in segment 0
- **THEN** the effort window holds one sample of that session

### Requirement: Minimum window
A cut set MUST NOT change while its window holds fewer than `minWindow` samples. Effort and tier windows SHALL be counted separately, and the stored value SHALL stay as it is.

#### Scenario: Too few decisions
- **WHEN** the `standard` tier window holds 99 samples whose mix is far out of band
- **THEN** a tuning step changes no parameter

#### Scenario: Effort and tier are counted separately
- **WHEN** the `standard` tier window holds 150 samples and its effort window 40, both out of band
- **THEN** only the tier cut set of `standard` may change

### Requirement: Target mixes
The module SHALL store a target mix per mode and kind, as data, with the instant it was last set:
- **effort:** `low`, `medium`, `high` and `xhigh`, integers from 1 to 97 summing to 100, seeded 10/30/40/20 for every mode;
- **tier:** `basic`, `broad`, `deep` and `frontier`, integers of at least 0 summing to 100 with `broad` at least 1, seeded from `MODE_TARGETS` with `frontierCap` as the frontier share.

A mix breaking these rules MUST be refused with `invalid-targets` and an issue per bad field. Seeding MUST NOT overwrite a stored mix.

#### Scenario: Seed targets
- **WHEN** the targets are read after seeding
- **THEN** effort is 10/30/40/20 in every mode, and tier is `budget` 50/40/10/0, `standard` 20/53/26/1 and `premium` 0/50/47/3

#### Scenario: Mix not summing to 100
- **WHEN** the effort mix of `budget` is set to 10/30/40/30
- **THEN** the result is `invalid-targets` and the stored mix is unchanged

#### Scenario: Seeding keeps an edited mix
- **WHEN** the effort mix of `premium` is set to 5/25/45/25 and the store is seeded again
- **THEN** the effort mix of `premium` is still 5/25/45/25

### Requirement: New target clears states
Setting a target mix SHALL clear the cooldown (block included), pending lowering and drift states of the cut set of that mode and kind; an effort mix SHALL also clear the reverted-value memory of that mode's `lowerMargin`. A later step MAY change that cut set at once.

#### Scenario: Target edit clears drift
- **WHEN** the tier cut set of `budget` is in `drift` and the owner sets a new tier mix for `budget`
- **THEN** the `drift` state is cleared

#### Scenario: Target edit lifts the cooldown
- **WHEN** the effort cuts of `standard` changed 20 samples ago, the owner sets a new effort mix for `standard`, and the window is out of band with too many `low` samples
- **THEN** the next step changes the effort cuts of `standard`

### Requirement: Tuning policy
The module SHALL store one tuning policy as data. The seed values are:

| Field | Seed |
|---|---|
| `window` | 500 |
| `minWindow` | 100 |
| `cooldown` | 100 |
| `band` | 5 |
| `frontierBand` | 1 |
| `anchor` | 0.75 |
| `qualityGap` | 10 |
| `roundsGap` | 0.5 |
| `minUnits` | 20 |
| `raisedMax` | 20 |
| `flipFlopMax` | 10 |
| `marginStep` | 0.05 |
| `marginMax` | 0.3 |

A policy with a non-positive or non-finite value, or with `minWindow` above `window`, MUST be refused with `invalid-policy`. Seeding MUST NOT overwrite a stored policy.

#### Scenario: Seed policy
- **WHEN** the policy is read after seeding
- **THEN** it holds the seed values listed

#### Scenario: Policy refused
- **WHEN** a policy with `minWindow` 600 and `window` 500 is set
- **THEN** the result is `invalid-policy` and the stored policy is unchanged

#### Scenario: Policy set
- **WHEN** a policy with `band` 3 and the other seed values is set
- **THEN** later steps use a band of 3 points

### Requirement: Realised mix and band
The realised mix of a window SHALL be the share of its samples per level, each score mapped through the current cut set the same way the decider maps it, with no lowering margin. A tier sample maps to `frontier` only when `frontier` was offered.
- **Out of band:** for `low`…`xhigh` and for `basic`, `broad` and `deep`, the share over all samples differs from its target by more than `band` points; or the frontier share, measured over the frontier-offered samples, exceeds the frontier target by more than `frontierBand` points.
- **Distance:** a window's distance from its target is the largest of these gaps.

A cut set whose window is in band MUST NOT change.

#### Scenario: In band, no change
- **WHEN** the realised effort mix of `standard` is 12/28/41/19 against 10/30/40/20
- **THEN** a tuning step leaves the effort cuts of `standard` unchanged

#### Scenario: Out of band
- **WHEN** the realised effort mix of `standard` is 22/30/32/16 against 10/30/40/20
- **THEN** the effort cut set of `standard` is a candidate with distance 12

#### Scenario: Frontier over its band
- **WHEN** 200 of the `premium` tier samples were offered frontier and 10 of them map to `frontier` against a frontier target of 3
- **THEN** the tier window of `premium` is out of band

### Requirement: New cut points by the position rule
A new cut set SHALL be computed from the window with the position rule of `decider-rules`: the sorted score at position `floor((p × n + 50) / 100)`, clamped to 1..n, for the cumulative target share p.
- **Effort:**
  - `lowMax` at p = low;
  - `mediumMax` at p = low + medium;
  - `highMax` at p = low + medium + high.
- **Tier:**
  - `basicMax` at p = basic, or none when basic is 0;
  - `broadMax` at p = basic + broad;
  - `frontierMin` by the frontier rule of `decider-rules` with the frontier share as its cap, over the frontier-offered samples only. When fewer than `minWindow` samples were offered frontier, the stored `frontierMin` SHALL be kept.

On distinct scores, the realised mix of the window under the new effort cuts, `basicMax` and `broadMax` SHALL be within one position of each cumulative target.

#### Scenario: Known window
- **WHEN** the `standard` effort window holds the 100 scores 0.03 × k for k = 1…100 against 10/30/40/20
- **THEN** the new cuts are `lowMax` 0.30, `mediumMax` 1.20 and `highMax` 2.40, and the realised mix under them is 10/30/40/20

#### Scenario: Basic share zero
- **WHEN** the tier cuts of `premium` are recomputed with `basic` 0
- **THEN** `basicMax` stays none

#### Scenario: Few frontier-offered samples
- **WHEN** the `standard` tier window holds 300 samples, 60 of them offered frontier
- **THEN** the new tier cut set keeps the stored `frontierMin`

### Requirement: Anchor and drift stop
Each computed cut SHALL lie within its seed value ± `anchor` and within 0..3. A cut whose seed is none SHALL be bounded by 0..3 only. The anchor SHALL be checked before the direction of the change. A cut set with any cut outside its bounds:
- MUST NOT be stored;
- SHALL put the cut set in the `drift` state and record one unapplied history entry with cause `drift`.

A cut set in `drift` MUST NOT be tuned until an owner edit of it or a new target mix for its mode and kind clears the state.

#### Scenario: Value outside the anchor
- **WHEN** a step for `standard` computes `highMax` 2.70 and the seed is 1.83 with anchor 0.75
- **THEN** no cut is stored, the effort cut set of `standard` is in `drift`, and a `drift` entry is recorded

#### Scenario: Drift blocks later steps
- **WHEN** the effort cut set of `standard` is in `drift` and a later step finds it out of band within the anchor
- **THEN** it does not change

#### Scenario: Owner edit clears drift
- **WHEN** the owner edits the effort cuts of `standard` while they are in `drift`
- **THEN** the `drift` state is cleared and tuning resumes after the cooldown

### Requirement: Raising applies at once
A change raises spending when the window's mean level rank under the new cut set is higher than under the current one. Such a change SHALL be applied at the step that computes it when no cooldown, block or drift state holds, and it SHALL clear a pending lowering of that cut set.

#### Scenario: Raise at once
- **WHEN** the `standard` effort window has too many `low` samples and the new cuts are 0.32/0.90/1.75 against the stored 0.38/0.98/1.83
- **THEN** the step stores the new effort cuts of `standard` and records the change with cause `tune`

### Requirement: Lowering waits for a later look
A change that does not raise the mean level rank is a lowering. A lowering SHALL first be stored as pending with its instant, and no cut changes. It becomes due when at least `cooldown` samples have arrived after the pending instant: the later look at the window that the brainstorm calls a second window. A due lowering SHALL be applied only when, at that step:
- the window is still out of band in the lowering direction;
- the quality guard holds.

The cut set stored SHALL be the one recomputed at that step. An in-band step SHALL clear a pending lowering.

#### Scenario: Lowering waits
- **WHEN** a step finds the `standard` effort window out of band with too many `xhigh` samples
- **THEN** no cut changes and a pending lowering is recorded

#### Scenario: Back in band clears the pending lowering
- **WHEN** a pending lowering exists and the next step finds the window in band
- **THEN** the pending lowering is cleared

### Requirement: Quality guard on lowering
The quality guard SHALL use the quality signals per builder effort for effort cuts, and per builder tier for tier cuts. It SHALL hold only when, for every pair of adjacent levels where the new cuts move share from the higher level to the lower one:
- both levels have at least `minUnits` units;
- the lower level's first-attempt green rate is at least the higher level's minus `qualityGap` points;
- the lower level's rounds per unit are at most the higher level's plus `roundsGap`.

For effort cuts, the raised share SHALL also be at most `raisedMax` percent: over the window's main and Shaping sessions that have both a scored creation decision and a scored first trigger decision asked under the current rubric version (a record without a version counts as version 0), the share whose first trigger decision level is above the creation level. A change that moves no share to a lower level needs no pair check. The guard values SHALL be recorded with the change.

A change whose cuts move some shares up and others down is classified by its mean level rank alone.

#### Scenario: Lowering applied after the guard holds
- **WHEN** a pending lowering is due, the window is still out of band the same way, `medium` has 30 units at 80% first-attempt green and 1.3 rounds, and `high` has 30 units at 84% and 1.2 rounds
- **THEN** the step stores the recomputed cuts and records the change with cause `tune`

#### Scenario: Quality blocks a lowering
- **WHEN** a pending lowering is due and `medium` units are 65% first-attempt green against 84% for `high`
- **THEN** no cut changes and the lowering stays pending, with the guard reason readable in the overview

#### Scenario: Too few units blocks a lowering
- **WHEN** a pending lowering is due and `medium` has 12 units
- **THEN** no cut changes

#### Scenario: Older rubric pairs do not count in the raised share
- **WHEN** a pending effort lowering is due, and the window's only pairs are 10 sessions whose creation and first trigger decision have no rubric version, all raised
- **THEN** the raised share is not computed from them, the raised-share check passes for want of pairs, and the guard decides on the pair checks alone

#### Scenario: Current rubric pairs count in the raised share
- **WHEN** a pending effort lowering is due and the window holds 10 sessions whose creation and first trigger decision were both asked under the current rubric version, 4 of them raised, with `raisedMax` 30
- **THEN** the raised share is 40 and the lowering is blocked

### Requirement: Revert of a lowering
At the first step at least `cooldown` samples after an applied lowering, the service SHALL compare the guard values with those recorded at the change. It SHALL revert when any of these holds:
- the lower level's first-attempt green rate fell by more than `qualityGap` points;
- its rounds per unit rose by more than `roundsGap`;
- for effort, the raised share, over pairs of the current rubric version, exceeds `raisedMax`; with no such pair this criterion does not hold.

On revert it SHALL store the previous cut set, record an entry with cause `revert` naming the lowering, and block the cut set for one cooldown. A lowering whose values were changed since, by an owner edit or undo, MUST NOT be reverted.

#### Scenario: Worse quality reverts
- **WHEN** a lowering was applied with `medium` at 80% first-attempt green, and 100 samples later `medium` is at 66%
- **THEN** the previous cuts are stored again, the history holds a `revert` entry naming the lowering, and the cut set does not change by `tune` for the next 100 samples

#### Scenario: Stable quality keeps the lowering
- **WHEN** 100 samples after a lowering `medium` is at 78% with unchanged rounds
- **THEN** the cuts stay

#### Scenario: No current-version pairs cause no revert
- **WHEN** a lowering was applied, quality is unchanged 100 samples later, and the window holds no pair asked under the current rubric version
- **THEN** the cuts stay

### Requirement: One change per step and cooldown
A tuning step SHALL apply at most one change across every parameter of every mode, chosen in this order:
1. a due revert;
2. among cut sets not held by cooldown, block, drift or a pending lowering that is not due, the one with the largest distance (effort before tier, then `budget`, `standard`, `premium` on a tie);
3. a `lowerMargin` change.

Recording a pending lowering or a drift state SHALL NOT count as the step's change. A cut set MUST NOT change by `tune` until at least `cooldown` samples of its window arrived after the latest of these, unless a target edit since then cleared the state:
- its latest applied change;
- its latest revert or undo;
- its latest owner edit.

#### Scenario: One change per step
- **WHEN** both the effort and the tier cut sets of `standard` are due to rise in the same step, the effort one with distance 8 and the tier one with distance 12
- **THEN** only the tier cut set changes in that step

#### Scenario: Cooldown holds
- **WHEN** the effort cuts of `budget` changed 40 samples ago and the window is out of band again
- **THEN** the effort cuts of `budget` do not change

### Requirement: Lowering margin tuned on flip-flops
The flip-flop share of a mode SHALL be computed over its latest `window` trigger decisions (effort decisions recorded with at least one effort trigger) with an entry other than `rules`:
- the decisions are ordered per session;
- among consecutive triples of one session's levels, the share that go A→B→A with A ≠ B.

The margin SHALL rise when at least `minWindow` such decisions exist and the share exceeds `flipFlopMax` percent:
- by `marginStep`, rounded to 2 decimals, up to `marginMax`;
- with the cuts unchanged.

The margin MUST NOT be lowered automatically.

Revert and cooldown:
- At the first step with at least `minWindow` trigger decisions after a rise, the flip-flop share over the decisions after the rise SHALL be compared with the share at the rise. A share not lower SHALL revert the rise with cause `revert`.
- A reverted value MUST NOT be tried again until an effort target edit or an owner edit of that mode.
- The margin's cooldown is counted in trigger decisions, including those made by policy with no call (fix round 5, a single offered level): they are excluded from the shares, not from the cooldown count.

#### Scenario: Flip-flops raise the margin
- **WHEN** 120 trigger decisions of `standard` give a flip-flop share of 14% and `lowerMargin` is 0.1
- **THEN** `lowerMargin` of `standard` becomes 0.15

#### Scenario: Margin cap
- **WHEN** `lowerMargin` is 0.3 and the flip-flop share is 20%
- **THEN** `lowerMargin` stays 0.3

#### Scenario: No improvement reverts
- **WHEN** a rise to 0.15 was made at a 14% share and the 100 trigger decisions after it give a share of 15%
- **THEN** `lowerMargin` returns to 0.1 with cause `revert`, and 0.15 is not tried again

#### Scenario: Policy decisions count toward the margin cooldown
- **WHEN** the margin of `standard` rose and, after it, 60 answered trigger decisions and 40 single-offered-level decisions with a trigger were recorded, with `cooldown` 100
- **THEN** the margin's cooldown is over

### Requirement: Tuning history
Every applied change, revert, undo, owner edit and drift stop SHALL be recorded with:
- id, parameter and mode;
- cause (`tune`, `revert`, `undo`, `user` or `drift`);
- whether it was applied;
- the previous and new values;
- the instant;
- the metrics it was based on;
- for a revert or an undo, the history id it reverts;
- one display line.

`history({ mode?, limit })` SHALL return the entries newest first in one call and one store read.

#### Scenario: Change recorded
- **WHEN** a step lowers the effort cuts of `standard` from 0.38/0.98/1.83 to 0.32/0.90/1.75 by raising spending
- **THEN** one history entry holds both sets with cause `tune` and the metrics of the window

#### Scenario: History in one read
- **WHEN** the history holds 5 entries and then 500 entries and is read with a counting store
- **THEN** both reads use the same number of store reads

### Requirement: Display line and event
The display line SHALL read `decider tune: <mode> <parameter> <from> → <to> (<reason>)`. It SHALL end with ` · undo` only for an applied entry with cause `tune`, `revert` or `user`. After the entry is stored the service SHALL publish the app event `decider.tuned` with `parameter`, `mode`, `cause` and `line`. A failing bus MUST NOT fail the step.

#### Scenario: Line of an applied change
- **WHEN** the effort cuts of `standard` change from 0.38/0.98/1.83 to 0.32/0.90/1.75
- **THEN** one `decider.tuned` event carries a line naming `standard`, both sets and the reason, ending with ` · undo`

#### Scenario: Drift line has no undo
- **WHEN** a drift stop is recorded
- **THEN** its line does not end with ` · undo`

### Requirement: Undo
`undo(historyId)` SHALL restore the previous value of the latest applied change of its parameter and mode, record an entry with cause `undo` naming it, and block the parameter for one cooldown.
- An entry that is not the latest applied change of its parameter MUST be refused with `not-latest`.
- An unknown id MUST be refused with `not-found`.

#### Scenario: Undo restores
- **WHEN** the latest change of the effort cuts of `standard` is undone
- **THEN** the previous cuts are stored, an `undo` entry is recorded, and the next step does not change that parameter by `tune`

#### Scenario: Undo of an older change
- **WHEN** an earlier change of a parameter that changed again since is undone
- **THEN** the result is `not-latest` and nothing changes

#### Scenario: Undo restores an absent cut
- **WHEN** a change of the tier cuts of `budget` set a `frontierMin` where none was stored, and it is undone
- **THEN** `frontierMin` of `budget` is none again

#### Scenario: Unknown entry
- **WHEN** an id that is not in the history is undone
- **THEN** the result is `not-found`

### Requirement: Owner edits
`editEffortParameters` and `editTierParameters` SHALL store the owner's values through the validated store methods and record a history entry with cause `user` for each parameter whose value changed. For each such parameter they SHALL clear its `drift` and pending states and start its cooldown. Tuning SHALL resume after the cooldown. Seeding MUST NOT overwrite an edited or tuned value.

#### Scenario: Owner edit starts a cooldown
- **WHEN** the owner sets `mediumMax` of `standard` to 1.1 and 50 samples later the window is out of band
- **THEN** the effort cuts of `standard` stay as the owner set them

#### Scenario: Cuts and margin edited together
- **WHEN** the owner changes `mediumMax` and `lowerMargin` of `standard` in one edit
- **THEN** two `user` entries are recorded, one for `effort-cuts` and one for `lower-margin`

#### Scenario: Margin edit leaves the cuts free
- **WHEN** the owner changes only `lowerMargin` of `standard`
- **THEN** a `user` entry is recorded for `lower-margin` only, and the effort cuts keep their own cooldown

#### Scenario: Seeding keeps tuned values
- **WHEN** tuning stored `highMax` 1.9 for `standard` and the store is seeded again
- **THEN** `highMax` of `standard` is still 1.9

### Requirement: Tuning overview
`overview()` SHALL return, per mode, the tuning state in one call, with a number of store reads that does not depend on the number of rows:
- **Parameters:** the effort and tier parameters, the targets, the window sizes and the realised mixes (the tier mix also per session role).
- **States:** the pending, block and drift states, each with its reason.
- **Decider shares:** the rules-fallback share (session decisions and trigger decisions), the no-op share (trigger decisions), the flip-flop share, the shares of creation efforts raised and lowered at the next trigger decision (pairs of the current rubric version), and, per rubric version, the mean gap per role between a session's creation effort score and its first trigger decision score asked under that same version. An effort record without a trigger, and an effort decision made by policy with no call (fix round 5, a single offered level; told apart from a kept failure by its non-null answer), SHALL NOT count in any share; a trigger decision kept after every entry failed SHALL count in the rules-fallback share and in the no-op share's denominator and numerator. A session whose session decision and first trigger decision were asked under different rubric versions SHALL give no gap, so sessions created under an earlier version show no gap row once their trigger decisions are recorded under the current one.

#### Scenario: Overview of a mode
- **WHEN** `standard` has 150 tier samples, a pending effort lowering blocked by too few units, and a creation-to-milestone gap of 0.6 for `main`
- **THEN** the overview of `standard` holds the tier mix, the pending lowering with reason `too few units`, and the gap 0.6 for `main` under the current rubric version

#### Scenario: Chat decision counts in the creation gap
- **WHEN** a main session is created with effort score 0.4 and its first trigger decision is a scored `chat` batch with score 1.4, and no other main session is in the window
- **THEN** the overview of its mode shows the gap 1.0 for `main` under the current rubric version

#### Scenario: Gap per rubric version
- **WHEN** a mode has one main session created at score 0.2 with first trigger decision 1.4, both without a rubric version, and one created at 0.8 with first trigger decision 1.0, both under version 2
- **THEN** the overview shows the gap 1.2 for `main` under version 0 and 0.2 under version 2

#### Scenario: Versions are never paired across
- **WHEN** a main session's creation decision has no rubric version and its first trigger decision is under version 2
- **THEN** the session gives no gap and no raised or lowered pair

#### Scenario: Shares ignore records without a trigger
- **WHEN** a mode has 4 trigger decisions, one of them a no-op and one by the rules, and one fix-round-5 rule record without a trigger
- **THEN** the overview shows a no-op share of 25 and counts the fix-round-5 record in no share

#### Scenario: Policy decisions count in no share
- **WHEN** a mode has 3 answered trigger decisions, 1 trigger decision kept after every entry failed, 1 fix-round-5 decision with a `chat` trigger and 1 single-offered-level decision with a `gate` trigger
- **THEN** the effort part of the rules-fallback share is 1 out of 4; with one of the answered decisions a no-op, the no-op share is 2 out of 4 (that one and the kept failure)

### Requirement: Shown quality metrics
`overview()` SHALL also return the quality signals of the windows' time span:
- per builder effort and per builder tier: units, first-attempt green, rounds per unit, findings per unit review and mean cost per unit;
- the stuck count of the span;
- the cache losses after an effort change per model.

None of them SHALL change a parameter except through the quality guard.

#### Scenario: Shown metrics do not tune
- **WHEN** the cost per unit at effort `xhigh` doubles and every window is in band
- **THEN** no parameter changes and the overview shows the new cost

### Requirement: Tuning trigger
After each `decider.decided` event of kind `session` or `effort`, the service SHALL enqueue one tuning step and return at once. A step SHALL read the quality signals only when it has a due lowering or a revert check; a failed quality read SHALL leave those undecided and let the other parameters be tuned. Steps SHALL run one at a time on a queue of their own, not shared with the decision path, each inside a span `deciders.tune` of the injected `Tracer`. A failing step MUST be logged and MUST NOT fail or delay a decision. The service SHALL expose `idle()`, resolving when the queue is empty.

#### Scenario: Step after a decision
- **WHEN** a session decision is recorded and published and `idle()` is awaited
- **THEN** one tuning step ran, in a span `deciders.tune`

#### Scenario: Failing step
- **WHEN** the store read fails during a step
- **THEN** the decision was returned without waiting for the step, the step changes nothing, and the failure is logged

#### Scenario: Failing quality read blocks only lowering
- **WHEN** reading the quality signals fails during a step that has a due lowering of the effort cuts of `budget` and a raise of the tier cuts of `standard`
- **THEN** the lowering stays pending, the tier raise is applied, and the failure is logged

### Requirement: Quality signals port
The module SHALL read quality through a `QualitySignals` port, given a time span. The port SHALL return:
- per builder effort and per builder tier: units, first-attempt green rate, rounds per unit, findings per unit review and mean cost per unit;
- the stuck count;
- the cache losses after an effort change per model.

The `fakes` entry SHALL provide an in-memory `QualitySignals`.

#### Scenario: Fake signals drive the guard
- **WHEN** the in-memory signals report `medium` 30 units at 80% and `high` 30 units at 84%, with equal rounds, for a due lowering
- **THEN** the guard holds
