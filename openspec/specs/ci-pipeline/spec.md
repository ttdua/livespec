# ci-pipeline Specification

## Purpose

Defines how repository commands, git hooks and CI fit together: one `Taskfile.yml` as the home of every command, local git hooks as the quality gate, OS-specific tests, and the end-to-end workflow that runs after merge to `main`.

## Requirements

### Requirement: Task command surface
The repository root SHALL contain a `Taskfile.yml` (go-task, `version: '3'`) that is the only home of repository commands for local work, git hooks and CI. Every task MUST have a `desc` or be `internal`, and each command MUST run with `errexit`, `nounset` and `pipefail`. Hooks, `e2e.yml` and any pull request workflow MUST call `task <name>` instead of inlining the commands; the release workflow's cross-compilation, smoke and packaging steps are release-only and stay in `pi-acp-release.yml`.

#### Scenario: Grouped tasks are listed
- **WHEN** a contributor runs `task` with no arguments
- **THEN** it lists every public task with its description, including each umbrella task and its `:` leaves

#### Scenario: Umbrella runs its group
- **WHEN** `task lint` runs and `lint:rust` fails while the other leaves pass
- **THEN** `task lint` exits with a non-zero status and names the failing leaf

#### Scenario: Taskfile shape is guarded
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts the umbrella and leaf task names, that each has a `desc` or is `internal`, the strict shell settings, and that no step of `e2e.yml` runs `bun run`, `bun test`, `bunx`, `cargo` or `go` directly

### Requirement: Grouped task names
Task names SHALL be grouped with `:` by purpose. The umbrella tasks `fmt`, `lint`, `test`, `e2e` and `build` SHALL run their leaves: `fmt:ts`, `fmt:rust`, `fmt:go`; `lint:types`, `lint:ts`, `lint:format`, `lint:rust`, `lint:go`, `lint:exceptions`; `test:unit`, `test:rust`, `test:go`; `e2e:technical:replay`, `e2e:journeys:replay`; `build:web`, `build:pi-acp`. The Taskfile SHALL also provide `test:os`, `test:macos`, `e2e:journeys:record`, `e2e:technical:record`, `test:smoke`, `dev:web`, `check`, `setup` and a `default` task that lists the tasks.

#### Scenario: Leaves are callable on their own
- **WHEN** a contributor runs `task lint:rust`
- **THEN** only the Rust format check and Clippy run

#### Scenario: Exception check is its own leaf
- **WHEN** a contributor runs `task lint:exceptions`
- **THEN** only the check of `lint/exceptions.json` runs, for every language

### Requirement: Parallel unit tests
`task test:unit` SHALL build the web app once before the tests and then run `bun test --parallel`, so test files run in parallel worker processes. Tests that need the compiled server SHALL use that build. Independent long-waiting cases in one file MAY run with `test.concurrent`; no test is skipped, moved out of `task test` or shortened to gain speed.

#### Scenario: Parallel run passes
- **WHEN** `task test:unit` runs three times in a row on a clean worktree
- **THEN** each run passes with the same test count as a serial `bun test`

#### Scenario: Unit task shape is guarded
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that `test:unit` depends on `build:web`, runs `bun test --parallel=<workers>` with the worker count from `LIVESPEC_TEST_WORKERS` or half the online cores, and never uses a bare `--parallel`

### Requirement: Test worker cap
The `bun test` worker count of `task test:unit` SHALL default to half the online CPU cores (at least 1), leaving headroom for other work on the machine, and `LIVESPEC_TEST_WORKERS` SHALL override it.

#### Scenario: Worker count can be overridden
- **WHEN** `task test:unit` runs with `LIVESPEC_TEST_WORKERS=3`
- **THEN** `bun test` runs with three workers

### Requirement: Hook-safe test environment
The test tasks (`test:unit`, `test:rust`, `test:go`, `test:os`) SHALL run their commands with every `GIT_*` variable removed from the environment, so that tests that spawn git never act on the repository a git hook runs in. Test helpers that spawn git with an environment derived from `process.env` SHALL also drop every `GIT_*` variable.

#### Scenario: Pre-push tests leave the pushing repository alone
- **WHEN** `task test:unit` runs with `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE` pointing at a canary repository, as git sets them for a hook
- **THEN** the run passes and the canary's config, refs, index and working tree are unchanged

#### Scenario: Git helper drops inherited git variables
- **WHEN** a repository test scans the git-spawning test helpers
- **THEN** every helper that spreads `process.env` into a git child's environment removes the `GIT_*` keys, and the scan fails naming any helper that does not

### Requirement: Fast type check
`task lint:types` SHALL check each plain TypeScript project (the root project, `scripts/design`, `crates/pi-acp`) with `bun check` and the web app with `svelte-check` on TypeScript 7.1, as parallel leaves, and MUST fail on any type error either reports. Every type check SHALL be a full check, never an incremental one.

#### Scenario: Type error fails the fast check
- **WHEN** a `.ts` file in a plain TypeScript project contains a type error and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Web check runs on TypeScript 7.1
- **WHEN** a `.svelte` component contains a type error and a Svelte compiler warning and `task lint:types:web` runs
- **THEN** the output names TypeScript 7.1, reports both findings with the component's path, and the command exits with a non-zero status

#### Scenario: Type checks are full checks
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that no type check command uses an incremental mode

