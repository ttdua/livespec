## MODIFIED Requirements

### Requirement: Agent session lifecycle
`AgentSessionPort` SHALL create a session (agent, model, effort, working directory, role, tool allowlist, optional excluded tools, skill paths, MCP servers, an optional confinement of locked paths, writable folders, writable files, scratch folder and temporary folder, and an optional preamble that the agent receives ahead of the first Input of the session only, never on resume) returning the agent's own session id, resume a session from that id, set the effort for the next step, interrupt the running turn, close a session, and report its state (`idle`, `running` or `closed`). Closing a session that is still being created or resumed SHALL succeed and make that call fail with `closed`, with no agent session left open. Failures SHALL use only `not-found`, `closed`, `unavailable` and `failed`. Each MCP server of a request SHALL carry a required `transport` discriminant and be either an HTTP server (`transport: "http"`, `name`, `url`, optional `headers`) or a stdio server (`transport: "stdio"`, `name`, `command`, `args`, `env`); a server without `transport` MUST NOT type-check.

#### Scenario: Session with stdio and HTTP MCP servers
- **WHEN** a session is created with a stdio MCP server `docs` (`command` `/usr/local/bin/docs-mcp`, `args` `["--ro"]`, `env` `{ DOCS_TOKEN: "t" }`) and an HTTP MCP server `sentry` with URL `https://mcp.sentry.dev/mcp`
- **THEN** the in-memory fake records both servers with their transport and fields unchanged, and the session is `idle`

#### Scenario: Excluded tools and preamble are recorded
- **WHEN** a session is created with excluded tools `["write"]` and preamble `P`, and an Input `i-1` is delivered
- **THEN** the in-memory fake records the excluded tools and reports that `i-1` was received with preamble `P`, and a second Input is received without it

#### Scenario: Interrupt ends the turn
- **WHEN** a running session is interrupted
- **THEN** subscribers receive `turn-ended` with reason `interrupted` and the state becomes `idle`

#### Scenario: Resume keeps the agent session
- **WHEN** a session is created, closed and resumed with its agent session id
- **THEN** the resumed session is `idle` and reports the same agent session id

#### Scenario: Unknown session is not found
- **WHEN** an Input is delivered to a session id that was never created
- **THEN** the result is an error with code `not-found`

#### Scenario: Close ends the session
- **WHEN** an idle session is closed
- **THEN** its state is `closed` and subscribers receive `exited`

#### Scenario: Effort can be set on an open session
- **WHEN** the effort of an idle session is set to `high`
- **THEN** the call succeeds, and it fails with `closed` after the session is closed

#### Scenario: Close while the session is being created
- **WHEN** a session is closed while its creation has not been answered
- **THEN** the close succeeds, the creation fails with `closed`, and no session is open under that id

#### Scenario: Confinement is recorded
- **WHEN** a `scout` session is created with locked paths `["/p"]`, writable folders `["/p/app/target"]`, writable files `["/h/.cargo/.package-cache"]`, scratch folder `/p/.livespec/i/s` and temporary folder `/p/.livespec/i/s/tmp`
- **THEN** the in-memory fake records the confinement unchanged; the fake accepts a read-only role without one, because refusing it is the ACP adapter's rule
