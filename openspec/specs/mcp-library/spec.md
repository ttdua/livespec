# mcp-library Specification

## Purpose

Defines `@livespec/mcp-library`, the app-level library of MCP servers that projects pass to agent sessions, and the control of the tools and MCP servers an agent runtime brings itself:
- Library servers are stdio commands (absolute path) or HTTP URLs with header templates, and store only the names of the environment variables they need; values are read from the process environment, then the OS keychain, when a server is checked or a session is planned, and never reach the database, logs or spans.
- A server reaches a project only after the project opts in, optionally limited to roles and phase kinds; a start check lists its tools.
- The runtime's own MCP servers and extension tools are recorded per agent as reported, invalid names dropped, forge- or git-named servers flagged, and each project can deny any of them for every role or one role.
- For each session the library returns the MCP servers to pass and the tool allowlist and exclude list, plus list reads for the settings UI.

## Requirements

### Requirement: MCP library package
The workspace SHALL contain `@livespec/mcp-library` in `packages/mcp-library`, with its own `mcplibrary` migration set, exporting:
- the domain and the ports from `.`;
- the service, the adapters and the migrations from `./server`;
- the fakes from `./fakes`;
- the contract suites from `./testing`.

Code under `src/domain/` MUST import neither `kysely`, any `node:` module nor `@modelcontextprotocol/sdk`.

#### Scenario: Domain stays free of infrastructure
- **WHEN** the imports of `packages/mcp-library/src/domain/` are listed
- **THEN** none of them is `kysely`, a `node:` module, `@modelcontextprotocol/sdk` or a module under `src/store/`, `src/server/` or `src/adapters/`

#### Scenario: Migrations create the tables
- **WHEN** a temporary store is migrated with the store's own and the `mcplibrary` migrations
- **THEN** the tables `mcp_servers`, `project_mcp_servers`, `runtime_tool_reports` and `runtime_tool_denials` exist

### Requirement: Server definition
A library server SHALL have:
- a `name` of 1 to 64 characters from `[a-z0-9-]`, without a leading, trailing or doubled hyphen, and not `livespec`;
- a transport, either `stdio` with a `command` that is an absolute path (ACP v2 refuses a relative one) and a list of `args`, or `http` with a `url` and `headers`;
- `variables`: at most 32 unique environment variable names matching `^[A-Z_][A-Z0-9_]*$`.

An invalid definition MUST fail with `invalid-server` naming the field.

#### Scenario: Valid stdio server
- **WHEN** a server `docs` with command `/usr/local/bin/docs-mcp`, args `["--read-only"]` and variables `["DOCS_TOKEN"]` is added
- **THEN** the library lists `docs` with that definition and no check result

#### Scenario: Invalid names are refused
- **WHEN** servers named `Docs`, `-a`, `a--b`, `a-` and a 65-character name are added
- **THEN** each result is an error with code `invalid-server` naming `name`

#### Scenario: Invalid stdio and variable lists are refused
- **WHEN** a stdio server with an empty command, one with the relative command `npx`, one declaring `A` twice, and one declaring 33 variables are added
- **THEN** each result is an error with code `invalid-server` naming `command`, `command`, `variables` and `variables` respectively

#### Scenario: Reserved name is refused
- **WHEN** a server named `livespec` is added
- **THEN** the result is an error with code `invalid-server` naming `name`, and the library is unchanged

#### Scenario: Invalid variable name is refused
- **WHEN** a server declares the variable `docs-token`
- **THEN** the result is an error with code `invalid-server` naming `variables`

### Requirement: HTTP server URL and headers
An `http` server's URL MUST parse, MUST have no user or password, and MUST use `https:`, or `http:` only with host `localhost`, `127.0.0.1` or `[::1]`. A header name MUST be an HTTP token; a header value MUST NOT contain CR or LF. Every `${...}` in a header value is a placeholder and MUST name a declared variable; a value is substituted verbatim, whatever characters it holds. A violation MUST fail with `invalid-server` naming the field.

