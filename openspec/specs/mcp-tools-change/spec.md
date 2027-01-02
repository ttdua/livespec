# mcp-tools-change Specification

## Purpose

Defines the livespec tools of a change's main agent up to the Define gate: writing the change document and the spec delta, asking questions, replying, reporting progress and requesting the gate. The agent can only ask; the user decides. Also defines the status of a change and of a Shaping.

## Requirements

### Requirement: Main agent tool set
`@livespec/mcp` SHALL provide `createMainAgentTools(ports)` returning `write_change_document`, `edit_spec_delta`, `write_plan`, `request_gate`, `next_phase`, `return_to_phase`, `ask_question`, `reply_to_request`, `acknowledge_message`, `report_progress` and `hand_back_message`, each registered for the role `main` only, with strict argument schemas and no scope or decision parameter. Every tool SHALL act on the change and session of the caller's binding. The tools SHALL reach other modules only through ports defined in `@livespec/mcp`, each with an in-memory fake in `@livespec/mcp/testing`; the root entry MUST NOT import a workflow package or a storage entry of `@livespec/durable-docs`.

#### Scenario: Main sessions list their tools
- **WHEN** the shared read tools, the Shaping agent tools and the main agent tools are registered and the tools are listed for a `main` and for a `shaping` binding
- **THEN** the `main` list holds the four read tools and the eleven main agent tools, and the `shaping` list holds no tool that only the main agent has

#### Scenario: Each role calls its own tool of a shared name
- **WHEN** a `shaping` session and a `main` session each call `ask_question` with valid arguments
- **THEN** the first question is about the Shaping and the second about the change

#### Scenario: No main agent tool takes a decision
- **WHEN** the main agent tools are registered
- **THEN** no registration is refused, so none has a parameter for an answer, an approval or an outcome

### Requirement: Change state check
Before a main agent tool runs, its state check SHALL read the bound change and refuse the call with `refused`, so that no port write is made, with the first reason that applies, in this order: `this session is not bound to a change`, `the change was not found`, `the change is not started`, `the change is closed`, `the change is paused`, `<tool> is not allowed in a <kind> phase`, `this phase has no gate`, `the gate of this iteration is approved`. A refusal by the owning service after the check SHALL answer `failed` with the service's code. A started change whose pinned pack is not installed is a defect: the call SHALL answer `error`, be logged, and make no port write.

#### Scenario: Every main agent tool refused on a closed change
- **WHEN** each of the eleven tools is called with valid arguments by the main session of an abandoned change
- **THEN** each result is `refused` with `the change is closed` and no port write is made

#### Scenario: Main session bound to a Shaping
- **WHEN** a session with role `main` whose binding names a Shaping calls `report_progress`
- **THEN** the result is `refused` with `this session is not bound to a change`

#### Scenario: Pinned pack is missing
- **WHEN** the main agent of a started change whose pinned pack version is not installed calls `report_progress`
- **THEN** the result is `error`, an `error` log entry names the tool, and the timeline is unchanged

#### Scenario: Change closed after the check
- **WHEN** the change fake reports a running change to the check and the drafts port then refuses with `change-closed`
- **THEN** the result of `edit_spec_delta` is `failed` with code `change-closed`

### Requirement: States that allow a main agent tool
`write_change_document` and `edit_spec_delta` SHALL be allowed only in a phase of kind `specify`, `write_plan` only in one of kind `plan` and `request_gate` in both, each only while the phase's gate is not approved for the current iteration, and `request_gate` only when the phase's gate is not `self`. `next_phase`, `return_to_phase`, `ask_question`, `reply_to_request`, `acknowledge_message`, `report_progress` and `hand_back_message` SHALL be allowed in every phase kind. While the change is paused, only `reply_to_request`, `acknowledge_message`, `report_progress` and `hand_back_message` SHALL be allowed. The state check and the allowed actions of `get_status` MUST come from the same rules.

#### Scenario: Every phase kind
- **WHEN** each tool is called with valid arguments while the change is in each of the five phase kinds
- **THEN** exactly these are refused, with `<tool> is not allowed in a <kind> phase`: `write_change_document` and `edit_spec_delta` in every kind but `specify`, `write_plan` in every kind but `plan`, and `request_gate` in every kind but these two

