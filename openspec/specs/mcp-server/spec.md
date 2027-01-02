# mcp-server Specification

## Purpose

Defines `@livespec/mcp` and the livespec MCP server: one transport-free tool registry that modules register tools into, with Valibot argument schemas, allowed roles and state checks, and that refuses answer, approval, outcome and scope parameters; session tokens that bind a worker session to one project, one Shaping or change, one role and one task; role-scoped listing and calls validated against arguments and state, traced and audited without argument values; the shared read tools `get_status`, `read_item`, `search_project` and `read_forge`, scoped to the bound project; and the stateless MCP endpoint on `/mcp`, authenticated by bearer session token.

## Requirements

### Requirement: MCP package
The workspace SHALL contain `@livespec/mcp` at `packages/mcp`. Its root entry SHALL hold the tool registry, the session tokens, the call dispatcher, the shared read tools, the Shaping agent tools, the main agent tools, the scout tools and their ports (`StatusReader`, `ProjectForge`, `AuditLog`, `ShapingStates`, `ShapingWrites`, `ShapingQuestions`, `ScoutSessions`, `MessageAcknowledgements`, `RequestReplies`, `ChangeStates`, `ChangeDrafts`, `ChangeRequests`, `ChangeMessages`, `ScoutSurveys`). Its `./server` entry SHALL hold the audit migrations, the SQLite audit log and the MCP HTTP handler. Its `./testing` entry SHALL hold an in-memory status reader, a fake project forge, a recording audit log and in-memory fakes of the Shaping agent ports, of the main agent ports and of the scout ports.

#### Scenario: Entries resolve
- **WHEN** the root, `./server` and `./testing` entries of `@livespec/mcp` are imported
- **THEN** each import succeeds

### Requirement: Transport-free root entry
The root entry of `@livespec/mcp` MUST NOT import `kysely`, `bun:sqlite`, `@livespec/store` or `@modelcontextprotocol/sdk`, so that registry code and tool modules never depend on storage or on the transport.

#### Scenario: Root entry is transport-free
- **WHEN** the import graph of the root entry of `@livespec/mcp` is inspected
- **THEN** it imports nothing from `kysely`, `bun:sqlite`, `@livespec/store` or `@modelcontextprotocol/sdk`

### Requirement: Tool registration
A module SHALL register a tool with a name, a description, the session roles allowed to call it, a Valibot strict object schema for its arguments, an optional state check and a handler. The registry SHALL keep, for each tool, the JSON Schema generated from its argument schema.

#### Scenario: Valid tool is registered
- **WHEN** a tool `report_progress` for roles `shaping` and `main` with the schema `v.strictObject({ text: v.string() })` is registered
- **THEN** the registry lists it for the roles `shaping` and `main` with a JSON Schema of type `object` holding property `text` and `additionalProperties: false`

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

### Requirement: No decision parameters
No tool SHALL take a parameter through which an agent answers, approves or sets an outcome. The registry MUST refuse a tool when any property key of its argument JSON Schema, at any depth, contains one of the words `answer`, `answers`, `approve`, `approved`, `approval` or `outcome`. Keys are split into lowercased words at `_`, `-` and lower-to-upper case changes; the depth covers object properties, array items, unions and additional properties.

#### Scenario: Answer-like parameter is refused
- **WHEN** tools with argument keys `answer`, `approvalState`, `review_outcome` and `items[].approved_by` are registered
- **THEN** each registration throws an error naming the tool and the key

#### Scenario: Similar but allowed key
- **WHEN** a tool with argument key `question` and a nested key `candidates[].consequence` is registered
- **THEN** it is registered

### Requirement: No scope parameters
A tool SHALL act only on the scope of the calling session's binding, and no tool SHALL take its scope as an argument. The registry MUST refuse a tool when any property key of its argument JSON Schema, at any depth, equals one of `project`, `projectid`, `repo`, `repository`, `owner`, `shapingid`, `changeid`, `sessionid`, `role` or `taskid` after removing `_` and `-` and lowercasing.

#### Scenario: Scope parameter is refused
- **WHEN** tools with argument keys `projectId`, `change_id`, `repo` and `filters.project` are registered
- **THEN** each registration throws an error naming the tool and the key

#### Scenario: Reference to an item is allowed
- **WHEN** a tool with argument key `reference` is registered
- **THEN** it is registered

