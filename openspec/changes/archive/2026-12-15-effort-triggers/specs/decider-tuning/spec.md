## MODIFIED Requirements

### Requirement: Never tuned automatically
Tuning MUST NOT change the offered effort ceiling `xhigh`, the fix-loop round 5 `max`, the effort trigger kinds fixed by `decider-system-one`, or a user override on a change, unit or launch. Such overrides do not pass through the decider and MUST NOT enter a window.

#### Scenario: Only stored parameters change
- **WHEN** a tuning step applies a change
- **THEN** the only stored values that differ are the effort cuts, tier cuts or `lowerMargin` of one mode

### Requirement: Effort window per phase segment
The effort window of a mode SHALL take one sample per session and phase segment, from the latest `window` sessions of the mode whose session decision was asked under the current rubric version (a record without one counts as version 0), keeping the latest `window` samples. A trigger decision is an effort decision recorded with at least one effort trigger. The segments of a session are defined as follows:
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

### Requirement: Quality guard on lowering
The quality guard SHALL use the quality signals per builder effort for effort cuts, and per builder tier for tier cuts. It SHALL hold only when, for every pair of adjacent levels where the new cuts move share from the higher level to the lower one:
- both levels have at least `minUnits` units;
- the lower level's first-attempt green rate is at least the higher level's minus `qualityGap` points;
- the lower level's rounds per unit are at most the higher level's plus `roundsGap`.

For effort cuts, the raised share SHALL also be at most `raisedMax` percent: over the window's main and Shaping sessions that have both a scored creation decision and a scored first trigger decision, the share whose first trigger decision level is above the creation level. A change that moves no share to a lower level needs no pair check. The guard values SHALL be recorded with the change.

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
- The margin's cooldown is counted in trigger decisions.

#### Scenario: Flip-flops raise the margin
- **WHEN** 120 trigger decisions of `standard` give a flip-flop share of 14% and `lowerMargin` is 0.1
- **THEN** `lowerMargin` of `standard` becomes 0.15

#### Scenario: Margin cap
- **WHEN** `lowerMargin` is 0.3 and the flip-flop share is 20%
- **THEN** `lowerMargin` stays 0.3

#### Scenario: No improvement reverts
- **WHEN** a rise to 0.15 was made at a 14% share and the 100 trigger decisions after it give a share of 15%
- **THEN** `lowerMargin` returns to 0.1 with cause `revert`, and 0.15 is not tried again

### Requirement: Tier window
The tier window of a mode SHALL hold the tier scores Jev answered, never the tier a session ended up with. It takes:
- one sample per session decision of that mode with a tier score and an entry other than `rules`;
- one sample per rules decision reached after `empty-tier` that carries `answeredBy` and a tier score.

Decisions of every session role SHALL enter. Only session decisions asked under the current rubric version SHALL enter; a record without a rubric version counts as version 0. A decision without a tier score MUST NOT enter. The window SHALL keep the latest `window` samples.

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

### Requirement: Tuning overview
`overview()` SHALL return, per mode, the tuning state in one call, with a number of store reads that does not depend on the number of rows:
- **Parameters:** the effort and tier parameters, the targets, the window sizes and the realised mixes (the tier mix also per session role).
- **States:** the pending, block and drift states, each with its reason.
- **Decider shares:** the rules-fallback and no-op shares, the flip-flop share, the shares of creation efforts raised and lowered at the next trigger decision, and the mean gap per role between a session's creation effort score and its first trigger decision score.

#### Scenario: Overview of a mode
- **WHEN** `standard` has 150 tier samples, a pending effort lowering blocked by too few units, and a creation-to-milestone gap of 0.6 for `main`
- **THEN** the overview of `standard` holds the tier mix, the pending lowering with reason `too few units`, and the gap 0.6 for `main`

#### Scenario: Chat decision counts in the creation gap
- **WHEN** a main session is created with effort score 0.4 and its first trigger decision is a scored `chat` batch with score 1.4, and no other main session is in the window
- **THEN** the overview of its mode shows the gap 1.0 for `main`