#### Scenario: Plain http to a remote host is refused
- **WHEN** an `http` server with URL `http://mcp.example.com/mcp` is added
- **THEN** the result is an error with code `invalid-server` naming `url`

#### Scenario: Value is substituted verbatim
- **WHEN** an `http` server declares `T` with header `X-Key: ${T}-${T}`, the secret source returns `a$&b` for `T`, and an opted-in session is planned
- **THEN** the passed header is `X-Key: a$&b-a$&b`

#### Scenario: Undeclared placeholder is refused
- **WHEN** an `http` server declares variables `["A"]` and header `Authorization: Bearer ${B}`
- **THEN** the result is an error with code `invalid-server` naming `headers.Authorization`

### Requirement: Server lifecycle
The library SHALL add a server (failing with `name-taken` when the name exists), update a server's definition by name (failing with `server-not-found` for an unknown name), and remove a server. Updating a server MUST clear its stored check result and MUST keep its project opt-ins. Removing a server MUST delete it and every project opt-in for it in one transaction and SHALL return the ids of the projects that had opted in; removing an unknown server MUST fail with `server-not-found`.

#### Scenario: Name taken
- **WHEN** server `docs` exists and another server `docs` is added
- **THEN** the result is an error with code `name-taken`, and the stored `docs` is unchanged

#### Scenario: Update clears the check
- **WHEN** server `docs` was checked with outcome `ok` and its args are updated
- **THEN** listing the library shows the new args and no check result for `docs`

#### Scenario: Remove cascades opt-ins
- **WHEN** projects `p1` and `p2` opted in to `docs` and `docs` is removed
- **THEN** the result names `p1` and `p2`, and neither project lists an opt-in for `docs`

#### Scenario: Update keeps opt-ins
- **WHEN** project `p1` opted in to `docs` limited to role `main`, and `docs`'s args are updated
- **THEN** `p1` still lists `docs` opted in, limited to `main`

### Requirement: Secret values are never stored
The library SHALL store only variable names. A variable value, and a header after placeholder substitution, MUST NOT be written to the database, a log entry, a span attribute or an error or check message. Values SHALL be resolved through the `SecretSource` port only when a session is planned or a server is checked.

#### Scenario: Value never reaches the database
- **WHEN** the secret source returns `s3cret-value` for `DOCS_TOKEN`, server `docs` declaring it is added, checked and planned for a session of an opted-in project, through the SQLite store with a recording logger and tracer
- **THEN** no column of any table in the database, no recorded log entry and no recorded span attribute contains `s3cret-value`

#### Scenario: Value in server output is masked
- **WHEN** the check of server `docs` fails and the probe's message contains the resolved value of `DOCS_TOKEN`
- **THEN** the stored check message contains `***` in its place and not the value

### Requirement: Environment then keychain
The provided secret source SHALL return, for a variable name, the process environment's value with origin `environment` when it is set and non-empty, and otherwise the OS keychain entry with service `livespec` and that name, with origin `keychain`; an empty or absent keychain entry is missing. A keychain read that fails SHALL be treated as missing and logged as a `warn` entry naming the variable, not the value, at most once per variable for the life of the source.

#### Scenario: Environment wins
- **WHEN** the environment holds `DOCS_TOKEN=env-value` and the keychain holds `keychain-value` for it
- **THEN** the source returns `env-value` with origin `environment`

#### Scenario: Keychain fallback
- **WHEN** the environment has no `DOCS_TOKEN` and the keychain holds `keychain-value` under service `livespec`
- **THEN** the source returns `keychain-value` with origin `keychain`

#### Scenario: Locked keychain is missing
- **WHEN** the environment has no `DOCS_TOKEN` and the keychain read throws
- **THEN** the source returns nothing and one `warn` entry naming `DOCS_TOKEN` is logged

#### Scenario: Locked keychain warns once per variable
- **WHEN** the keychain read throws for every name, and the source is asked for `DOCS_TOKEN` three times and `API_KEY` once
- **THEN** exactly two `warn` entries are logged, one naming `DOCS_TOKEN` and one naming `API_KEY`

