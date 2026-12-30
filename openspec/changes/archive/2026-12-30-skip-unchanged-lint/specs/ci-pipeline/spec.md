## MODIFIED Requirements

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
