## MODIFIED Requirements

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