### Requirement: Project opt-in
A library server SHALL reach no project until the project opts in. A project SHALL be able to opt in to a server, optionally limited to a non-empty subset of `SESSION_ROLES` and a non-empty subset of `PHASE_KINDS`, change those limits, and opt out. Opting in for an unknown project MUST fail with `project-not-found`, for an unknown server with `server-not-found`, and with an unknown role or phase kind or an empty limit list with `invalid-setting`; a failed call MUST leave the opt-ins unchanged.

#### Scenario: Default is off
- **WHEN** server `docs` is added and project `p1`'s view of the library is listed
- **THEN** `docs` is listed with no opt-in for `p1`

#### Scenario: Unknown project is refused
- **WHEN** project `nope`, which the project directory does not know, opts in to `docs`
- **THEN** the result is an error with code `project-not-found`

#### Scenario: Empty role limit is refused
- **WHEN** project `p1` opts in to `docs` with roles `[]`
- **THEN** the result is an error with code `invalid-setting`, and `p1` has no opt-in for `docs`

#### Scenario: Opt-out
- **WHEN** project `p1` opts in to `docs` and then opts out
- **THEN** `p1`'s view lists `docs` with no opt-in

### Requirement: Start check
Checking a server SHALL resolve its variables, start it through the `McpProbe` port with its resolved transport, and list its tools within the check timeout (15 seconds unless configured). The SDK probe SHALL arm that deadline through the `Timers` port, the runtime's timers unless the probe is given others. The outcome (`ok`, `missing-variable`, `start-failed`, `timeout` or `protocol-error`), a masked message, the tools' names and descriptions, the resolution of each declared variable in declaration order (`environment`, `keychain` or `missing`, from the origin the secret source reports; never the value), and the check time SHALL be stored on the server; a failed check MUST keep no tool list. A check stored before variable resolutions were recorded SHALL read with an empty resolution list. Checking an unknown server MUST fail with `server-not-found`.

#### Scenario: Check lists tools
- **WHEN** the fake probe reports tools `search` and `fetch` for server `docs` and `docs` is checked
- **THEN** the stored check is `ok` with tools `search` and `fetch` and their descriptions, at the clock's time

#### Scenario: Check records variable resolutions
- **WHEN** server `docs` declares `DOCS_TOKEN` and `DOCS_URL`, the secret source returns `DOCS_TOKEN` from `environment` and `DOCS_URL` from `keychain`, and `docs` is checked
- **THEN** the stored check lists `DOCS_TOKEN` as `environment` and `DOCS_URL` as `keychain`, and the library view of `docs` shows the same

#### Scenario: Check stored before resolutions were recorded
- **WHEN** a server row holds a check with no stored variable resolutions and the library is listed
- **THEN** the check is listed with an empty resolution list

#### Scenario: Stdio server checked through the SDK probe
- **WHEN** a stdio fixture MCP server that exposes tool `echo` and exits non-zero when `FIXTURE_TOKEN` is not `t` is checked through the SDK probe with `FIXTURE_TOKEN` resolved to `t`
- **THEN** the stored check is `ok` with tool `echo`

#### Scenario: Server that never answers
- **WHEN** a stdio fixture that never answers `initialize` is checked through the SDK probe, and the check deadline expires after the fixture has recorded its process id
- **THEN** the stored check is `timeout`, and the process id the fixture recorded is no longer alive

#### Scenario: Command that cannot start
- **WHEN** a stdio server whose command `/nonexistent/mcp-cmd` does not exist is checked through the SDK probe
- **THEN** the stored check is `start-failed` with a message naming the command

### Requirement: Check with a missing variable
When a declared variable has no value, the check outcome MUST be `missing-variable` naming every missing variable, the resolution of each missing variable MUST be `missing`, and the server MUST NOT be started.

#### Scenario: Missing variable
- **WHEN** `docs` declares `DOCS_TOKEN` and `DOCS_URL`, and the secret source knows neither, and `docs` is checked
- **THEN** the stored check is `missing-variable` naming `DOCS_TOKEN` and `DOCS_URL`, both resolutions are `missing`, and the probe was not called

