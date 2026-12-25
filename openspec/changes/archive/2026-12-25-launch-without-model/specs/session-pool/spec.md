## ADDED Requirements

### Requirement: Waiting launches follow changes
The pool SHALL try its waiting launches again, with no other event, after a worker model or agent of the pools changed, after a project's settings or the app settings changed, and after the tier cut points changed. The publisher of such a change MUST NOT wait for a launch. A change of the orchestrator pool SHALL NOT try them. A scheduler run that fails MUST NOT keep later ones from running.

#### Scenario: Enabled model starts the launch
- **WHEN** a scout session waits because its only model is disabled, and the model is then enabled
- **THEN** the session is created on that model with no other event

#### Scenario: Ready agent starts the launch
- **WHEN** a session waits because the last check of the only agent failed, and a new check succeeds
- **THEN** the session is created

#### Scenario: Changed project setting starts the launch
- **WHEN** a session waits because the only model is `frontier` and the project's frontier switch is off, the switch is turned on, and the decider then answers tier `frontier`
- **THEN** the session is created on that model

#### Scenario: Publisher does not wait
- **WHEN** a model is enabled for a waiting launch whose agent start hangs
- **THEN** the edit of the model returns

#### Scenario: Raised session limit starts the launch
- **WHEN** a launch waits because `totalSessions` is reached, and the limit is raised
- **THEN** the session is created with no other event

#### Scenario: Orchestrator pool changes nothing
- **WHEN** a model is added to the orchestrator pool while a launch waits
- **THEN** no launch is tried

#### Scenario: Failed pass does not stop later ones
- **WHEN** reading the waiting sessions fails once while the scheduler runs, and a model is then enabled
- **THEN** the waiting session is created

### Requirement: Waiting launch asks once
After a decision ended with `no-candidate`, the pool SHALL ask the decider list again for that session only when an input of the decision changed: the free or busy eligible models with their tier, scores, cost and efforts, the project's mode, frontier switch or `emptyTier`, `reviewerIndependence`, the session's priority, the risk signals, or the tier cut points. A change of the decider list itself is not noticed. Any other failure MUST NOT be remembered. The memory need not survive a restart.

#### Scenario: Unchanged candidates ask once
- **WHEN** a launch got `no-candidate` and the scheduler runs ten times with unchanged candidates and settings
- **THEN** the decider list was asked once and one decision is recorded

#### Scenario: Changed candidates ask again
- **WHEN** a launch got `no-candidate` and the tier of an eligible model is then edited
- **THEN** the decider list is asked once more

#### Scenario: Changed cut points ask again
- **WHEN** a launch got `no-candidate` and a tuning of the tier cut points is then published
- **THEN** the decider list is asked once more

#### Scenario: Temporary failure is asked again
- **WHEN** a decision failed with `store-failed`, the rules found no candidate, and the scheduler runs again
- **THEN** the decider list is asked again

### Requirement: Waiting launch checks its model
Before a waiting launch uses a model decided at an earlier attempt, that model SHALL still be among the models the session may be offered (in fix round 4 those of its offer), free or busy, and still offer the decided effort or no effort list; otherwise the decision MUST be dropped and made again.

#### Scenario: Decided model disabled while waiting
- **WHEN** a launch was decided on `model-a`, waits for a slot, `model-a` is disabled and a slot frees
- **THEN** the decider list is asked again and the session is created on another model

#### Scenario: Decided model still eligible
- **WHEN** a launch was decided on `model-a`, waits for a slot, and a slot frees
- **THEN** the session is created on `model-a` and the decider list was asked once

#### Scenario: Decided effort no longer offered
- **WHEN** a launch was decided on `model-a` with effort `xhigh`, waits for a slot, and the model then offers up to `high` only
- **THEN** the decider list is asked again

## MODIFIED Requirements

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, each with the efforts its model offers, the efforts the candidates offer, the project's mode, frontier switch and `emptyTier`, the eligible models without a free slot, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), the attempt number and tried models the session was opened with (1 and none when absent), the session's risk signals of "Session risk signals", and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value, with the work marked risky when any risk signal is present. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. For these roles no candidate is eligible while the sandbox check of the `session-sandbox` capability fails; the first launch attempt that meets the failure SHALL add one `warning` activity row with the check's reason, and later attempts of the same session SHALL NOT repeat it. The candidates of an implementer's fix round 4 SHALL be those of "Round four candidates". Model and effort SHALL come only from the decider list or its rules fallback, or from a pin as "Pinned launch" defines, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once, except as "Waiting launch checks its model" defines. A launch without any eligible candidate SHALL stay `pending`.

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
- **WHEN** every decider entry times out, `reviewerIndependence` is on, and a reviewer session is launched whose best candidate is the implementer's model while another free candidate of the same tier exists
- **THEN** the session is created on the other candidate