#### Scenario: Approved gate freezes the drafts
- **WHEN** the Define gate of the current iteration is approved and the main agent calls `write_change_document`, `edit_spec_delta` and `request_gate`
- **THEN** each result is `refused` with `the gate of this iteration is approved`

#### Scenario: Phase without a gate
- **WHEN** the change is in a `specify` phase whose gate is `self`
- **THEN** `request_gate` is refused with `this phase has no gate` and is not among the allowed actions, and `edit_spec_delta` is allowed

#### Scenario: Paused change
- **WHEN** the main agent of a paused change calls `ask_question`, `next_phase` and then `reply_to_request`
- **THEN** the first two are `refused` with `the change is paused` and the third reaches its port

#### Scenario: Rules agree with the changes module
- **WHEN** the tool rules and the authoring rule of `@livespec/changes` are compared over every stage, phase kind, pause and approval
- **THEN** both allow and refuse writing the drafts in the same states

#### Scenario: Approved Plan gate closes the plan
- **WHEN** the Plan gate of the current iteration is approved and the main agent calls `write_plan`, `request_gate` and `next_phase`
- **THEN** the first two are `refused` with `the gate of this iteration is approved` and the third reaches its port

### Requirement: Change document tool
`write_change_document` SHALL take one or more of `problem`, `scope`, `outOfScope` and `design`, each 1 to 20 000 characters, write only the given fields, and answer `ok` with the document's reference. A call without a field, or with a blank one, SHALL answer `failed` with `invalid-document`.

#### Scenario: Fields are written one at a time
- **WHEN** `write_change_document` is called with `problem` and then with `design`
- **THEN** both fields are stored, and the second answer's reference has a higher version than the first

#### Scenario: Call without a field
- **WHEN** `write_change_document` is called with `{}`
- **THEN** the result is `failed` with code `invalid-document` and nothing is stored

### Requirement: Spec delta tool
`edit_spec_delta` SHALL take 1 to 50 `operations`: `add` with a document kind and its content, `change` with an item id, its kind and its full new content, or `remove` with an item id. A `change` that names another kind than its item has SHALL be refused with `invalid-op`. A scenario is edited by changing its requirement. An item id, the successor a decision names included, SHALL be accepted as `search_project` returns it and as an earlier edit answered it. The operations SHALL be applied in order in one transaction, each answered on its own: the result SHALL be `ok` with `applied` (index and item id), `refused` (index, code and message) and the delta's reference when it has an operation. A refused operation MUST NOT stop later ones. Arguments of another shape, or a content longer than 50 000 characters as JSON, SHALL answer `invalid` and apply nothing.

#### Scenario: Mixed operations
- **WHEN** a call adds a capability, changes a requirement another change holds, and adds a glossary term
- **THEN** the first and third are applied with their item ids, and the second is refused with `spec-locked` and a message naming the holder

#### Scenario: Glossary term found by search
- **WHEN** `search_project` returned a living term as `term:d-7` and `edit_spec_delta` changes item `term:d-7`
- **THEN** the delta holds a change of item `d-7`

#### Scenario: Successor found by search
- **WHEN** `search_project` returned a living decision as `decision:d-5` and an operation marks another decision superseded by `decision:d-5`
- **THEN** the delta holds `d-5` as its successor and the docs with the delta applied are valid

#### Scenario: Wrong kind for an item
- **WHEN** an operation changes the constraints item naming the kind `product`
- **THEN** it is refused with `invalid-op` and the delta is unchanged

#### Scenario: Unknown content key
- **WHEN** an operation adds a requirement whose content has the key `priority`
- **THEN** the result is `invalid` with an issue at that key, and no operation is applied

### Requirement: Draft writes check the change in their transaction
Writing the change document and the spec delta for an agent SHALL read the change and the approval of its gate in the transaction of the write, and MUST write nothing when the change is not open and running in a `specify` phase with an unapproved gate.

#### Scenario: Delta write after an abandon
- **WHEN** a change is abandoned after the state check passed and before its delta write starts
- **THEN** the result is `failed` with `change-closed`, the delta is empty and no spec lock is held