### Requirement: Probe environment is confined
A stdio server started by the SDK probe MUST receive only the SDK's default inherited variables plus the server's resolved variables, never the rest of the daemon's environment.

#### Scenario: Daemon variable is not inherited
- **WHEN** the daemon environment holds `LIVESPEC_TELEMETRY_DSN` and `PATH`, and a stdio fixture that records its environment is checked with `FIXTURE_TOKEN` resolved
- **THEN** the recorded environment has `PATH` and `FIXTURE_TOKEN` and no `LIVESPEC_TELEMETRY_DSN`

### Requirement: Runtime tool inventory
The library SHALL record, per agent, the runtime's own MCP servers (each with its tool names) and extension tool names as last reported, replacing the agent's previous report and stamping the report time. Reporting for one agent MUST NOT change another agent's inventory.

#### Scenario: Report replaces the previous one
- **WHEN** agent `pi` reports servers `github` and `notes`, and then reports only `notes`
- **THEN** `pi`'s inventory lists only `notes`, with the second report's time

### Requirement: Runtime report validation
A reported runtime server name or tool name that is empty, contains `,` or `*`, or starts with `+` or `-` MUST be dropped from the stored report, because it would make the session's tool allowlist invalid for the agent adapter. Each dropped name SHALL be logged as one `warn` entry with the agent id and the name; the valid names of the same report MUST still be stored. A server whose name is dropped is dropped with its tools.

#### Scenario: Invalid names are dropped
- **WHEN** agent `pi` reports servers `notes` and `bad,name`, and extension tools `web_search`, `*` and `-x`
- **THEN** `pi`'s inventory lists server `notes` and tool `web_search` only, and three `warn` entries name `bad,name`, `*` and `-x` with agent `pi`

#### Scenario: Planned allowlist stays valid
- **WHEN** agent `pi` reported a server named `a,b` and a session of a project of `pi` is planned
- **THEN** no allowlist or exclude-list entry contains `,`

### Requirement: Forge and git flag
A runtime MCP server SHALL be flagged when its name, split on characters other than letters and digits and compared case-insensitively, has a part equal to `git`, `github`, `gh`, `gitlab`, `gitea`, `forgejo`, `codeberg` or `bitbucket`. A flag MUST NOT deny the server by itself.

#### Scenario: Forge names are flagged
- **WHEN** agent `pi` reports servers `github`, `GitLab-MCP`, `mcp_git`, `digital` and `notes`
- **THEN** the inventory flags `github`, `GitLab-MCP` and `mcp_git`, and not `digital` or `notes`

#### Scenario: Flag is not a denial
- **WHEN** agent `pi` reports server `github` with no denial, and a session is planned
- **THEN** the allowlist contains `mcp__github__*` and the exclude list does not

### Requirement: Runtime deny list
A project SHALL be able to deny a runtime MCP server or a runtime tool for every role or for one role, and to remove that denial. A tool name may be an extension tool or `mcp__<server>__<tool>`. A denial MAY name an item not currently reported and MUST survive later reports. Denying twice SHALL keep one entry.

#### Scenario: Denial survives a new report
- **WHEN** project `p1` denies server `github`, and agent `pi` then reports a new inventory with `github`
- **THEN** `p1`'s view of `pi`'s inventory shows `github` denied for every role

### Requirement: Denial validation
A denied name MUST be non-empty and MUST NOT contain `,` or `*` or start with `+` or `-`, and a denial's role MUST be one of `SESSION_ROLES`; otherwise the call MUST fail with `invalid-setting`. A denial for an unknown project MUST fail with `project-not-found`.

#### Scenario: Pattern is refused
- **WHEN** project `p1` denies the tool `mcp__github__*`
- **THEN** the result is an error with code `invalid-setting`

### Requirement: Session plan servers
For a session (project, agent, role, optional phase kind, base tools), the plan SHALL pass the project's opted-in servers whose role and phase limits admit the session (a phase limit excludes a session without a phase kind), sorted by name, with variables resolved. Variables MUST be resolved only for servers that are admitted and not denied. An unknown project MUST fail with `project-not-found`; planning MUST NOT write to the database.

