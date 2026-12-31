# mcp-tools-shaping Specification

## Purpose

Defines the livespec tools of the Shaping agent: `record_findings`, `ask_question`, `submit_shaping_brief`, `dispatch_subagent` (scouts only), `acknowledge_message` and `report_progress`. They are served by the MCP server to sessions with role `shaping`, act only on the Shaping and session of the caller's binding, refuse calls the Shaping's state does not allow, and reach the Shapings, requests, session pool and Input queue modules through ports bound in the composition root.

## Requirements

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

### Requirement: Record findings tool
`record_findings` SHALL take `findings`, 1 to 50 items of `{ claim, status, evidence }`, where `status` is `confirmed`, `refuted` or `unclear` and `evidence` is 1 to 20 items of `{ kind: "file", path, line }` (line an integer of at least 1), `{ kind: "command", command, output }` or `{ kind: "link", url }`. Arguments of another shape or type SHALL answer `invalid`.

#### Scenario: Malformed arguments
- **WHEN** `record_findings` is called with `{ findings: [] }` or with a finding whose evidence has kind `screenshot`
- **THEN** the result is `invalid` and the Shapings fake received no call

### Requirement: Findings answered per item
Each finding SHALL be checked on its own with the Shapings finding rules; the valid ones SHALL be sent together in one call of the Shapings findings port, and the result SHALL be `ok` with `recorded` (the indexes stored) and `rejected` (each rejected index with its issues, paths relative to the finding). When every finding is rejected, the port MUST NOT be called.

#### Scenario: Mixed batch
- **WHEN** `record_findings` is called with a confirmed finding with `file` evidence and a finding with a blank claim
- **THEN** the result is `ok` with `recorded` `[0]` and `rejected` holding index 1 with an issue at `claim`, and the Shapings fake received one call with only the first finding

#### Scenario: Every finding rejected
- **WHEN** `record_findings` is called with two findings whose claims are blank
- **THEN** the result is `ok` with `recorded` `[]` and both indexes rejected, and the Shapings fake received no call

### Requirement: Shaping brief tool
`submit_shaping_brief` SHALL take `{ decisions, changes, amendments, noChangeReason? }` with the keys of a Shapings brief (every proposed-change key required except `priority`), but an amendment names its change `change`; a missing key or a wrong type SHALL answer `invalid`. It SHALL submit the brief through the Shapings brief port with each amendment's `change` as its change id, and answer `ok` with the round and the review request id.

#### Scenario: Brief opens the review
- **WHEN** `submit_shaping_brief` is called with one proposed change `rate-limit` covering issue #12 and the Shapings fake accepts it with round 1 and request `rq-1`
- **THEN** the result is `ok` with round 1 and request id `rq-1`

#### Scenario: Missing required key
- **WHEN** `submit_shaping_brief` is called with a proposed change without `intent`
- **THEN** the result is `invalid` with an issue at `changes.0.intent` and the Shapings fake received no call

#### Scenario: Amendment maps to the change
- **WHEN** a brief amends change `c-7` with note `also cover #12` covering #12
- **THEN** the Shapings fake received an amendment with change id `c-7`

### Requirement: Brief content refusals
The content of a brief (non-blank text, the base-name pattern, covers inside the sources, no dependency cycle, a no-change reason exactly when there is no change and no amendment) SHALL be checked by the Shapings brief rules only. A refusal SHALL answer `failed` with code `invalid-brief` and a message listing every issue path, and MUST store nothing.

#### Scenario: Missing no-change reason
- **WHEN** `submit_shaping_brief` is called with no change, no amendment and no `noChangeReason`, and the brief port answers with the Shapings brief rules
- **THEN** the result is `failed` with code `invalid-brief` and a message naming `noChangeReason`

### Requirement: Question tool
`ask_question` SHALL take `question` (one line, 1 to 300 characters), `whyNow`, `candidates` (2 to 4 items of `{ label, consequence, recommended? }`), `evidence` (1 to 20 reference texts) and `ifLater`. It SHALL open through the questions port a non-blocking `question` request about the bound Shaping, asked by the calling session, with the candidates as options `a` to `d` in order, and answer `ok` with the request id. The tool MUST NOT take an argument that answers the question.

