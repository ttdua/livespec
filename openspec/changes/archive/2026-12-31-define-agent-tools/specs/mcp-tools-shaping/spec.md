## MODIFIED Requirements

### Requirement: Shaping agent tool set
`@livespec/mcp` SHALL provide `createShapingAgentTools(ports)` returning the tools `record_findings`, `ask_question`, `submit_shaping_brief`, `dispatch_subagent`, `reply_to_request`, `acknowledge_message` and `report_progress`, each registered for the role `shaping` only, with strict argument schemas and no scope or decision parameter. Every tool SHALL act on the Shaping and session of the caller's binding.

#### Scenario: Only Shaping sessions see the tools
- **WHEN** the shared read tools and the Shaping agent tools are registered and the tools are listed for a `shaping` binding and for a `main` binding
- **THEN** the `shaping` list holds the four read tools and the seven Shaping agent tools, and the `main` list holds only the four read tools

#### Scenario: Another role cannot call them
- **WHEN** a `scout` session calls `record_findings`
- **THEN** the result is `unavailable` and no port is called

### Requirement: Shaping agent ports
The Shaping agent tools SHALL reach other modules only through ports defined in `@livespec/mcp` (Shaping state and writes, questions, scout sessions, message acknowledgements, request replies), each with an in-memory fake in `@livespec/mcp/testing`. The root entry MUST NOT import a workflow package.

#### Scenario: Root entry stays free of workflow packages
- **WHEN** the import graph of the root entry of `@livespec/mcp` is inspected
- **THEN** it imports nothing from `@livespec/shapings`, `@livespec/requests`, `@livespec/inputs` or `@livespec/session-pool`

### Requirement: Shaping state check
Before a Shaping agent tool runs, its state check SHALL read the bound Shaping and refuse the call with `refused`, so no port write is made, with the first reason that applies, in this order: `this session is not bound to a Shaping`, `the shaping was not found`, `the shaping is queued`, `the shaping is closed` (approved or declined).

#### Scenario: Every tool refused on a queued Shaping
- **WHEN** each of the seven tools is called with valid arguments by a session bound to a queued Shaping
- **THEN** each result is `refused` with `the shaping is queued` and no port write is made

#### Scenario: Every tool refused on a closed Shaping
- **WHEN** each of the seven tools is called with valid arguments by a session bound to a declined Shaping
- **THEN** each result is `refused` with `the shaping is closed`

#### Scenario: Session bound to a change
- **WHEN** a session with role `shaping` whose binding names a change calls `report_progress`
- **THEN** the result is `refused` with `this session is not bound to a Shaping`

### Requirement: Tools while the brief is in review
While the bound Shaping's brief is in review, `record_findings`, `ask_question`, `submit_shaping_brief` and `dispatch_subagent` MUST be refused with `the brief is in review`, and `reply_to_request`, `acknowledge_message` and `report_progress` SHALL be allowed. The allowed actions of `get_status` MUST come from the same rules. A refusal by the owning service after the state check (a state change in between) SHALL answer `failed` with the service's code.

#### Scenario: Findings refused during review
- **WHEN** a Shaping session calls `record_findings` with a valid finding while the Shapings fake reports its brief in review
- **THEN** the result is `refused` with `the brief is in review` and the fake recorded no finding

#### Scenario: Progress allowed during review
- **WHEN** a Shaping session calls `report_progress` while the Shapings fake reports its brief in review
- **THEN** the result is `ok` and the fake recorded the progress text

#### Scenario: State changed after the check
- **WHEN** the Shapings fake reports the Shaping active to the check and then refuses the brief with `brief-in-review`
- **THEN** the result of `submit_shaping_brief` is `failed` with code `brief-in-review`

#### Scenario: Reply allowed during review
- **WHEN** a Shaping session calls `reply_to_request` for its review while the Shapings fake reports its brief in review
- **THEN** the result is `ok` and the replies fake recorded the text

### Requirement: Shaping agent tools in the app
The composition root SHALL register the Shaping agent tools in the tool registry with adapters over the Shapings service, the requests service, the session pool and the Input queue, and SHALL give the Shapings service a signals adapter that reports, per project, the Shapings that are the subject of an open request that does not await a revision, read with one requests call per `listShapings`. Requests about changes MUST NOT mark any Shaping.

#### Scenario: Tool calls are audited without their arguments
- **WHEN** a Shaping session of the app container calls `submit_shaping_brief`
- **THEN** one audit record names the tool, the session and the outcome, and holds no brief text

#### Scenario: Shaping session lists its tools in the app
- **WHEN** the app container is built and the tools are listed for a `shaping` binding
- **THEN** the seven Shaping agent tools are listed

#### Scenario: Findings and brief through the app
- **WHEN** a Shaping session of the app container calls `record_findings` with one valid finding and then `submit_shaping_brief` with a valid brief
- **THEN** the Shaping holds that finding with one `findings-recorded` row, and it is in review with status `waiting-for-you`

#### Scenario: Pending question shows waiting for you
- **WHEN** a Shaping session of the app container calls `ask_question` on an active Shaping, a question about a change of the same project is open, and the Shapings of the project are listed
- **THEN** that Shaping's status is `waiting-for-you` and every other active Shaping keeps its status
