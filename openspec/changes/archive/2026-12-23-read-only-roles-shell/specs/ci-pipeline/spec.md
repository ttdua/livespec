## REMOVED Requirements

### Requirement: OS-specific tests

**Reason**: It specifies that no macOS-specific test exists yet, which this change ends.

**Migration**: *OS-specific test tasks* below replaces it. The task names and the behaviour on other systems stay the same.

### Requirement: Pull request workflow

**Reason**: Its only scenario states that no pull request workflow exists yet. The requirement itself asks for one as soon as an OS-specific test exists, and this change adds the first.

**Migration**: *Pull request OS tests* below keeps its rules and replaces the scenario.

## ADDED Requirements

### Requirement: Pull request OS tests
CI MUST NOT run formatting, lint, OS-neutral tests or builds on pull requests. `.github/workflows/ci.yml` SHALL run on pull requests with one `test-<os>` job per supported OS calling `task test:<os>` on that OS's runner, gated by path filters that cover at least the sandbox, checkout copy and agent session port code, their OS tests, the Taskfile, the lockfile and `.github/`, and a final `ci-ok` job that needs every other job, always runs, and fails when any of them failed or was cancelled.

#### Scenario: Workflow shape
- **WHEN** the repository tests read `.github/workflows/`
- **THEN** the workflow set is `ci.yml`, `e2e.yml` and `pi-acp-release.yml`, only `ci.yml` triggers on `pull_request`, its `test-macos` job runs `task test:macos` on a macOS runner, and `ci-ok` needs every other job and runs `always()`

#### Scenario: Unrelated change skips the macOS job
- **WHEN** a pull request changes only `README.md`
- **THEN** `test-macos` is skipped and `ci-ok` succeeds

#### Scenario: Sandbox change runs the macOS job
- **WHEN** a pull request changes a file under `packages/session-pool/`
- **THEN** `test-macos` runs

### Requirement: OS-specific test tasks
`task test` SHALL run only OS-neutral tests. macOS is the only supported OS for OS-specific tests: `test:macos` SHALL be limited to `darwin` and run only macOS-specific tests, and `test:os` SHALL run the OS-specific task of the current machine. macOS-specific test files SHALL be named so that `task test` does not pick them up. On a machine whose OS has no OS-specific task, `test:os` SHALL succeed and say so.

#### Scenario: Other OS has no OS-specific task
- **WHEN** `task test:os` runs on Linux
- **THEN** it exits with status 0 and prints that there are no OS-specific tests for `linux`

#### Scenario: macOS tests run the real sandbox
- **WHEN** `task test:os` runs on macOS
- **THEN** it runs the sandbox behaviour tests of `@livespec/session-pool` and fails when one of them fails

#### Scenario: Unit tests leave macOS tests out
- **WHEN** `task test:unit` runs on macOS
- **THEN** no macOS-specific test file is run
