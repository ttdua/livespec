## MODIFIED Requirements

### Requirement: Pull request OS tests
CI MUST NOT run formatting, lint, OS-neutral tests or builds on pull requests. `.github/workflows/ci.yml` SHALL run on pull requests with one `test-<os>` job per supported OS calling `task test:<os>` on that OS's runner, after installing `nono` at a pinned version with a pinned checksum, gated by path filters that cover at least the sandbox, build folder and agent session port code, their OS tests, the Taskfile, the lockfile and `.github/`, and a final `ci-ok` job that needs every other job, always runs, and fails when any of them failed or was cancelled.

#### Scenario: Workflow shape
- **WHEN** the repository tests read `.github/workflows/`
- **THEN** the workflow set is `ci.yml`, `e2e.yml` and `pi-acp-release.yml`, only `ci.yml` triggers on `pull_request`, its `test-macos` job installs `nono` through a local action that pins a version and a SHA-256 checksum and runs `task test:macos` on a macOS runner, and `ci-ok` needs every other job and runs `always()`

#### Scenario: Unrelated change skips the macOS job
- **WHEN** a pull request changes only `README.md`
- **THEN** `test-macos` is skipped and `ci-ok` succeeds

#### Scenario: Sandbox change runs the macOS job
- **WHEN** a pull request changes a file under `packages/session-pool/`
- **THEN** `test-macos` runs
