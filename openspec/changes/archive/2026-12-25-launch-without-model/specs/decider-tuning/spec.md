## MODIFIED Requirements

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