#### Scenario: Only passed servers resolve variables
- **WHEN** project `p1` opted in to `docs` (variable `DOCS_TOKEN`) limited to role `implementer`, and a `reviewer` session is planned
- **THEN** the secret source was not asked for `DOCS_TOKEN`

#### Scenario: Server not opted in is not passed
- **WHEN** servers `docs` and `sentry` exist, project `p1` opted in only to `docs`, and a `main` session of `p1` is planned
- **THEN** the MCP servers are exactly `docs`, and neither list names `sentry`

#### Scenario: Role and phase limits
- **WHEN** project `p1` opted in to `docs` limited to role `implementer` and phase kind `build`, and sessions are planned for `implementer` in `build`, `implementer` in `review`, `implementer` without a phase kind, and `reviewer` in `build`
- **THEN** only the first session's MCP servers contain `docs`

#### Scenario: Variables are resolved
- **WHEN** an `http` server `sentry` declares `SENTRY_TOKEN` with header `Authorization: Bearer ${SENTRY_TOKEN}`, the secret source returns `abc`, and an opted-in session is planned
- **THEN** the passed `sentry` server has transport `http` and header `Authorization: Bearer abc`, and the allowlist contains `mcp__sentry__*`

### Requirement: Skipped project servers
The session plan MUST skip, and list with the reason, an opted-in server with a missing variable (`missing-variable`, naming the variables) or one whose name matches, by name alone and whether or not any runtime reported it, a server denial that applies to the session's role (`denied`); skipping MUST NOT fail the plan. A tool denial of the form `mcp__<server>__<tool>` MUST NOT skip a passed server; that tool only goes to the exclude list.

#### Scenario: Missing variable skips the server
- **WHEN** project `p1` opted in to `docs` declaring `DOCS_TOKEN`, the secret source has no value for it, and a session is planned
- **THEN** the plan succeeds without `docs` in the MCP servers, and `skipped` holds `docs` with reason `missing-variable` naming `DOCS_TOKEN`

#### Scenario: Denied name skips the project server
- **WHEN** project `p1` opted in to server `notes` and denies the runtime server `notes` for every role, and a session is planned
- **THEN** `notes` is not in the MCP servers, `skipped` holds `notes` with reason `denied`, and the exclude list contains `mcp__notes__*`

#### Scenario: Role-limited denial skips only that role
- **WHEN** project `p1` opted in to server `notes` and denies the server `notes` for role `reviewer`, and `reviewer` and `main` sessions are planned
- **THEN** only the `main` session's MCP servers contain `notes`

#### Scenario: Tool denial on a project server
- **WHEN** project `p1` opted in to server `docs` and denies the tool `mcp__docs__delete` for every role, and a session is planned
- **THEN** `docs` is in the MCP servers, the allowlist contains `mcp__docs__*`, and the exclude list contains `mcp__docs__delete`

### Requirement: Session plan tool lists
The session plan SHALL return a tool allowlist and an exclude list:
- the allowlist is the base tools without denied tool names, then `mcp__<name>__*` for each passed server, then for each reported runtime server not denied, then each reported extension tool not denied, without duplicates;
- the exclude list holds every denied tool name and `mcp__<name>__*` for every denied server, for the session's role.

#### Scenario: Denied runtime tool is excluded from the allowlist
- **WHEN** agent `pi` reports extension tools `web_search` and `codemode`, project `p1` denies `web_search` for role `reviewer`, and `reviewer` and `main` sessions are planned with base tools `["read", "web_search"]`
- **THEN** the reviewer's allowlist is `read`, `codemode` and its exclude list holds `web_search`, while the main session's allowlist is `read`, `web_search`, `codemode` and its exclude list is empty

#### Scenario: Denied runtime server
- **WHEN** agent `pi` reports servers `github` and `notes`, and project `p1` denies `github` for every role
- **THEN** a planned session's allowlist contains `mcp__notes__*` and not `mcp__github__*`, and its exclude list contains `mcp__github__*`

