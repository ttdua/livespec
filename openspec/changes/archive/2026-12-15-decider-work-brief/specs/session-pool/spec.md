## MODIFIED Requirements

### Requirement: Opening a session
Opening a session SHALL take the project, the subject (a change or a Shaping), the role, the working directory, the work the decider rules take (the `Work` input of the `decider-rules` session rules: kind, phase, areas, difficulty, tags, files, fix round, persona, risk), an optional phase kind, an optional pack version and phase, the change's priority (for a change subject), an optional work brief (the object built by the `decider-rules` work brief), and for a main or Shaping session a generation, and SHALL return the session id at once in state `pending`. Opening a main or Shaping session again for the same subject and generation MUST return the same session. Orchestrator sessions MUST be refused with `invalid-role`. The pool SHALL store the work brief with the session, bounded as the `decider-rules` work brief bounds it, and a session opened without one SHALL have none. A pending session SHALL be launched when the slots allow it; stopping a pending session SHALL close it without creating an agent session.

#### Scenario: Open is idempotent per generation
- **WHEN** the main session of change `c1` generation 1 is opened twice
- **THEN** both calls return the same session id and one session is stored

#### Scenario: Orchestrator is refused
- **WHEN** a session with role `orchestrator` is opened
- **THEN** the result is an error with code `invalid-role`

#### Scenario: Brief is stored bounded
- **WHEN** a session is opened with a work brief whose summary is 6000 characters
- **THEN** the stored session holds the brief with its summary cut to the work brief bound and `truncated: true`

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, the efforts the candidates offer, the project's mode and frontier switch, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. Model and effort SHALL come only from the decider list or its rules fallback, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate SHALL stay `pending`.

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

### Requirement: Main sessions for changes
The pool SHALL implement the `MainSessions` port: `open` opens the main session of the change for the generation, `replace` opens the next generation, moves the previous session's unread Inputs to it, enqueues a handoff `instruction` with key `session:<new id>:handoff` naming the previous session, and closes the previous session, `interrupt` interrupts, and `close` stops. Failures SHALL answer `unavailable`. The main session SHALL be opened with the work brief of its change (kind `change-main`: the change name, summary, references and notes). A replacement session, and the successor the pool opens for a failed session, SHALL keep the work brief of the session it follows.

#### Scenario: Replace moves unread Inputs
- **WHEN** main session `s-1` has a queued Input and is replaced
- **THEN** the new session holds the Input and a handoff instruction, `s-1` is `closed` even if its turn was running, and `s-1`'s token resolves to nothing

#### Scenario: Main session carries the change brief
- **WHEN** change `add-login` with summary "Add login", one reference and one note is started
- **THEN** its main session is stored with a work brief holding the name `add-login`, the summary, the reference and the note

#### Scenario: Successor of a failed session keeps the brief
- **WHEN** a main session with a work brief fails and the pool opens its successor
- **THEN** the successor holds the same work brief

#### Scenario: Replacement keeps the brief
- **WHEN** main session `s-1` with a work brief is replaced by `s-2`
- **THEN** `s-2` holds the same work brief, and its launch request carries it