### Requirement: Session bindings
A session binding SHALL hold one session id, one project, one subject, one role and one task id. The subject SHALL be the bound project when the role is `orchestrator`, and a Shaping or a change for every other role. Issuing a token MUST be refused with error code `invalid-binding` when the role is `orchestrator`, which uses the registry in-process, when the task id is not 1 to 200 characters, or when the subject is a project.

#### Scenario: Orchestrator gets no token
- **WHEN** a token is requested for role `orchestrator`
- **THEN** it is refused with `invalid-binding`

#### Scenario: Empty task id is refused
- **WHEN** a token is requested for role `main` with task id `""`
- **THEN** it is refused with `invalid-binding`

#### Scenario: Worker binding with a project subject is refused
- **WHEN** a token is requested for role `main` with the project `p1` as subject
- **THEN** it is refused with `invalid-binding`

#### Scenario: Orchestrator calls in-process with a project subject
- **WHEN** a tool allowed for role `orchestrator` is called through the dispatcher with a binding of role `orchestrator` whose subject is project `p1`
- **THEN** the handler runs with that binding

### Requirement: Session tokens
The application SHALL issue a session token for a valid binding. A token MUST hold at least 256 random bits encoded as base64url, and only its SHA-256 digest SHALL be kept, in memory. Resolving a token SHALL return its binding; an unknown, revoked or replaced token, or a token from a previous run, MUST resolve to nothing. Revoking a session SHALL invalidate its token, and issuing a new token for a session SHALL revoke its previous one. Clearing the service SHALL invalidate every issued token; the composition root MUST clear it when the container is disposed.

#### Scenario: Token resolves to its binding
- **WHEN** a token is issued for session `s1`, project `p1`, change `c1`, role `main`, task `t1` and then resolved
- **THEN** the binding with exactly those values is returned

#### Scenario: Revoked and replaced tokens stop working
- **WHEN** a token is issued for session `s1`, a second token is issued for `s1`, and then session `s1` is revoked
- **THEN** the first token resolves to nothing after the second issue, and the second resolves to nothing after the revoke

#### Scenario: Token of a previous run
- **WHEN** a token is issued by one token service and resolved by a new token service, as after a restart
- **THEN** it resolves to nothing

#### Scenario: Clear invalidates every token
- **WHEN** tokens are issued for sessions `s1` and `s2` and the service is cleared
- **THEN** both tokens resolve to nothing

### Requirement: Role-scoped tool listing
Listing the tools for a session SHALL return only the tools whose role list contains the session's role, each with its name, description and argument JSON Schema, sorted by name.

#### Scenario: Each role sees its own tools
- **WHEN** tool `submit_finding` is registered for role `reviewer` and tool `get_status` for every role, and the tools are listed for a `scout` binding and for a `reviewer` binding
- **THEN** the scout sees only `get_status`, and the reviewer sees `get_status` and `submit_finding`

### Requirement: Call dispatch order
Every tool call SHALL go through one dispatcher, which passes the caller's binding to handlers. In order, it MUST answer `unavailable` for a tool that does not exist or is not allowed for the role (same message for both), `invalid` with issues (path and message) for arguments that do not match the schema, and `refused` with the state check's message when the check refuses; only then SHALL it run the handler.

#### Scenario: Token for one role cannot call another role's tool
- **WHEN** a session with role `scout` calls `submit_finding`, registered for `reviewer` only
- **THEN** the result is `unavailable`, the handler and the state check do not run, and the message equals the one returned for a tool name that does not exist

#### Scenario: Missing arguments are an empty object
- **WHEN** `get_status` is called with no arguments at all
- **THEN** the arguments are validated as `{}` and the call is not `invalid`

#### Scenario: Invalid arguments are refused before the state check
- **WHEN** a tool with schema `{ text: string }` is called with `{ text: 5 }`
- **THEN** the result is `invalid` with an issue at path `text`, and neither the state check nor the handler runs

#### Scenario: State check refuses the call
- **WHEN** a tool whose state check refuses with `the plan is locked` is called with valid arguments
- **THEN** the result is `refused` with message `the plan is locked`, and the handler does not run

### Requirement: Call results
The dispatcher SHALL answer `ok` with the handler's data, or `failed` with the error code, the message and, when the handler gives them, the structured details. A state check or handler that throws MUST give `error` with a generic message that does not reveal the exception, and the exception MUST be logged at `error` level with the tool name.