#### Scenario: No runtime report
- **WHEN** agent `pi` has never reported, project `p1` opted in to `docs`, and a session is planned with base tools `["read"]`
- **THEN** the allowlist is `read`, `mcp__docs__*`

#### Scenario: Denial without a runtime report
- **WHEN** agent `pi` has never reported, project `p1` denies the server `github` and the tool `web_search` for every role, and a session is planned with base tools `["read", "web_search"]`
- **THEN** the allowlist is `read` and the exclude list holds `web_search` and `mcp__github__*`

### Requirement: Library list read
The library SHALL list every server, sorted by name, with its definition and last check, and, when a project is given, that project's opt-in with its role and phase limits (or none), using one query per table whatever the number of servers.

#### Scenario: One read with opt-ins
- **WHEN** servers `a`, `b` and `c` exist, project `p1` opted in to `b` limited to role `main`, and `p1`'s view is listed through a Kysely instance whose log hook counts executed queries
- **THEN** the list is `a`, `b`, `c` with only `b` opted in, limited to `main` with no phase limit, and the read issued at most two queries

### Requirement: Runtime tools list read
The library SHALL list, for a project and an agent, the agent's last reported servers and extension tools, each with its forge or git flag and the project's denials that apply to it (every role, or the denied roles), and the project's denials that match nothing reported, using one query per table.

#### Scenario: Inventory with denials
- **WHEN** agent `pi` reports server `github` and tool `web_search`, project `p1` denies `web_search` for roles `reviewer` and `verifier` and the tool `old_tool` for every role
- **THEN** `p1`'s view of `pi` shows `github` flagged and not denied, `web_search` denied for `reviewer` and `verifier`, and `old_tool` listed as a denial that matches nothing reported

### Requirement: Traced library commands
Each library command SHALL run in a span named `mcp_library.<command>`, whose attributes hold only names, counts and outcomes. A refused result SHALL be recorded as the span attribute `error.code`. A check that does not end `ok` SHALL be logged through the `Logger` at `warn` with the server name and the outcome.

#### Scenario: Refused opt-in is traced
- **WHEN** project `p1` opts in to an unknown server under a recording tracer
- **THEN** a span `mcp_library.optIn` ends with the attribute `error.code` set to `server-not-found`

### Requirement: Persistence and fakes
The library state SHALL be stored in the shared SQLite database through the `mcplibrary` migration set. The `fakes` entry SHALL provide an in-memory secret source (each value with an origin, `environment` unless given), an in-memory keychain, a scripted probe and an in-memory project directory. The `testing` entry SHALL provide the secret source contract suite, and the environment-then-keychain source and the in-memory secret source SHALL both pass it.

#### Scenario: State survives a rebuild
- **WHEN** under a manual clock a server is added, checked, opted in by `p1` and a denial is recorded, and the service is rebuilt on the same database
- **THEN** the library view of `p1` and the runtime view are equal to those before the rebuild

#### Scenario: Secret sources behave alike
- **WHEN** the secret source contract suite runs against the in-memory source and the environment-then-keychain source
- **THEN** both pass, each returning a known name's value with an origin and nothing for an unknown or empty name

#### Scenario: In-memory source with a given origin
- **WHEN** the in-memory secret source is built with `DOCS_TOKEN` as `{ value: "v", origin: "keychain" }` and `API_KEY` as `"k"`
- **THEN** it returns `v` with origin `keychain` and `k` with origin `environment`

### Requirement: Probe process that cannot be killed
When a stdio server has to be killed after its check, a process that is already gone is not a failure. Any other error SHALL be logged as a warning with the server name and the error code, and MUST NOT change the outcome of the check.

#### Scenario: Process already gone
- **WHEN** the process of a checked server ended before it is killed
- **THEN** nothing is logged

#### Scenario: Kill refused
- **WHEN** killing the process of server `docs` fails with `EPERM`
- **THEN** one warning names `docs` and `EPERM`, and the outcome is the one the check reached
