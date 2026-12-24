## ADDED Requirements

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
- **THEN** the rules choose a `deep` candidate

#### Scenario: Busy higher tier is waited for
- **WHEN** a round-4 launch with previous tier `broad` finds a free `broad` model and the only `deep` model without a free slot, and that slot is then released
- **THEN** the session stays `pending` until then and is created on the `deep` model

### Requirement: Pinned launch
A session opened with a pinned model and effort SHALL be launched on that model, with the effort clamped to the efforts it offers, without asking the decider list, when the model is among the eligible models of its role, regardless of slots; when the model is busy, the launch SHALL wait for it. Without a pinned model, or when it is not eligible, the model SHALL be decided as for any session, and the effort SHALL be the pinned one clamped to that model.

#### Scenario: Pin is used
- **WHEN** a session pinned to `model-b` with effort `high` is launched and `model-b` is eligible
- **THEN** it is created on `model-b` with `high`, its decision id is empty, and the decider list is not asked

#### Scenario: Busy pinned model is waited for
- **WHEN** a session is pinned to `model-b`, whose only slot is held while `model-a` is free, and the slot is then released
- **THEN** the session stays `pending` until then and is created on `model-b`

#### Scenario: Pinned model disabled while waiting
- **WHEN** a session waits for its busy pinned model and the model is disabled
- **THEN** the next launch attempt asks the decider list and creates the session on another model

#### Scenario: Pinned model is gone
- **WHEN** the pinned model was disabled
- **THEN** the decider list is asked, and the session is created on its model with the pinned effort clamped to it

### Requirement: Dispatch facts survive
The unit, attempt number, tried models and pin a session was opened with SHALL be stored with the session and be kept by the successor that recovery opens for it.

#### Scenario: Successor keeps the pin
- **WHEN** a pinned session is `starting` when the pool is disposed and a new pool recovers
- **THEN** its successor is launched on the pinned model and records usage for the same unit

### Requirement: Resting a session
Resting an idle session SHALL end its agent process, revoke its token and make it `resting`, keeping its agent session id, model and effort. It MUST NOT publish `session.ended`. A running session MUST be refused with `session-busy`; resting a resting session SHALL do nothing. A resting session SHALL take no slot, receive no Input and not be resumed at app start; stopping it SHALL make it `closed`. Reattaching SHALL resume its agent session as after a restart, with a new token, make it `idle` and deliver its queued Inputs. A failed reattach SHALL make it `failed` and answer `unavailable`.

#### Scenario: Rest and reattach
- **WHEN** an idle session is rested and later reattached
- **THEN** its agent process ended at the rest, the agent receives a resume with the same agent session id at the reattach, and the session is `idle` on its earlier model and effort

#### Scenario: Restart leaves it resting
- **WHEN** a pool recovers on a store with a resting session
- **THEN** the agent port receives no resume for it and it is still `resting`

#### Scenario: Input waits for the reattach
- **WHEN** an Input is enqueued for a resting session, which is then reattached
- **THEN** the agent receives the Input once, after the resume

#### Scenario: Reattach fails
- **WHEN** the agent refuses the resume
- **THEN** the result is `unavailable` and the session is `failed`

### Requirement: Fix round effort
Setting the fix round effort of an idle session SHALL ask the decider list's effort policy with that round, send the level it fixes to the agent and store it, whatever the session's role and its model's `effort-change-breaks-cache` flag. When the decision cannot be recorded, the highest level the model offers SHALL be used. A level equal to the current one SHALL NOT be sent. A refusal by the agent SHALL be logged and answered with `unavailable`, keeping the effort.

#### Scenario: Round five on a flagged model
- **WHEN** the fix round effort for round 5 is set on an implementer session at `high` whose model is flagged and offers up to `max`
- **THEN** the agent receives `max`, the session stores it, and one effort decision with entry `rules` is recorded

