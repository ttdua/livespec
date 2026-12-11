## ADDED Requirements

### Requirement: Remote functions follow the platform rules
Live queries of the shell and dialogs SHALL yield only versions or counts, resolve services from the app scope and stay open while idle, and each remote call MUST be traced as `remote:<file>/<name>`.

#### Scenario: Idle live stream keeps delivering
- **WHEN** the compiled binary holds a `waitingForYou` or `watchItems` stream open with no change for longer than the connection idle timeout and then the watched data changes
- **THEN** the stream delivers the new value on the same connection

#### Scenario: Dialog calls are traced
- **WHEN** a client calls `getItem` or opens `watchItems` on the compiled binary with telemetry on
- **THEN** the call has a span named `remote:<file>/<name>` and the live stream's span ends when the client closes the stream

### Requirement: Remote arguments and mutations follow the platform rules
Every argument of a shell or dialog remote function SHALL have a Valibot schema, and a schema used by more than one remote function MUST live in the feature's `schemas/` folder. A mutation MUST declare what it changed with `set`, `refresh` or `requested`, and one that changes data behind a live query MUST reconnect it.

#### Scenario: Shared project id schema
- **WHEN** `waitingForYou` or `getProject` receives a project id argument
- **THEN** both validate it with the same schema from `features/shell/schemas/`

### Requirement: Dialog requests do not grow with related rows
Opening a dialog SHALL make the same number of remote requests and the same number of item source `load` calls whatever the number of related rows of the item.

#### Scenario: One and twenty related rows
- **WHEN** a dialog opens for an item with 1 related row and again for an item with 20 related rows
- **THEN** both openings make the same number of remote requests and the same number of source `load` calls
