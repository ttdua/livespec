## MODIFIED Requirements

### Requirement: Changes package
The repository SHALL contain the workspace package `@livespec/changes` at `packages/changes`, following the workspace package conventions, with a root entry (domain types and rules, service, ports, migrations, SQLite repository), `@livespec/changes/fakes` (in-memory repository and fakes of every port) and `@livespec/changes/testing` (contract suites). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (the item source type, from its server entry), `@livespec/store`, `kysely` and `valibot`; `@livespec/packs` MAY be a development dependency used only by tests; it MUST NOT import `@livespec/di`.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `fakes` and `testing` entries
- **THEN** each import succeeds, the package declares no runtime dependency outside the five allowed, and no non-test module imports `@livespec/packs`

## ADDED Requirements

### Requirement: Change item source
The package SHALL provide an item source of kind `change` for the reference index that handles every `change.*` event and indexes the change with its id, its version, its name as title, the summary of its context package as text, its state and the open flag set while it is not closed. The state SHALL be `not started` before Start, `paused` while paused, `phase <phase id>` while started and not paused, and `merged` or `abandoned` once closed.

#### Scenario: Started change is indexed with its phase
- **WHEN** change `per-ip-cap` is created and started into phase `define` with the item source attached
- **THEN** the index has `per-ip-cap` with kind `change`, its latest version, state `phase define` and the open flag true

#### Scenario: Not started and paused states
- **WHEN** a change is created, then started and paused, with the item source attached
- **THEN** the index state is `not started` after the creation and `paused` after the pause

#### Scenario: Merged change is indexed closed
- **WHEN** a started change is merged, and another is abandoned, with the item source attached
- **THEN** the index has them with states `merged` and `abandoned` and the open flag false