#### Scenario: Launch request carries the brief and facts
- **WHEN** an implementer session with a work brief, difficulty `high`, two files and fix round 1 is launched
- **THEN** the session request sent to the decider list holds that brief, difficulty `high`, the two files and fix round 1

#### Scenario: Each candidate carries its own efforts
- **WHEN** a session is launched with candidate A offering `low` and `high` and candidate B offering `medium` and `xhigh`
- **THEN** the session request lists A with efforts `low` and `high`, B with `medium` and `xhigh`, and offers exactly the efforts `low`, `medium`, `high` and `xhigh`

#### Scenario: Launch without a brief
- **WHEN** a session opened without a work brief is launched
- **THEN** the session request holds no brief and the launch proceeds as before

#### Scenario: Launch sends the derived signal
- **WHEN** the main session of a change whose plan holds an active inline unit with file `db/migrations/002_add.ts` is launched
- **THEN** the decision context sent to the decider list holds the risk signal `migration`

#### Scenario: Rules fallback sees the risk
- **WHEN** every decider entry times out for the launch of an implementer session of difficulty `low` whose files derive the risk signal `migration`, on a model offering `low` to `xhigh`
- **THEN** the session is created with effort `high` by rule `risk-floor`

#### Scenario: Host without a sandbox keeps a reviewer pending
- **WHEN** a reviewer session is launched while the sandbox check fails with reason `bwrap is not installed`, the launch is retried and fails the same way, and the check then passes at a third attempt
- **THEN** the session stays `pending` through the first two attempts with exactly one warning holding that reason, the decider list is not asked, and the session is created at the third

#### Scenario: Host without a sandbox still runs writing roles
- **WHEN** an implementer session is launched while the sandbox check fails
- **THEN** the session is created and no warning is added

#### Scenario: Attempt history is sent
- **WHEN** an implementer session opened with attempt 4 and tried models `[model-a]` is launched
- **THEN** the session request holds attempt 4 and tried models `[model-a]`

#### Scenario: Missing tier does not stop a launch
- **WHEN** a scout session, whose tier by the rules is `basic`, is launched with default settings while every decider entry times out and the pool holds only `broad` and `deep` models
- **THEN** the session is created on the `broad` model

#### Scenario: Busy tier holds the launch
- **WHEN** the same scout is launched while the only `basic` model is busy and a `broad` one is free, and the `basic` slot is then released
- **THEN** the session stays `pending` until then and is created on the `basic` model

### Requirement: Round four candidates
The candidates of an implementer session at fix round 4 that knows its previous tier SHALL be those of the `decider-rules` "Fix round four offer", for the decider list and for the rules fallback alike, each with the efforts that offer allows, or its own efforts when it shares none with the offer. The offer SHALL be made from the eligible models regardless of slots; when every model of the offer is busy, the launch SHALL wait for one of them and MUST NOT take a model outside the offer.

#### Scenario: Decider sees higher tiers only
- **WHEN** an implementer session at fix round 4 with previous tier `broad` is launched with `basic`, `broad` and `deep` candidates
- **THEN** the request sent to the decider list holds only the `deep` candidates

#### Scenario: Already at the highest tier
- **WHEN** the previous tier is `deep`, frontier is off and the candidates are `broad` and `deep`
- **THEN** the request holds only the `deep` candidates and offers the effort `xhigh` only

#### Scenario: Unusable tier answer stays inside the offer
- **WHEN** the decider answers tier `broad` for that request
- **THEN** a `deep` candidate is chosen

#### Scenario: Busy higher tier is waited for
- **WHEN** a round-4 launch with previous tier `broad` finds a free `broad` model and the only `deep` model without a free slot, and that slot is then released
- **THEN** the session stays `pending` until then and is created on the `deep` model

### Requirement: Launch blocked listeners
The pool SHALL call its launch blocked listeners once per session when a launch attempt finds no eligible model for the session's role, regardless of slots, finds eligible models of which none is busy and the decision can use none (for a round-4 session, those of its offer), or finds no working sandbox, with the session id and the reason `no-model` or `no-sandbox`, outside the session's serial chain. Waiting for a slot, the origin or a resume of the change MUST NOT call them. The session SHALL stay `pending`.

#### Scenario: No model for the role
- **WHEN** a reviewer session is launched twice while no model is eligible
- **THEN** the listener was called once with `no-model` and the session is `pending`

#### Scenario: No model while the pool is busy
- **WHEN** a session of another role holds a slot and a session is launched whose role has no eligible model
- **THEN** the listener is called at that attempt with `no-model`

#### Scenario: Eligible models that cannot be used
- **WHEN** a session is launched whose decision needs a tier below `frontier` while every eligible model is `frontier`, and none of them is busy
- **THEN** the listener is called once with `no-model` and the session is `pending`

#### Scenario: Unusable while another model is busy
- **WHEN** the same launch is tried while an eligible model is busy
- **THEN** no listener is called at that attempt

#### Scenario: Full slots are not a block
- **WHEN** a launch waits because every slot is held
- **THEN** no listener is called
