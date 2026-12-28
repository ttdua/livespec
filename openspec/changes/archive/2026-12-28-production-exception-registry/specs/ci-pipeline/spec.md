## MODIFIED Requirements

### Requirement: Grouped task names
Task names SHALL be grouped with `:` by purpose. The umbrella tasks `fmt`, `lint`, `test`, `e2e` and `build` SHALL run their leaves: `fmt:ts`, `fmt:rust`, `fmt:go`; `lint:types`, `lint:ts`, `lint:format`, `lint:rust`, `lint:go`, `lint:exceptions`; `test:unit`, `test:rust`, `test:go`; `e2e:technical:replay`, `e2e:journeys:replay`; `build:web`, `build:pi-acp`. The Taskfile SHALL also provide `test:os`, `test:macos`, `e2e:journeys:record`, `e2e:technical:record`, `test:smoke`, `dev:web`, `check`, `setup` and a `default` task that lists the tasks.

#### Scenario: Leaves are callable on their own
- **WHEN** a contributor runs `task lint:rust`
- **THEN** only the Rust format check and Clippy run

#### Scenario: Exception check is its own leaf
- **WHEN** a contributor runs `task lint:exceptions`
- **THEN** only the check of `lint/exceptions.json` runs, for every language
