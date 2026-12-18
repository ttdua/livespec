## MODIFIED Requirements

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