#### Scenario: Question opened for the Shaping
- **WHEN** `ask_question` is called with two candidates, the second recommended, and one requirement reference
- **THEN** the result is `ok` with a request id, and the questions fake holds a non-blocking question with the Shaping as subject, the session as asker and options `a` and `b`, `b` recommended

#### Scenario: Too few candidates
- **WHEN** `ask_question` is called with one candidate
- **THEN** the result is `invalid` and no request is opened

### Requirement: Question refusals
A reference text that does not parse SHALL answer `failed` with `invalid-reference` naming its index. The content of `whyNow`, `ifLater`, `label` and `consequence` SHALL be checked by the requests rules; a request they refuse (for example a blank consequence, two recommended candidates or unresolved evidence) SHALL answer `failed` with the requests code and a message listing the fields or references.

#### Scenario: Two recommended candidates
- **WHEN** `ask_question` is called with two candidates both recommended and the questions port applies the requests rules
- **THEN** the result is `failed` with code `incomplete-request`

#### Scenario: Unresolved evidence
- **WHEN** the questions fake refuses with `unresolved-evidence` for the first reference
- **THEN** the result is `failed` with code `unresolved-evidence` and a message naming that reference

### Requirement: Scout dispatch tool
`dispatch_subagent` SHALL take `task` (1 to 4000 characters) and no role argument. It SHALL open a `scout` session for the bound Shaping in the calling session's working directory and pack, then open the scout's survey (as the `scout-results` capability defines) with the calling session as the dispatching session and the task, then enqueue the task as one `instruction` Input to the scout, and answer `ok` with the scout's session id. When the survey cannot be opened, the scout session SHALL be closed, no task SHALL be enqueued, and the result SHALL be `failed` with the survey's code. The Shaping agent MUST NOT be able to start any other role. A scout-session port failure SHALL answer `failed` with its code.

#### Scenario: Scout started with its task
- **WHEN** `dispatch_subagent` is called with task `list every caller of rateLimit`
- **THEN** the result is `ok` with a session id, and the scout fake opened one `scout` session for the Shaping in the caller's directory, opened its survey with the caller as the dispatching session, and enqueued that task as an instruction to it

#### Scenario: Caller session missing
- **WHEN** the scout fake answers `session-not-found` for the calling session
- **THEN** the result is `failed` with code `session-not-found` and no scout is opened

#### Scenario: No role can be chosen
- **WHEN** `dispatch_subagent` is called with `{ task: "x", kind: "implementer" }`
- **THEN** the result is `invalid` and no session is opened

#### Scenario: Survey not opened
- **WHEN** the scout fake opens the session and then fails to open its survey with `store-failed`
- **THEN** the result is `failed` with code `store-failed`, the scout session is closed and no task is enqueued

### Requirement: Acknowledgement tool
`acknowledge_message` SHALL take `line` (one line, 1 to 200 characters) and acknowledge the calling session's oldest delivered or read instruction with that line through the Input queue, answering `ok` with the acknowledged input id. When the session has no such instruction it SHALL answer `failed` with `nothing-to-acknowledge`.

#### Scenario: Acknowledge the user's message
- **WHEN** the session received one instruction and calls `acknowledge_message` with `looking at the limiter now`
- **THEN** the result is `ok` with that input id, and the instruction is `acknowledged` with that line

#### Scenario: Invalid line
- **WHEN** `acknowledge_message` is called with a 201-character line or with `a\nb`
- **THEN** each result is `invalid` and the acknowledgements fake received no call; a whitespace-only line reaches the port, which answers `invalid-input`, and the result is `failed` with that code

#### Scenario: Nothing to acknowledge
- **WHEN** the session has no delivered or read instruction and calls `acknowledge_message`
- **THEN** the result is `failed` with code `nothing-to-acknowledge`

### Requirement: Progress tool
`report_progress` SHALL take `text` (one line, 1 to 200 characters) and record it through the Shapings progress command as a `progress` timeline row with actor `agent`, answering `ok`. It SHALL NOT write a chat message.

#### Scenario: Progress on the timeline
- **WHEN** `report_progress` is called with `surveyed three call sites`
- **THEN** the result is `ok` and the Shaping's timeline ends with a `progress` row holding that text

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