#### Scenario: Delta write after an approval
- **WHEN** the user approves the Define gate after the state check passed and before the delta write starts
- **THEN** the result is `failed` with `gate-approved` and the delta is unchanged

### Requirement: Drafts as references
The references `document/change-document:<change id>`, `document/spec-delta:<change id>` and `document/unit-plan:<change id>` SHALL resolve in the change's project, wherever references are resolved, with a title naming the change, the text of the draft and its current version: the version of the document, or the revision of the delta or of the plan. The text of the plan SHALL hold each unit not dropped in plan order with its contract and classification. The text of the delta SHALL name each operation, its kind and item id and hold its content. A draft that was not written, a delta without operations, a plan without a unit and a change of another project MUST resolve as `missing`. A search MUST NOT return drafts. Every other reference SHALL resolve as before.

#### Scenario: Reading the spec delta
- **WHEN** a change added a requirement and its main session calls `read_item` with the reference that `edit_spec_delta` answered
- **THEN** the result is `current` and the text holds the requirement's item id, text and scenarios

#### Scenario: An edit makes the gate stale
- **WHEN** the user reads a Define gate, the main agent edits the delta, and the user approves with the content version read before
- **THEN** the result is `stale` and the gate is still open

#### Scenario: Draft of another project
- **WHEN** a session of project `p1` reads the document reference of a change of `p2`
- **THEN** the result is `missing`

#### Scenario: Drafts are not searched
- **WHEN** a change document whose problem is `Burst traffic` exists and `search_project` is called with `Burst`
- **THEN** no draft is returned

#### Scenario: Reading the plan
- **WHEN** a main session reads the reference `write_plan` answered
- **THEN** the result is `current` and the text holds each unit with what it covers, its files, `Verify`, difficulty and build mode

### Requirement: Gate request tool
`request_gate` SHALL take `ask` (one line, 1 to 300 characters), `whyNow`, `ifLater`, `claims` (0 to 20, each a text with 0 to 20 reference texts) and `evidence` (0 to 20 reference texts), and request the gate of the current phase and iteration, the Define gate in a phase of kind `specify` and the Plan gate in one of kind `plan` (see "Plan gate request"), blocking, with the claims as briefing and the calling session as asker. The gate SHALL follow from the phase; no argument names it. For a Define gate the application SHALL add the change, its document and its spec delta to the evidence. When the gate of that phase and iteration is open, the call SHALL revise it as the calling session. It SHALL answer `ok` with the request id and round. A reference text that does not parse SHALL answer `failed` with `invalid-reference`; the refusals of "Define gate conditions" (`change-lifecycle`) and of the requests service SHALL answer `failed` with their code and reasons.

#### Scenario: Gate cites the drafts
- **WHEN** `request_gate` is called without `evidence` for a change with a document and a delta
- **THEN** one Define gate is open in round 1, and its evidence holds the change, its document and its spec delta at their current versions

#### Scenario: Next round after Request changes
- **WHEN** the user requests changes on the Define gate, the main agent edits the delta and calls `request_gate` again
- **THEN** the answer holds the same request id and round 2, and the user can approve it

#### Scenario: Approved while the gate is requested
- **WHEN** the user approves the gate after the state check of a second `request_gate` passed
- **THEN** the result is `failed` and no other gate is open

#### Scenario: Spec broken after the request
- **WHEN** the Define gate is open, the main agent makes the docs invalid or removes every operation of the delta, and the user reads the gate again and approves
- **THEN** the approval is refused with `gate-conditions-unmet`, the gate is still open, and `edit_spec_delta` is still allowed

#### Scenario: Gate revised before an answer
- **WHEN** `request_gate` is called while the gate waits for the user in round 1
- **THEN** the same request holds the new content, still in round 1

#### Scenario: Successor revises the gate
- **WHEN** the main session was replaced after the user requested changes, and its successor calls `request_gate`
- **THEN** the same request is open in round 2

#### Scenario: Open review findings
- **WHEN** `request_gate` is called while the spec review of the phase has the open finding `f-1` titled `Cap is not testable`
- **THEN** the result is `failed` with `open-findings` and a message naming `f-1` and `Cap is not testable`