#### Scenario: Handler error result
- **WHEN** a handler returns the error `not-found` with message `no such unit`
- **THEN** the result is `failed` with code `not-found` and message `no such unit`

#### Scenario: Handler throws
- **WHEN** a handler throws `boom`
- **THEN** the result is `error` with a message that does not contain `boom`, and an `error` log entry names the tool and holds `boom`

#### Scenario: Details of a failure
- **WHEN** a handler returns the error `phase-incomplete` with details holding two issues
- **THEN** the result is `failed` with that code, its message and both issues as details

### Requirement: Tool call audit
Every dispatched call, whatever its result, SHALL be recorded in the audit log with session id, project id, role, tool name (cut to 100 characters), result, error code if any, duration in milliseconds and time of call. The audit record MUST NOT contain argument values or results. A failure to write the audit record MUST be logged at `error` level and MUST NOT change the call's result.

#### Scenario: Every call is audited
- **WHEN** one call answers `ok`, one `invalid`, one `refused` and one `unavailable`
- **THEN** the audit log holds four records with those results and the session, project, role and tool of each call, and none holds the argument values

#### Scenario: Audit failure does not change the result
- **WHEN** the audit log throws while recording an `ok` call
- **THEN** the caller still receives `ok` with the data, and an `error` log entry is written

### Requirement: Audit storage
The `./server` entry SHALL provide `mcpMigrations` (module `mcp`), which creates table `mcp_tool_calls`, and a SQLite audit log that writes one row per recorded call.

#### Scenario: SQLite audit log
- **WHEN** a store migrated with `mcpMigrations` records a call through the SQLite audit log
- **THEN** `mcp_tool_calls` holds one row with that call's session, project, role, tool, result and duration

### Requirement: Tool call tracing
Every dispatched call SHALL run inside an `mcp.tool_call` span with attributes `mcp.tool`, `mcp.role`, `project.id` and `mcp.outcome`, and SHALL write a `debug` log entry with the same fields and the duration.

#### Scenario: Span per call
- **WHEN** a `main` session of project `p1` calls `search_project` with a recording tracer bound
- **THEN** one `mcp.tool_call` span is recorded with `mcp.tool` `search_project`, `mcp.role` `main`, `project.id` `p1` and `mcp.outcome` `ok`, and one `debug` log entry holds the same fields

### Requirement: MCP endpoint authentication
The MCP HTTP handler MUST require `Authorization: Bearer <token>` with a token that resolves to a binding, and MUST answer 401 with `WWW-Authenticate: Bearer` otherwise, without reading the body or running any tool. The token MUST NOT be logged. Methods other than `POST` MUST be answered with 405 and `Allow: POST`.

#### Scenario: Request without a valid token
- **WHEN** a `tools/list` request is posted without an `Authorization` header, or with a bearer token that was never issued or was revoked
- **THEN** the response has status 401 and header `WWW-Authenticate: Bearer`, and no audit record is written

#### Scenario: GET is not served
- **WHEN** `GET /mcp` is requested with a valid bearer token
- **THEN** the response has status 405 with header `Allow: POST`

### Requirement: MCP endpoint
The MCP HTTP handler SHALL serve the Model Context Protocol over streamable HTTP in stateless mode with JSON responses, under the server name `livespec`, so agent runtimes show its tools as `mcp__livespec__<name>`. `tools/list` SHALL return the binding's role-scoped listing, and `tools/call` SHALL run the dispatcher with the binding.

#### Scenario: Listing over MCP
- **WHEN** an MCP client initializes and lists tools with the token of a `shaping` session
- **THEN** the server name is `livespec` and the listed tools are exactly those registered for `shaping`, with their JSON Schemas as input schemas

### Requirement: MCP call results
Over MCP, an `ok` result SHALL be returned as text content holding the JSON of the data, plus structured content when the data is an object. Every other result SHALL be returned as an error result whose text names the result and its details; the structured details a handler gave with a failure SHALL follow as JSON on a second line. The orchestrator SHALL give its model the same text.

#### Scenario: Call over MCP
- **WHEN** an MCP client with the token of a `main` session calls `search_project` with `{ "query": "cache" }`
- **THEN** the result is not an error and its text content is the JSON of the search results of the bound project

#### Scenario: Refused call over MCP
- **WHEN** an MCP client with the token of a `scout` session calls a tool registered for `reviewer` only
- **THEN** the result is an error result whose text says the tool is unavailable

