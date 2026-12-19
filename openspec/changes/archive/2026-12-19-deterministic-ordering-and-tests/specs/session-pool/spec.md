## MODIFIED Requirements

### Requirement: Session pool package
The workspace SHALL provide `@livespec/session-pool` with pure domain modules that import neither Kysely nor `@agentclientprotocol/sdk`, a SQLite store under the module migration set `sessions`, the session pool service, an `AgentSessionPort` adapter over ACP, a `fakes` entry with an in-memory session repository, and a `testing` entry with a scriptable fake ACP agent process (its command and arguments for a scenario file). The in-memory and SQLite repositories MUST pass the same repository contract tests, and the ACP adapter MUST pass the `AgentSessionPort` contract suite against the fake ACP agent. A scenario turn of the fake ACP agent MAY be held: `hold: true` SHALL end it on a control `finish` line or a cancel, and `hold: { steer: "<text>" }` SHALL end it right after the fake answers the first steering request whose prompt text contains `<text>` as a substring, or on a control `finish` line or a cancel. The fake MUST NOT end a held turn on a timer, a steering request without the text MUST NOT end the turn, and a scenario whose `hold` has any other value MUST be refused when the fake starts; a turn without `hold` is not held.

#### Scenario: Adapter passes the port contract
- **WHEN** the `AgentSessionPort` contract suite runs against the ACP adapter driving the fake ACP agent
- **THEN** every contract scenario passes

#### Scenario: Repositories agree
- **WHEN** the repository contract tests run against the in-memory and the SQLite session repositories
- **THEN** both pass

#### Scenario: Held turn ends on the named steer only
- **WHEN** a fake turn is held with `hold: { steer: "ci failed on main" }` and the adapter steers in `phase entry` and then `ci failed on main`
- **THEN** the turn is still running after the first steering answer, ends after the second, and the fake has received one `session/prompt`

#### Scenario: Old hold form is refused
- **WHEN** the fake ACP agent starts with a scenario whose turn has `hold: "steer"`
- **THEN** it exits with an error naming the invalid scenario, before answering `initialize`
