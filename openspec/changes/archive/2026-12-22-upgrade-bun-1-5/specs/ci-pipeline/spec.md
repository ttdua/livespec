## MODIFIED Requirements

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
