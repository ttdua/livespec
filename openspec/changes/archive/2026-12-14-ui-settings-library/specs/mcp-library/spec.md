## MODIFIED Requirements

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

### Requirement: Start check
Checking a server SHALL resolve its variables, start it through the `McpProbe` port with its resolved transport, and list its tools within the check timeout (15 seconds unless configured). The outcome (`ok`, `missing-variable`, `start-failed`, `timeout` or `protocol-error`), a masked message, the tools' names and descriptions, the resolution of each declared variable in declaration order (`environment`, `keychain` or `missing`, from the origin the secret source reports; never the value), and the check time SHALL be stored on the server; a failed check MUST keep no tool list. A check stored before variable resolutions were recorded SHALL read with an empty resolution list. Checking an unknown server MUST fail with `server-not-found`.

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
- **WHEN** a stdio fixture that never answers `initialize` is checked through the SDK probe with a timeout of 1500 ms
- **THEN** the stored check is `timeout`, and the process id the fixture recorded is no longer alive

#### Scenario: Command that cannot start
- **WHEN** a stdio server whose command `/nonexistent/mcp-cmd` does not exist is checked through the SDK probe
- **THEN** the stored check is `start-failed` with a message naming the command

### Requirement: Check with a missing variable
When a declared variable has no value, the check outcome MUST be `missing-variable` naming every missing variable, the resolution of each missing variable MUST be `missing`, and the server MUST NOT be started.

#### Scenario: Missing variable
- **WHEN** `docs` declares `DOCS_TOKEN` and `DOCS_URL`, and the secret source knows neither, and `docs` is checked
- **THEN** the stored check is `missing-variable` naming `DOCS_TOKEN` and `DOCS_URL`, both resolutions are `missing`, and the probe was not called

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
