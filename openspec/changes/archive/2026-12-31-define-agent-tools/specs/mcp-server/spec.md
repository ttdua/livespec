## MODIFIED Requirements

### Requirement: MCP package
The workspace SHALL contain `@livespec/mcp` at `packages/mcp`. Its root entry SHALL hold the tool registry, the session tokens, the call dispatcher, the shared read tools, the Shaping agent tools, the main agent tools, the scout tools and their ports (`StatusReader`, `ProjectForge`, `AuditLog`, `ShapingStates`, `ShapingWrites`, `ShapingQuestions`, `ScoutSessions`, `MessageAcknowledgements`, `RequestReplies`, `ChangeStates`, `ChangeDrafts`, `ChangeRequests`, `ChangeMessages`, `ScoutSurveys`). Its `./server` entry SHALL hold the audit migrations, the SQLite audit log and the MCP HTTP handler. Its `./testing` entry SHALL hold an in-memory status reader, a fake project forge, a recording audit log and in-memory fakes of the Shaping agent ports, of the main agent ports and of the scout ports.

#### Scenario: Entries resolve
- **WHEN** the root, `./server` and `./testing` entries of `@livespec/mcp` are imported
- **THEN** each import succeeds

### Requirement: Registration checks
The registry MUST refuse, by throwing an error that names the tool and the reason, a tool whose name does not match `^[a-z][a-z0-9_]{0,63}$`, whose name is already registered for one of its roles, whose role list is empty or names an unknown role, whose argument schema is not an object schema, or whose argument schema allows unknown keys: the top-level schema and every object schema nested in it (object properties, array items and union members) MUST refuse unknown keys, that is generate `additionalProperties: false`. A refused tool MUST NOT change the registry. A call with an argument key the schema does not name SHALL therefore answer `invalid`.

#### Scenario: Duplicate name is refused
- **WHEN** a tool named `report_progress` for the roles `shaping` and `main` is registered, and then another one of that name for `main`
- **THEN** the second registration throws an error naming `report_progress`, and the first tool is unchanged

#### Scenario: Invalid name or roles are refused
- **WHEN** tools named `Report-Progress`, `x` with an empty role list, and `y` with role `admin` are registered
- **THEN** each registration throws an error naming the tool and the reason

#### Scenario: Loose argument schemas are refused
- **WHEN** tools whose arguments are `v.looseObject({ text })`, `v.object({ text })`, and `v.strictObject({ items: v.array(v.object({ text })) })` are registered
- **THEN** each registration throws a `ToolRegistrationError` naming the tool, and none is listed

#### Scenario: Unknown key is invalid
- **WHEN** a tool registered with `v.strictObject({ text: v.string() })` is called with `{ text: "a", projectId: "p2" }`
- **THEN** the result is `invalid` with an issue naming `projectId`, and neither the state check nor the handler runs

#### Scenario: Same name for another role
- **WHEN** a tool `ask_question` is registered for `shaping` and another one for `main`
- **THEN** both are registered, and each role lists and calls only its own

### Requirement: Status tool
`get_status` SHALL take no arguments and SHALL return the bound subject's status from the `StatusReader` port: subject kind, id and title, phase, derived status, open requests, units with their states and the actions allowed now, and for a change or a Shaping the fields "Status of a change" and "Status of a Shaping" (`mcp-tools-change`) define. For a project subject the status SHALL hold the project as subject, an empty phase and status, its open requests, and as units its changes that are not closed and its open Shapings with their derived statuses and, when they have any, their issue numbers. A port error MUST be answered as `failed` with its code.

#### Scenario: Status of the bound subject
- **WHEN** a `main` session bound to change `c1` calls `get_status` and the in-memory status reader holds a status for `c1`
- **THEN** the result is `ok` with that status

#### Scenario: Status port error
- **WHEN** the status reader answers `not-found` for the bound subject
- **THEN** the result of `get_status` is `failed` with code `not-found`

#### Scenario: Status of a project subject
- **WHEN** an `orchestrator` binding for project `p1` calls `get_status` and the in-memory status reader holds a project status for `p1`
- **THEN** the result is `ok` with subject kind `project` and that status