### Requirement: Skipped when unchanged
Leaf tasks of `lint:types`, the language lints `lint:ts`, `lint:rust` and `lint:go`, and `build:web` SHALL declare the files they read as `sources` so that go-task skips a leaf whose inputs did not change. The sources of the `lint:types` leaves and `build:web` SHALL include `bun.lock` and their tsconfig files. The sources of a language lint SHALL include every tracked file of its language that it checks, its tool configuration, its dependency lockfile, `Taskfile.yml`, and every file that its language embeds from elsewhere in the repository. The files of `lint:ts` are the script, Svelte and JSON files outside `.e2e/`, except the JSON files in `docs/` and `openspec/`; those of `lint:rust` are everything under `crates/`; those of `lint:go` are everything in the Go module.

A `lint:types` leaf or language lint SHALL be skipped only when its inputs are the same as at its last run that finished successfully; a run that failed or was stopped, even by a kill signal, MUST NOT count. A language lint that runs SHALL check all files of its language, not only the changed ones. `lint:format` and `lint:exceptions` SHALL run on every `task lint`.

The checksum state and the record of successful runs SHALL live under the gitignored `.task/` directory. `AGENTS.md` SHALL tell contributors that unchanged lints are skipped and how to force one after a toolchain upgrade.

#### Scenario: Unchanged leaf is skipped
- **WHEN** `task lint:types` runs twice with no file change in between
- **THEN** the second run skips every `lint:types` leaf as up to date

#### Scenario: Documentation change runs no language lint
- **WHEN** `task lint` has passed, only a Markdown file outside `crates/` changes, and `task lint` runs again
- **THEN** `lint:ts`, `lint:rust` and `lint:go` are skipped, and `lint:format` and `lint:exceptions` run

#### Scenario: Change runs the lint of its language
- **WHEN** all language lints have passed and one file of a single language is changed, added, deleted or renamed
- **THEN** the lint of that language runs all of its commands, a TypeScript file outside `crates/` that Rust does not embed runs neither `lint:rust` nor `lint:go`, and a Rust or Go file does not run `lint:ts`

#### Scenario: Embedded file runs the Rust lint
- **WHEN** `lint:rust` has passed and a file outside `crates/` that Rust code embeds changes
- **THEN** `lint:rust` runs

#### Scenario: Failed lint runs again
- **WHEN** a `lint:types` leaf or language lint fails and runs again with no file change in between, whether or not the files were committed meanwhile
- **THEN** it runs and reports the problem again

#### Scenario: Killed lint runs again
- **WHEN** go-task is killed while a `lint:types` leaf or language lint runs, and the task runs again with no file change in between
- **THEN** it runs instead of being skipped

#### Scenario: Sources are guarded
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that each `lint:types` leaf and `build:web` lists its project directory, its tsconfig files and `bun.lock` in `sources`, that the sources of each language lint cover every tracked file of its language, its configuration, its lockfile, `Taskfile.yml` and every file embedded by Rust, and that `.task/` is gitignored

#### Scenario: Skipping is documented
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that `AGENTS.md` names `task --force lint:rust` and `task --force lint:go`

### Requirement: Local git hooks
The repository SHALL commit a `lefthook.yml` whose `pre-commit` hook runs `task fmt` (restaging the files it fixed) and then `task lint`, in that order and never in parallel, and whose `pre-push` hook runs `task test` and `task test:os`. `task setup` SHALL install the hooks with `lefthook install`. Lefthook and go-task SHALL be machine installs, not package dependencies, and `AGENTS.md` and `README.md` MUST tell contributors to install them and run `task setup` after cloning.

#### Scenario: Push runs the tests
- **WHEN** a contributor with the hooks installed runs `git push` and a package test fails
- **THEN** the push is aborted and the failing test is reported

#### Scenario: Unformatted file is fixed on commit
- **WHEN** a contributor with the hooks installed commits a TypeScript file that is lint-clean but not formatted
- **THEN** the hook formats and restages it and the commit succeeds

#### Scenario: Commit runs lint
- **WHEN** a contributor with the hooks installed commits a TypeScript file with a lint error
- **THEN** the commit is aborted and the lint error is reported

#### Scenario: Hook shape is guarded
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts the `pre-commit` commands `task fmt` then `task lint` run sequentially, the `pre-push` commands `task test` and `task test:os`, and that `setup` runs `lefthook install`

### Requirement: E2E after merge
`.github/workflows/e2e.yml` SHALL run on every push to `main` and on manual dispatch, never on pull requests, with non-cancelling concurrency. Its `technical` and `journeys` jobs SHALL run in parallel, call `task e2e:technical:replay` and `task e2e:journeys:replay`, install go-task through one shared composite action that pins its version, and upload their group's report directory when they fail. A final `e2e-ok` job SHALL need both, always run, and fail when either failed or was cancelled; the release preflight checks it.

#### Scenario: Merge to main runs e2e
- **WHEN** a commit is pushed to `main`
- **THEN** `e2e.yml` runs both e2e jobs and reports `e2e-ok`

#### Scenario: E2E workflow shape
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts the triggers, the concurrency, the two parallel jobs calling their `task` names through the shared go-task action, and that `e2e-ok` needs both and runs `always()`

### Requirement: Pinned CI actions
Every third-party action used by a workflow or composite action SHALL be pinned to a full commit SHA, and every job SHALL set `timeout-minutes` and run with the minimal `permissions` it needs: read-only at workflow level, with a job-level override only where a job needs more.

#### Scenario: Actions are SHA-pinned
- **WHEN** `task test:unit` runs
- **THEN** a repository test fails if any non-local `uses:` reference is not followed by a 40-character commit SHA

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
