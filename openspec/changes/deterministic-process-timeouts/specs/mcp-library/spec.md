## MODIFIED Requirements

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
