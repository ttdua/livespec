## MODIFIED Requirements

### Requirement: Grouped task names
Task names SHALL be grouped with `:` by purpose. The umbrella tasks `fmt`, `lint`, `test`, `e2e` and `build` SHALL run their leaves: `fmt:ts`, `fmt:rust`, `fmt:go`; `lint:types`, `lint:ts`, `lint:format`, `lint:rust`, `lint:go`; `test:unit`, `test:rust`, `test:go`; `e2e:technical:replay`, `e2e:journeys:replay`; `build:web`, `build:pi-acp`. The Taskfile SHALL also provide `test:os`, `test:macos`, `e2e:journeys:record`, `e2e:technical:record`, `test:smoke`, `dev:web`, `check`, `setup` and a `default` task that lists the tasks.

#### Scenario: Leaves are callable on their own
- **WHEN** a contributor runs `task lint:rust`
- **THEN** only the Rust format check, Clippy and the check for lint attributes in Rust production code run

### Requirement: E2E after merge
`.github/workflows/e2e.yml` SHALL run on every push to `main` and on manual dispatch, never on pull requests, with non-cancelling concurrency. Its `technical` and `journeys` jobs SHALL run in parallel, call `task e2e:technical:replay` and `task e2e:journeys:replay`, install go-task through one shared composite action that pins its version, and upload their group's report directory when they fail. A final `e2e-ok` job SHALL need both, always run, and fail when either failed or was cancelled; the release preflight checks it.

#### Scenario: Merge to main runs e2e
- **WHEN** a commit is pushed to `main`
- **THEN** `e2e.yml` runs both e2e jobs and reports `e2e-ok`

#### Scenario: E2E workflow shape
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts the triggers, the concurrency, the two parallel jobs calling their `task` names through the shared go-task action, and that `e2e-ok` needs both and runs `always()`