### Requirement: Turn end listeners
The pool SHALL call its turn end listeners once for each ended turn of a session, with the session id, after the session is stored `idle` and its usage is recorded, and outside the session's serial chain. A listener that throws SHALL be logged and MUST NOT affect the session or other listeners.

#### Scenario: Listener may use the session
- **WHEN** a turn ends and the listener enqueues an Input for the same session and awaits it
- **THEN** the call returns and the Input starts the next turn

### Requirement: Launch blocked listeners
The pool SHALL call its launch blocked listeners once per session when a launch attempt finds no eligible model for the session's role, regardless of slots, finds eligible models of which none is busy and the decision can use none (for a round-4 session, those of its offer), or finds no working sandbox, with the session id and the reason `no-model` or `no-sandbox`, outside the session's serial chain. Waiting for a slot, the origin or a resume of the change MUST NOT call them. The session SHALL stay `pending`.

#### Scenario: No model for the role
- **WHEN** a reviewer session is launched twice while no model is eligible
- **THEN** the listener was called once with `no-model` and the session is `pending`

#### Scenario: No model while the pool is busy
- **WHEN** a session of another role holds a slot and a session is launched whose role has no eligible model
- **THEN** the listener is called at that attempt with `no-model`

#### Scenario: Eligible models that cannot be used
- **WHEN** a session is launched whose decision needs a tier that no eligible model has, and none of the eligible models is busy
- **THEN** the listener is called once with `no-model` and the session is `pending`

#### Scenario: Unusable while another model is busy
- **WHEN** the same launch is tried while an eligible model is busy
- **THEN** no listener is called at that attempt

#### Scenario: Full slots are not a block
- **WHEN** a launch waits because every slot is held
- **THEN** no listener is called

### Requirement: Recovery is awaitable
The pool SHALL offer a promise that resolves once its first recovery has ended, also when parts of it failed.

#### Scenario: Waiting for the recovery
- **WHEN** the promise is taken before the origin is set and the pool then recovers three sessions
- **THEN** it resolves after the three were handled

### Requirement: Interrupted subagents
A subagent session closed by the interrupt of its change's main session SHALL store the end reason `interrupted`; its `session.ended` event keeps the reason `closed`.

#### Scenario: Interrupt is told apart from a close
- **WHEN** one implementer is closed by an interrupt and another by a stop
- **THEN** their stored end reasons are `interrupted` and `closed`, and both events carry `closed`

### Requirement: Continue after a cut turn
When recovery resumes an `implementer`, `reviewer` or `verifier` session that was `running`, the pool SHALL enqueue one `signal` telling it that the app restarted and that it should continue its task, unless an Input that wakes it is already queued.

#### Scenario: Cut turn continues
- **WHEN** the app stopped during an implementer's turn whose Inputs were all read, and a new pool recovers
- **THEN** the agent is resumed and starts a turn with one Input telling it to continue

#### Scenario: Idle session is left alone
- **WHEN** a recovered implementer session was `idle`
- **THEN** it receives no such Input

## MODIFIED Requirements

### Requirement: Opening a session
Opening a session SHALL take the project, the subject (a change or a Shaping), the role, the working directory, the work the decider rules take (the `Work` input of the `decider-rules` session rules: kind, phase, areas, difficulty, tags, files, fix round, persona, risk), an optional phase kind, an optional pack version and phase, the change's priority (for a change subject), an optional work brief (the object built by the `decider-rules` work brief), for a main or Shaping session a generation, and for a subagent an optional session id chosen by the caller, unit id, attempt number, list of tried models and pinned effort with an optional pinned model, and SHALL return the session id at once in state `pending`. Opening a main or Shaping session again for the same subject and generation MUST return the same session. Opening again with a stored session id MUST return that session. Orchestrator sessions MUST be refused with `invalid-role`. The pool SHALL store the work brief with the session, bounded as the `decider-rules` work brief bounds it, and a session opened without one SHALL have none. A pending session SHALL be launched when the slots allow it; stopping a pending session SHALL close it without creating an agent session.