#### Scenario: Invalid spec
- **WHEN** the delta adds a requirement without a scenario and `request_gate` is called
- **THEN** the result is `failed` with `invalid-docs` and a message naming that requirement's problem, and no request is opened

### Requirement: Change question tool
The main agent's `ask_question` SHALL take the arguments of the Shaping agent's `ask_question`, with the same refusals, and open one non-blocking `question` about the bound change with the current phase and iteration as origin and the calling session as asker. It SHALL answer `ok` with the request id.

#### Scenario: Question about the change
- **WHEN** the main agent in `define` iteration 1 asks a question with two candidates and one reference
- **THEN** one non-blocking question is open about the change, with origin `define` iteration 1 and the calling session as asker

### Requirement: Reply tool
`reply_to_request` SHALL be provided for the roles `main` and `shaping`. It SHALL take `request` (a request id) and `text` (1 to 4000 characters) and store the text as the agent's message in that request's thread, answering `ok`. An unknown request SHALL answer `failed` with `request-not-found`, and a request whose discussion does not reach the calling session, one of another subject included, with `not-the-asker`.

#### Scenario: Reply appears in the thread
- **WHEN** the user discusses the open Define gate and the main agent replies `The limit is per address.`
- **THEN** the thread ends with that text by the agent, and the gate's state, round and revision are unchanged

#### Scenario: Request of another subject
- **WHEN** the main agent of change `c1` replies to a question of change `c2`
- **THEN** the result is `failed` with `not-the-asker` and the thread is unchanged

### Requirement: Message tools of the main agent
`acknowledge_message` SHALL take `line` (one line, 1 to 200 characters) and acknowledge the calling session's oldest unacknowledged message of the user, from the chat or from a request's discussion, answering `ok` with the input id and, for a chat message, its message id. The context package, a phase entry and other instructions of the application MUST NOT be acknowledged by it. `hand_back_message` SHALL take `message` (a message id) and `reason` (one line, 1 to 500 characters) and hand the message back to the orchestrator; a message that is not attached to the bound change SHALL answer `failed` with `not-attached`. `report_progress` SHALL take `text` (one line, 1 to 200 characters) and `mark` (`progress`, `ready` or `blocked`), record both on the change's timeline and answer `ok`.

#### Scenario: Context and phase entry are skipped
- **WHEN** a main session read its context package, a phase entry and then chat message `msg-4`, and calls `acknowledge_message`
- **THEN** the Input of `msg-4` is acknowledged and the answer holds message id `msg-4`

#### Scenario: Only application instructions
- **WHEN** a main session read only its context package and a phase entry and calls `acknowledge_message`
- **THEN** the result is `failed` with `nothing-to-acknowledge`

#### Scenario: Message of the change is handed back
- **WHEN** the main agent of `c1` hands back `msg-4`, attached to `c1`, with reason `needs a new change`
- **THEN** the result is `ok` and the orchestrator receives `msg-4` again with that reason

#### Scenario: Message of another change
- **WHEN** the main agent of `c1` hands back a message attached to `c2`
- **THEN** the result is `failed` with `not-attached` and the message stays attached to `c2`

#### Scenario: Ready moves nothing
- **WHEN** `report_progress` is called with mark `ready`
- **THEN** the timeline ends with that text and mark, and the change's phase and status are unchanged

### Requirement: Status of a change
`get_status` of a session bound to a change SHALL answer `ok` with the change's name as title, its phase, derived status, open requests, units with their states (dropped ones left out), the allowed actions, its iteration, whether it is paused, whether the gate of the current phase is required and its state (`none`, `waiting`, `awaiting-revision` or `approved`), and the references of its drafts that exist, the plan included. For a change in a phase of kind `plan` it SHALL also name the reasons of "Reasons to ask for the Plan gate" (`units-and-evidence`). An unknown change SHALL answer `failed` with `not-found`, and a started change whose pinned pack is not installed with `pack-not-installed`.

#### Scenario: Status at the start of define
- **WHEN** the main agent of a change that just entered `define` calls `get_status`
- **THEN** the result is `ok` with phase `define`, iteration 1, no draft reference, gate state `none` and not required, and every main agent tool but `write_plan` as allowed actions

