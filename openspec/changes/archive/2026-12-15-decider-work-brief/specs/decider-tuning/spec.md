## MODIFIED Requirements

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
- **WHEN** a mode has 620 scored session decisions, each session with 10 milestone decisions, and `window` is 500
- **THEN** the tier window holds the latest 500 session decisions

#### Scenario: Older rubric never enters
- **WHEN** a mode has 80 scored session decisions under rubric version 0 and 30 under the current version 1
- **THEN** the tier window of that mode holds 30 samples

### Requirement: Effort window per phase segment
The effort window of a mode SHALL take one sample per session and phase segment, from the latest `window` sessions of the mode whose session decision was asked under the current rubric version (a record without one counts as version 0), keeping the latest `window` samples. The segments of a session are defined as follows:
- Segment 0 starts at the session's creation.
- Each `phase` milestone starts the next segment, and its own decision belongs to that segment.

A sample SHALL come from a scored decision, meaning an entry other than `rules` with an effort score:
- the sample of a segment is the first scored effort decision of a milestone inside it;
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

#### Scenario: Kept level gives no sample
- **WHEN** every entry fails at the phase milestone that starts a segment and no other milestone follows in it
- **THEN** that segment gives no sample

#### Scenario: Session of an older rubric gives no sample
- **WHEN** a main session whose session decision has no rubric version has a scored gate milestone
- **THEN** that session gives no effort sample