#### Scenario: Open is idempotent per generation
- **WHEN** the main session of change `c1` generation 1 is opened twice
- **THEN** both calls return the same session id and one session is stored

#### Scenario: Orchestrator is refused
- **WHEN** a session with role `orchestrator` is opened
- **THEN** the result is an error with code `invalid-role`

#### Scenario: Brief is stored bounded
- **WHEN** a session is opened with a work brief whose summary is 6000 characters
- **THEN** the stored session holds the brief with its summary cut to the work brief bound and `truncated: true`

#### Scenario: Caller chooses the id
- **WHEN** a reviewer session is opened twice with id `s-77`
- **THEN** both calls return `s-77` and one session is stored

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, each with the efforts its model offers, the efforts the candidates offer, the project's mode and frontier switch, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), the attempt number and tried models the session was opened with (1 and none when absent), the session's risk signals of "Session risk signals", and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value, with the work marked risky when any risk signal is present. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. For these roles no candidate is eligible while the sandbox check of the `session-sandbox` capability fails; the first launch attempt that meets the failure SHALL add one `warning` activity row with the check's reason, and later attempts of the same session SHALL NOT repeat it. The candidates of an implementer's fix round 4 SHALL be those of "Round four candidates". Model and effort SHALL come only from the decider list or its rules fallback, or from a pin as "Pinned launch" defines, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate SHALL stay `pending`.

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

### Requirement: Effort changes at milestones
For a main or Shaping session whose model is not flagged `effort-change-breaks-cache`:
- A milestone Input (trigger kind `phase`, `gate` or `answer`) SHALL be held until no turn of the session runs. The pool SHALL then ask the decider list for an effort once for the milestone together with every undecided non-milestone trigger of the session, send the new effort to the agent session only when it differs from the current one, store it, and only then deliver the milestone Input. When a batch decision of the session is running, the milestone decision SHALL wait for it first.
- An Input with any other trigger kind SHALL be delivered as any Input, without waiting. A step is one stretch of agent work between two step boundaries; a step boundary is a tool call of the session that completes or fails, or the end of a turn. A trigger whose Input reaches an idle session is decided at the first step boundary of the turn that Input starts. At the next step boundary of the session, the pool SHALL ask the decider list once for all undecided non-milestone triggers of the session, in enqueue order (the trigger order of `decider-system-one`), without delaying the delivery of other Inputs, and send and store the new effort when it differs; on an unflagged model this effort MAY be sent while the turn runs, between steps, without interrupting it. At most one such decision SHALL run per session; triggers that arrive while it runs SHALL wait for the next boundary. A trigger id already decided in the session SHALL be settled with that decision, without a new request.

Every Input without a trigger, every subagent session and every flagged model MUST NOT cause an effort request or change; the triggers of such a session SHALL be settled as kept. When the decision fails, the current effort SHALL be kept and the Input delivered. Each trigger SHALL be stored with its outcome and with the id of its decision record when one was made. Non-milestone triggers still undecided after a restart SHALL be decided at the first step boundary after the resume; an undecided milestone keeps its hold and is decided as above. The fix-loop round-5 level is not a pool trigger; it is set by "Fix round effort", also on a subagent session and a flagged model. After a sent effort change, a turn whose cache read is 0 following a turn whose cache read was above 0 SHALL be reported to the model pools as a cache loss.

#### Scenario: Milestone waits for the turn boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, a phase milestone is enqueued, the decider answers `high`, and the turn ends
- **THEN** the agent receives the effort `high` after the turn ends and before the milestone's prompt

#### Scenario: Flagged model is never changed
- **WHEN** a gate milestone is enqueued for a main session whose model is flagged `effort-change-breaks-cache`
- **THEN** no effort request is made, no effort is sent, and the milestone is delivered at once

#### Scenario: Chat message never asks
- **WHEN** a user `instruction` without a trigger is enqueued for a main session on an unflagged model
- **THEN** no effort request is made