#### Scenario: Status after the approval
- **WHEN** the Define gate is approved and the main agent calls `get_status`
- **THEN** the gate is required and `approved`, and the allowed actions hold neither `write_change_document`, `edit_spec_delta` nor `request_gate`

#### Scenario: Plan that needs the user
- **WHEN** a project with `planGate` `on-escalation` has a change in `plan` with a unit tagged `data`, and its main agent calls `get_status`
- **THEN** the gate is required and the reason `data` names the unit

### Requirement: Status of a Shaping
`get_status` of a session bound to a Shaping SHALL answer `ok` with the Shaping's title, its stage, its derived status, its open requests, the allowed actions, whether its brief is in review, its findings (claim and status) and its scout surveys (reference, task and state). Phase SHALL be empty and units SHALL be an empty list. An unknown Shaping SHALL answer `failed` with `not-found`.

#### Scenario: Status during the review
- **WHEN** a Shaping with one confirmed finding and one submitted survey is in review and its session calls `get_status`
- **THEN** the result is `ok` with status `waiting-for-you`, the review among its open requests, that finding and that survey, and the allowed actions are exactly `acknowledge_message`, `reply_to_request` and `report_progress`

### Requirement: Allowed actions and requested changes in a status
The allowed actions of a status SHALL be, sorted by name, exactly the tools of the caller's role that have a state check and whose check would allow the call now. An open request that awaits a revision SHALL be listed with the user's notes and comments of its last closed round, each comment with its target, its text and its label when it has one, so that a session that did not read them can act on them.

#### Scenario: Listed exactly when allowed
- **WHEN** the status is read by a `main`, a `shaping` and a `scout` session in every state their checks distinguish
- **THEN** a tool is listed exactly when calling it with valid arguments is not `refused`

#### Scenario: Notes of Request changes
- **WHEN** the user requests changes on the Define gate with notes `Split the scenario`, the main session is replaced, and the new session calls `get_status`
- **THEN** the gate is listed as awaiting a revision with the notes `Split the scenario`

#### Scenario: Comment of Request changes
- **WHEN** Request changes is stored on the Define gate with the comment `Name the limit` labelled `Per-IP cap`, and the main session calls `get_status`
- **THEN** the gate lists that comment with its target, label and text

### Requirement: Main agent tools in the app
The composition root SHALL register the main agent tools with adapters over the changes, durable docs, requests, input and orchestrator services.

#### Scenario: From Start to an approved Define gate
- **WHEN** a main session of the app container writes the document and the delta, requests the gate, is asked for changes, edits the delta, requests the gate again, and the user approves
- **THEN** one Define gate exists, answered `approve` in round 2, and a later `edit_spec_delta` is refused

#### Scenario: Restart before the approval
- **WHEN** the app is restarted after the user requested changes, and the main session or its successor requests the gate again
- **THEN** the document and the delta are unchanged by the restart, and the same gate is open in round 2

#### Scenario: Main agent calls are audited without their arguments
- **WHEN** a main session calls `write_change_document`
- **THEN** one audit record names the tool, the session and the outcome, and holds no text of the document

### Requirement: Plan tool
`write_plan` SHALL take `units`, 1 to 30 in plan order, each with `name`, `covers` (requirement ids), `scenarios` (`requirement` and `name`), `files`, `depends`, `verify` (one line), `difficulty`, and optional `tags` and `buildMode`, and write the whole plan. An id SHALL be accepted as `search_project` returns it and as `edit_spec_delta` answered it. It SHALL answer `ok` with, per unit, its name, tags, build mode with who proposed it and the state of its base run; the scenarios no unit covers by requirement and name; whether a message follows; and the plan's reference. A refusal of the plan SHALL answer `failed` with its code and every issue with its path in the details.

#### Scenario: Plan written
- **WHEN** `write_plan` is called with two units, one without a build mode, and one scenario is not covered
- **THEN** the result is `ok` with both units and who proposed their build mode, that scenario, and that a message follows

#### Scenario: Invalid plan names every issue
- **WHEN** a plan has a unit with two `Verify` lines and a unit that depends on an unknown one
- **THEN** the result is `failed` with `invalid-plan` and both issues with their paths in the details, and nothing is stored