#### Scenario: Failed call with details over MCP
- **WHEN** a tool answers `failed` with code `phase-incomplete` and details
- **THEN** the first line of the text is `failed: phase-incomplete: <message>` and the second is the JSON of the details

#### Scenario: Failed call without details
- **WHEN** a tool answers `failed` without details
- **THEN** the text is one line

### Requirement: Shared read tools
The package SHALL provide the tools `get_status`, `read_item`, `search_project` and `read_forge`, each allowed for every session role, each with a strict argument schema that refuses unknown keys. Each MUST read the project, and for `get_status` the subject, from the caller's binding only, so items of other projects are never reachable.

#### Scenario: Another project's item is missing
- **WHEN** an item exists only in project `p2`, and a session bound to `p1` calls `read_item` with its reference or `search_project` with its exact title
- **THEN** `read_item` answers `ok` with status `missing`, and `search_project` answers `ok` with no result for it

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

### Requirement: Item reading tool
`read_item` SHALL take `reference`, a reference text, and SHALL return its resolution in the bound project: `current`, `changed` with the referenced version, or `missing`, with the item when it exists. For a reference that names an issue or pull request, the item SHALL be loaded from the forge first when its stored copy is absent or old; the result SHALL be `unavailable` when there is no copy and the forge cannot be read. Text that does not parse as a reference MUST be answered as `failed` with `invalid-reference`.

#### Scenario: Read a current item
- **WHEN** an item of the bound project is indexed at version 2 and `read_item` is called with its reference at version 2
- **THEN** the result is `ok` with status `current` and the item

#### Scenario: Read an item that changed
- **WHEN** an item of the bound project is indexed at version 3 and `read_item` is called with its reference at version 2
- **THEN** the result is `ok` with status `changed`, referenced version 2 and the item at version 3

#### Scenario: Malformed reference
- **WHEN** `read_item` is called with `{ reference: "chg:c1" }`
- **THEN** the result is `failed` with code `invalid-reference`

#### Scenario: Read an issue without a stored copy
- **WHEN** issue 12 of the project's repository has no stored copy and `read_item` is called with `ref:issue/12@1`
- **THEN** the result is `ok` with status `current` and the item with the issue's title, body as text and state

#### Scenario: Forge down without a copy
- **WHEN** the forge cannot be read, issue 12 has no stored copy and `read_item` is called with `ref:issue/12@1`
- **THEN** the result is `ok` with status `unavailable` and no item

#### Scenario: Forge down with an old copy
- **WHEN** the forge cannot be read and `read_item` is called for issue 12, whose copy is 5 minutes old
- **THEN** the result is `ok` with the item of that copy

### Requirement: Project search tool
`search_project` SHALL take `query` (1 to 200 characters) and an optional `limit` (1 to 50) and SHALL return the fuzzy search results of the bound project.

#### Scenario: Search within the project
- **WHEN** two items of the bound project and one of another project match `cache`, and `search_project` is called with `{ query: "cache" }`
- **THEN** the result holds exactly the two items of the bound project

#### Scenario: Out-of-range search arguments
- **WHEN** `search_project` is called with `{ query: "" }`, with `{ query: "cache", limit: 0 }` or with `{ query: "cache", extra: 1 }`
- **THEN** each result is `invalid`

### Requirement: Forge reading tool
`read_forge` SHALL take `item` (`issue`, `pull_request` or `checks`) and `number` (a positive integer). It SHALL read that issue with its comments, that pull request, or that pull request's checks from the bound project's repository through the `ProjectForge` port. Forge errors MUST be answered as `failed` with the forge error code.

#### Scenario: Read an issue from the project's forge
- **WHEN** the in-memory forge holds issue 7 with one comment in the bound project's repository, and `read_forge` is called with `{ item: "issue", number: 7 }`
- **THEN** the result is `ok` with the issue's title, body and comment

#### Scenario: Read checks of a pull request
- **WHEN** the in-memory forge holds pull request 3 with one passing check, and `read_forge` is called with `{ item: "checks", number: 3 }`
- **THEN** the result is `ok` with state `success` and that check

#### Scenario: Missing forge item
- **WHEN** `read_forge` is called with `{ item: "pull_request", number: 99 }` and no such pull request exists
- **THEN** the result is `failed` with code `not-found`
