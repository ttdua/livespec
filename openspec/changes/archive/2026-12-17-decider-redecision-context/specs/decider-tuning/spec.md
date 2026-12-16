## MODIFIED Requirements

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