#### Scenario: Requirement found by search
- **WHEN** a unit covers a living requirement by the id `search_project` returned
- **THEN** the unit is stored with that requirement

### Requirement: Plan gate request
In a phase of kind `plan`, `request_gate` SHALL request the Plan gate of the current iteration in the same way as the Define gate. The application SHALL cite the change, the plan and every unit not dropped before the caller's references. It SHALL be refused with `plan-not-ready` while "Conditions of the Plan gate" (`units-and-evidence`) reports a failing issue, with every issue and whether a message follows in the details. Waivable issues MUST NOT refuse it. When the change left the phase or its iteration while a gate was requested, the gate SHALL be withdrawn again and the call answer `failed` with `phase-changed`; this holds for the Define gate too.

#### Scenario: Plan gate cites the plan
- **WHEN** `request_gate` is called in `plan` for a plan of two units whose checks pass
- **THEN** one blocking Plan gate is open in round 1, and its evidence holds the change, the plan and both units at their current versions

#### Scenario: Unit added after the request
- **WHEN** the gate is open and the plan is written with one more unit
- **THEN** the content version of the gate changed and an approval with the earlier one is `stale`

#### Scenario: Plan is not ready
- **WHEN** the run of `form` is still going and one scenario is not covered
- **THEN** the result is `failed` with `plan-not-ready`, both issues and that a message follows, and no gate is open

#### Scenario: Phase left during the request
- **WHEN** the change returns to `define` after `request_gate` read its phase and before the gate is stored
- **THEN** the result is `failed` with `phase-changed` and no gate is open

#### Scenario: Too many units
- **WHEN** the plan has nine units and passes every other check
- **THEN** the gate is open

#### Scenario: Next round of the Plan gate
- **WHEN** the user requests changes, the plan is written again and the gate is requested again
- **THEN** the same request is open in round 2

### Requirement: Phase move tools
`next_phase` SHALL take no argument and move the bound change one phase forward; `return_to_phase` SHALL take `phase` (a phase id), `reason` (1 to 2000 characters) and an optional `stuckRequestId`. A move SHALL answer `ok` with `result` `moved` and the entered phase with id, kind and iteration. A return held by the iterations cap SHALL answer `ok` with `result` `stuck-raised` and the request id. A refusal SHALL answer `failed` with the code of "Next phase" or "Return to an earlier phase" (`change-lifecycle`); for `phase-incomplete` the details MUST hold every failing condition with source, code, message and subject.

#### Scenario: Move forward
- **WHEN** the main agent of a change in `plan` with every condition met calls `next_phase`
- **THEN** the result is `ok` with `moved`, phase `build` and iteration 1

#### Scenario: Every failing condition is returned
- **WHEN** `next_phase` is called in `plan` without the gate's approval and with an unmerged dependency
- **THEN** the result is `failed` with `phase-incomplete` and both conditions in the details

#### Scenario: Return with a reason
- **WHEN** `return_to_phase` is called in `plan` with phase `define` and a reason
- **THEN** the result is `ok` with `moved` and `define` iteration 2

#### Scenario: Return held by the cap
- **WHEN** a return exceeds the iterations cap
- **THEN** the result is `ok` with `stuck-raised` and the id of an open request, and the change does not move

### Requirement: From an approved spec to build in the app
The wired app SHALL let a main agent take a change from its approved Define gate to `build` with these tools alone, and SHALL bring every message of this flow to its main session.

#### Scenario: From define to build
- **WHEN** a main session of the app container moves to `plan`, writes a plan, waits for the message about the base runs, requests the gate, is asked for changes, writes the plan and requests the gate again, and the user approves with an edited build mode
- **THEN** the change enters `build` with `next_phase`, and the locked plan holds that build mode by `user`

#### Scenario: Restart while the runs are going
- **WHEN** the app is restarted after the plan was written and before its runs ended
- **THEN** the main session or its successor receives one message, and requesting the gate starts the runs that were cut

#### Scenario: Plan written after the approval
- **WHEN** the main session calls `write_plan` after the approval
- **THEN** the call is `refused` with `the gate of this iteration is approved`
