## ADDED Requirements

### Requirement: Build mode falls back to the rules
The composition root's `BuildModeAdvisor` SHALL answer with the decider rules, source `rules`, when the project or the deciders cannot be asked, when the decision is refused, and when every asked decider failed. In each case it SHALL log one warning with the project, change and unit ids and a code. The warning MUST NOT hold an error message. A decider list without an enabled entry is not a failure and MUST NOT give a warning.

#### Scenario: Failing decider is logged
- **WHEN** the decider list throws while the build mode of a unit is decided
- **THEN** the answer comes from the rules with source `rules`, and one warning has the ids, code `threw` and the error name

#### Scenario: Refused decision is logged
- **WHEN** the decider list answers with the error `store-failed`
- **THEN** the answer comes from the rules, and one warning has the ids and code `store-failed`

#### Scenario: Every decider failed
- **WHEN** the decider list answers with source `rules` after its entries `e1` and `e2` failed
- **THEN** one warning has code `no-answer` and names `e1` and `e2`

#### Scenario: No decider is enabled
- **WHEN** the decider list answers with source `rules` and no failed entry
- **THEN** the answer comes from the rules and nothing is logged

## MODIFIED Requirements

### Requirement: Composition failure cleanup
If building the app container fails, the composition root MUST close the adapters it already created and reject with the original error. A clean-up step that fails SHALL be reported on stderr with its name, and MUST NOT replace the original error or stop the other steps.

#### Scenario: Failed build closes what was opened
- **WHEN** building the container fails after the store was opened, because `<data dir>/logs` exists as a regular file
- **THEN** the store is closed and the build rejects with the original error

#### Scenario: Failed clean-up is reported
- **WHEN** building the container fails with error `E` and disposing an adapter it already created fails too
- **THEN** the build rejects with `E` and stderr gets one line that names the clean-up step

### Requirement: Request scope per HTTP request
The web application's server `handle` hook SHALL create a `request` scope from the app container for every request, expose it as `event.locals.scope`, and dispose it after the response is produced, also when the handler throws. When the handler threw and the disposal fails too, the handler's error SHALL win and the disposal failure SHALL be logged as a warning with the route id. Remote functions and other request handlers SHALL obtain services through `event.locals.scope`.

#### Scenario: Request service resolves in a remote function
- **WHEN** a request reaches a route whose server code resolves a request-scoped service from `event.locals.scope`
- **THEN** it receives an instance created for that request

#### Scenario: Request scope disposed after the response
- **WHEN** a request that created a disposable request-scoped instance completes, normally or with an error
- **THEN** that instance has been disposed

#### Scenario: Scopes are not shared between requests
- **WHEN** two requests each resolve the same request-scoped token
- **THEN** they receive different instances

#### Scenario: Failed disposal after a handler error
- **WHEN** a handler throws `E` and disposing its request scope fails
- **THEN** the request rejects with `E`, and one warning names the route id and the error name, without an error message
