## MODIFIED Requirements

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, the efforts the candidates offer, the project's mode and frontier switch, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), the session's risk signals of "Session risk signals", and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value, with the work marked risky when any risk signal is present. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. Model and effort SHALL come only from the decider list or its rules fallback, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate SHALL stay `pending`.

#### Scenario: Decider picks the model
- **WHEN** a scout session is launched with two eligible candidates and the scripted decider answers the second with effort `medium`
- **THEN** the agent session is created on the second model with effort `medium`

#### Scenario: Decision is linked to the session
- **WHEN** a session is launched and the decider list records decision `d-1`
- **THEN** the stored session carries decision id `d-1`, and a restart resumes it on the same model and effort without asking the decider list

#### Scenario: Every decider fails
- **WHEN** every decider entry times out
- **THEN** the session is created with the rules decision

#### Scenario: No candidate keeps the session pending
- **WHEN** a session is launched while no model is eligible for its role, and a model becomes eligible and a slot frees
- **THEN** the session stays `pending` until then, and is created afterwards

#### Scenario: Effort is clamped
- **WHEN** the decider answers `max` for a model offering `low` to `xhigh`
- **THEN** the session is created with `xhigh`

#### Scenario: Unknown agent is not offered for a reviewer
- **WHEN** a reviewer session is launched while the candidates are a model of agent `goose` (profile `default`) and a model of agent `claude-1` (profile `claude`)
- **THEN** the decider list receives only the `claude-1` model, and the session's activity holds a warning naming `goose`

#### Scenario: Only unknown agents keep a reviewer pending
- **WHEN** a reviewer session is launched while the only candidate is a model of agent `goose` (profile `default`), and the launch is retried after a slot frees
- **THEN** the session stays `pending` and its activity holds exactly one warning naming `goose`

#### Scenario: Unknown agent still serves writing roles
- **WHEN** an implementer session is launched while the only candidate is a model of agent `goose` (profile `default`)
- **THEN** the session is created on that model

#### Scenario: Next decision uses the changed independence setting
- **WHEN** a reviewer session is launched with `reviewerIndependence` off, the setting is then changed to on, and a second reviewer session is launched
- **THEN** the first decision request carries `reviewerIndependence` `false`, the second carries `true`, and the first session keeps its model

#### Scenario: Failed setting read counts as off
- **WHEN** a reviewer session is launched while reading `reviewerIndependence` fails
- **THEN** the decision request carries `reviewerIndependence` `false`, the session is created, and a warning is logged

#### Scenario: Rules fallback honours the setting
- **WHEN** every decider entry times out, `reviewerIndependence` is on, and a reviewer session is launched whose best candidate is the implementer's model while another candidate exists
- **THEN** the session is created on the other candidate

#### Scenario: Launch request carries the brief and facts
- **WHEN** an implementer session with a work brief, difficulty `high`, two files and fix round 1 is launched
- **THEN** the session request sent to the decider list holds that brief, difficulty `high`, the two files and fix round 1

#### Scenario: Launch without a brief
- **WHEN** a session opened without a work brief is launched
- **THEN** the session request holds no brief and the launch proceeds as before

#### Scenario: Launch sends the derived signal
- **WHEN** the main session of a change whose plan holds an active inline unit with file `db/migrations/002_add.ts` is launched
- **THEN** the decision context sent to the decider list holds the risk signal `migration`

#### Scenario: Rules fallback sees the risk
- **WHEN** every decider entry times out for the launch of an implementer session of difficulty `low` whose files derive the risk signal `migration`, on a model offering `low` to `xhigh`
- **THEN** the session is created with effort `high` by rule `risk-floor`

## ADDED Requirements

### Requirement: Session risk signals
The pool SHALL derive a session's risk signals with `decider-rules` › "Risk signals from files" from an implementer work's own files, from the files of a change main session's units that are not dropped and have build mode `inline` (read through an injected port), and from no files otherwise. They SHALL be derived again at each launch and effort decision, never stored, and sent in the decision context instead of an empty list.

#### Scenario: Implementer signals from its files
- **WHEN** an implementer session whose work holds file `db/migrations/004.sql` is launched
- **THEN** the decision context holds the risk signal `migration`

#### Scenario: Main session before a plan
- **WHEN** the main session of a change with no plan is launched
- **THEN** the decision context holds no risk signal

#### Scenario: Subagent units are not counted
- **WHEN** the change's only unit touching `db/migrations/002_add.ts` has build mode `subagent`
- **THEN** the main session's decision context holds no risk signal

#### Scenario: Dropped unit is not counted
- **WHEN** the change's only inline unit touching `schema.sql` is dropped
- **THEN** the main session's decision context holds no risk signal

#### Scenario: Re-decision sees the plan written after Start
- **WHEN** a main session was launched before its plan, the plan then adds an inline unit with file `db/migrations/003.ts`, and a phase milestone is decided
- **THEN** the effort decision context holds the risk signal `migration`

### Requirement: Failed risk file read
A failed read of a session's unit files SHALL count as no files and log a warning, and MUST NOT block or fail the decision.

#### Scenario: Failed unit read does not block
- **WHEN** reading the change's units fails while a main session is launched
- **THEN** the session is decided with no risk signal and a warning is logged

#### Scenario: Failed unit read on a re-decision
- **WHEN** reading the change's units fails while a milestone of a main session is decided
- **THEN** the effort decision is asked with no risk signal and a warning is logged

