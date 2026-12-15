## MODIFIED Requirements

### Requirement: Input delivery through the pool
Enqueueing an Input for a pool session SHALL store it through the Input queue and then schedule delivery to that session with waking allowed; the pool SHALL watch every live session so reads are recorded. The pool SHALL accept an optional effort trigger with an Input, its kind (one of the effort trigger kinds of `decider-system-one`: `phase`, `gate`, `answer`, `chat`, `instruction`, `ci-failed` or `review-comment`) and an id unique within the session, and record it with the Input; the application code that produces such an Input passes it. Triggers recorded before this change as milestones SHALL keep their kind, id and outcome.

#### Scenario: Input reaches a running session at its next step
- **WHEN** a turn of a pool session on the `pi` profile runs on the fake ACP agent with steering, and a `signal` is enqueued for it
- **THEN** the fake receives the signal's text through `_session/steering` before the turn ends, and the Input is `delivered`, then `read` when the turn completes

#### Scenario: Trigger is recorded with the Input
- **WHEN** an `instruction` Input is enqueued with trigger kind `chat` and id `chat:m-1`
- **THEN** the pool stores the trigger `chat` `chat:m-1` for that Input with no outcome

### Requirement: Effort changes at milestones
For a main or Shaping session whose model is not flagged `effort-change-breaks-cache`:
- A milestone Input (trigger kind `phase`, `gate` or `answer`) SHALL be held until no turn of the session runs. The pool SHALL then ask the decider list for an effort once for the milestone together with every undecided non-milestone trigger of the session, send the new effort to the agent session only when it differs from the current one, store it, and only then deliver the milestone Input. When a batch decision of the session is running, the milestone decision SHALL wait for it first.
- An Input with any other trigger kind SHALL be delivered as any Input, without waiting. A step is one stretch of agent work between two step boundaries; a step boundary is a tool call of the session that completes or fails, or the end of a turn. A trigger whose Input reaches an idle session is decided at the first step boundary of the turn that Input starts. At the next step boundary of the session, the pool SHALL ask the decider list once for all undecided non-milestone triggers of the session, in enqueue order (the trigger order of `decider-system-one`), without delaying the delivery of other Inputs, and send and store the new effort when it differs; on an unflagged model this effort MAY be sent while the turn runs, between steps, without interrupting it. At most one such decision SHALL run per session; triggers that arrive while it runs SHALL wait for the next boundary. A trigger id already decided in the session SHALL be settled with that decision, without a new request.

Every Input without a trigger, every subagent session and every flagged model MUST NOT cause an effort request or change; the triggers of such a session SHALL be settled as kept. When the decision fails, the current effort SHALL be kept and the Input delivered. Each trigger SHALL be stored with its outcome and with the id of its decision record when one was made. Non-milestone triggers still undecided after a restart SHALL be decided at the first step boundary after the resume; an undecided milestone keeps its hold and is decided as above. The fix-loop round-5 level is not a pool trigger: its caller asks the decider list directly, so these rules do not prevent it. After a sent effort change, a turn whose cache read is 0 following a turn whose cache read was above 0 SHALL be reported to the model pools as a cache loss.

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