#### Scenario: Chat trigger is delivered at once and decided at the step boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, an `instruction` with trigger `chat` is enqueued, a tool call then completes, and the decider answers `high`
- **THEN** the Input is steered into the turn before the decision, one effort request is made after the tool call completes, and the agent receives the effort `high` without the turn being interrupted

#### Scenario: Triggers of one step make one request
- **WHEN** a `chat`, a `review-comment` and a `ci-failed` trigger are enqueued during one step of a running main session, and the step ends
- **THEN** one effort request is made, carrying the three triggers

#### Scenario: Triggers during a running decision wait for the next boundary
- **WHEN** a batch decision is running and a `ci-failed` trigger is enqueued, and the batch decision then ends
- **THEN** no second request runs until the next step boundary, where one request carries only the `ci-failed` trigger

#### Scenario: Milestone absorbs pending triggers
- **WHEN** a `chat` trigger is undecided and a phase milestone is enqueued, and the turn ends
- **THEN** one effort request carries the `phase` and `chat` triggers, and both are stored with that decision's record id

#### Scenario: Idle session decides at the first boundary of its turn
- **WHEN** an `instruction` with trigger `chat` is enqueued for an idle main session on an unflagged model, and the turn it starts completes its first tool call
- **THEN** the Input starts the turn at once, and one effort request is made after that tool call

#### Scenario: Failed batch keeps the effort
- **WHEN** every decider entry times out for a batch of a `chat` trigger
- **THEN** the Input was already delivered, no effort is sent, the trigger is stored as kept, and no later boundary asks for it again

#### Scenario: Subagent triggers are settled as kept
- **WHEN** an Input with trigger `ci-failed` is enqueued for a subagent session and a step boundary follows
- **THEN** no effort request is made and the trigger is stored as kept

#### Scenario: Repeated trigger id makes no request
- **WHEN** two Inputs carry the trigger `review-comment` `rc-1` in two steps of one main session
- **THEN** one effort request is made, and the second trigger is stored with the first decision's record id

#### Scenario: Undecided trigger after a restart
- **WHEN** a main session restarts with an undecided `chat` trigger and its first step boundary after the resume follows
- **THEN** one effort request carries that trigger

#### Scenario: Same effort sends nothing
- **WHEN** the decider answers the current effort for a milestone or for a batch
- **THEN** no effort is sent to the agent session

#### Scenario: Cache loss is measured
- **WHEN** an effort change is sent and the next turn reports cache read 0 after a turn with cache read 500
- **THEN** the model pools record a cache loss for the session's model

### Requirement: Usage capture
Every turn end SHALL record one usage record with the session's project, change or Shaping, unit when it was opened for one, session, role, phase kind when known, agent, model, tier, effort, the turn's token usage and its duration.

#### Scenario: Turn records usage
- **WHEN** a main session's turn ends with input 100 and cache read 80 after 2 seconds
- **THEN** one usage record with those tokens, duration 2000 ms, role `main` and the session's model is stored

#### Scenario: Implementer usage names its unit
- **WHEN** a turn of an implementer session opened for unit `u-1` ends
- **THEN** its usage record carries unit `u-1`

### Requirement: Session lifecycle states and events
A pool session SHALL be in one of the states `pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`. Creating its agent session SHALL publish `session.created` with the role, model and effort. Closing it SHALL publish `session.ended` with reason `closed`, an agent process that ends while the session is not closing SHALL make it `failed` and publish `session.ended` with reason `exited`, and a failed creation SHALL make it `failed` and publish `session.ended` with reason `failed`. The live states are `starting`, `idle` and `running`; leaving a live state MUST revoke the session token and release any slot.

#### Scenario: Created and failed sessions publish events
- **WHEN** one session is created and another's launch fails because the agent cannot start
- **THEN** `session.created` with role, model and effort is published for the first, and `session.ended` with reason `failed` for the second

#### Scenario: Agent exits
- **WHEN** a running session's agent process exits on its own
- **THEN** the session is `failed`, `session.ended` with reason `exited` is published, and its token resolves to nothing
