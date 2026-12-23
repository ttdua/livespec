## ADDED Requirements

### Requirement: No unwrap or expect in Rust production code
`task lint:rust` SHALL refuse every call of `unwrap`, `expect`, `unwrap_err` and `expect_err` on an `Option` or `Result` in production Rust code, constant expressions included, and an attribute in the source MUST NOT lift the rule. Production code is everything under `crates/*/src/` outside items marked exactly `#[cfg(test)]`, including binaries that only tests use, and `crates/*/build.rs`. Test code, meaning `#[cfg(test)]` items and `crates/*/tests/`, SHALL stay free of the rule and still pass Clippy without warnings.

#### Scenario: Unwrap in production code fails lint
- **WHEN** a production Rust file gains a call of `.unwrap()` or `.expect("...")`, in a function or in the initializer of a `const` or `static`, and `task lint:rust` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Unwrap in test code passes
- **WHEN** a `#[cfg(test)]` module or a file under `crates/<name>/tests/` calls `.unwrap()` and `task lint:rust` runs
- **THEN** the command does not report it

#### Scenario: Suppressed unwrap still fails
- **WHEN** a production function calls `.unwrap()` under `#[allow(clippy::unwrap_used)]` or `#[expect(clippy::unwrap_used)]` and `task lint:rust` runs
- **THEN** the command exits with a non-zero status

### Requirement: No lint attributes in Rust production code
`task lint:rust` SHALL refuse every attribute that switches a lint off in production Rust code: `allow` and `expect`, as an outer or inner attribute, also through `cfg_attr` whatever its condition. Test code, including the files of a `#[cfg(test)]` module, SHALL stay free of the rule. The file of a `#[cfg(test)]` module that has a `path` attribute or is declared inside a block counts as production code, so that the check can report too much but never skips a production file.

#### Scenario: Lint attribute in production code fails lint
- **WHEN** a production Rust file holds `#[allow(dead_code)]`, `#![allow(dead_code)]`, `#[expect(dead_code)]` or `#[cfg_attr(unix, allow(dead_code))]` and `task lint:rust` runs
- **THEN** the command exits with a non-zero status and names the file, the line and the attribute

#### Scenario: Lint attribute in test code passes
- **WHEN** an item under `#[cfg(test)]`, the file of a `#[cfg(test)] mod name;` module or a file under `crates/<name>/tests/` holds `#[allow(dead_code)]` and `task lint:rust` runs
- **THEN** the command does not report it

#### Scenario: Text that mentions an attribute passes
- **WHEN** a comment or a string in a production Rust file contains `#[allow(dead_code)]` and `task lint:rust` runs
- **THEN** the command does not report it

### Requirement: Lint and format checks
The repository SHALL lint JavaScript and TypeScript files with `bun lint` and check formatting with `bun fmt`, and a lint error or an unformatted file outside the exclusions below MUST fail the respective command. `.svelte` files are format-checked as a whole, and their script blocks are linted. Rules that need type information do not run in those script blocks, a limit of `bun lint`; a repository test SHALL pin the limit so that its end is noticed.

The exclusions are exactly these, and a repository test SHALL compare both lists with the configuration:

- lint and format: `packages/adapter-bun/`, as `adapter-bun-fork` specifies, and the deliberately broken test inputs `tests/repo/fixtures/remote-files/` and `tests/repo/fixtures/typecheck-error/`;
- lint only: the test inputs `tests/repo/fixtures/lint/`;
- format only: `docs/`, `openspec/`, `LICENSE.md`, the vendored `packages/packs/bundled/`, and the test inputs `packages/durable-docs/tests/domain/fixtures/` and `packages/forge/tests/fixtures/`.

They SHALL be declared only in the root configuration: `.oxlintrc.json` for lint and `bunfig.toml` for format. The root `bunfig.toml` MUST hold a `[fmt]` section and no `[lint]` section, which would override `.oxlintrc.json`. The repository MUST NOT contain another file that configures or narrows either check: a second `bunfig.toml`, a second oxlint configuration, any oxfmt configuration, a Prettier configuration (also as a `prettier` key in a `package.json`), `.prettierignore` or `.eslintignore`. The repository uses neither Prettier nor ESLint; these files are refused only because `bun lint` and `bun fmt` read them. `.editorconfig` is allowed: it can change style but cannot skip a file. The configurations under `tests/repo/fixtures/lint-config/` are allowed: repository tests pass them explicitly, and no check discovers them.

Every rule in the lint configuration MUST run: a configured rule that the linter does not support fails the repository tests. The lint result MUST NOT depend on whether a typecheck or a build ran before. The repository MUST NOT depend on `oxlint`, `oxlint-tsgolint` or `oxfmt`.

The relaxed lint rules for test code SHALL be selected by folder, never by a file name or folder name that can occur under `src/`: every file under `packages/*/src` and `apps/*/src`, except the exempt `packages/adapter-bun`, gets the production rules. The repository's own lint plugin SHALL refuse test code there with the rule `livespec/no-test-code-in-src`: a JavaScript or TypeScript file whose name or folder marks it as test code (`*.test.*`, `*.spec.*`, `*.fake.*`, `fake.*`, `testing.*`, `testkit.*`, `test-support.*`, `*-test-kit.*`, or a folder named `test`, `tests`, `testing`, `fakes` or `test-support`), and any import or re-export of `bun:test`. The message MUST name the folder the code belongs in.

#### Scenario: Lint error fails lint
- **WHEN** a TypeScript file outside the lint exclusions contains a lint error and `task lint:ts` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Unformatted file fails format check
- **WHEN** a TypeScript or JSON file outside the format exclusions is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command exits with a non-zero status and lists the file

#### Scenario: Docs and license are not format-checked
- **WHEN** a Markdown file under `docs/` or `openspec/`, or `LICENSE.md`, is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command does not report that file

#### Scenario: Lint error in a component script fails lint
- **WHEN** the `<script lang="ts">` block of a `.svelte` file contains a lint error and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Type-aware rules do not run in a component script
- **WHEN** the same script, holding a promise nobody awaits and a non-null assertion, is linted as a `.ts` file and as the script of a `.svelte` file
- **THEN** both files are reported for the assertion and only the `.ts` file for the promise

#### Scenario: Unformatted component fails format check
- **WHEN** a `.svelte` file is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command exits with a non-zero status and lists the file

#### Scenario: Format command writes components
- **WHEN** a `.svelte` file is not formatted and `task fmt` runs
- **THEN** the file is formatted and `task lint:format` no longer lists it

#### Scenario: Vendored pack text is not format-checked
- **WHEN** a file under `packages/packs/bundled/` is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command does not report that file

#### Scenario: Stray configuration file is refused
- **WHEN** a package gains its own `.oxlintrc.json` or `bunfig.toml`, or a file such as `.oxfmtrc.json`, `.prettierrc`, `.prettierignore` or `.eslintignore` is added anywhere, and `task test:unit` runs
- **THEN** a repository test fails and names the file

#### Scenario: Lint section in bunfig.toml is refused
- **WHEN** the root `bunfig.toml` gains a `[lint]` section and `task test:unit` runs
- **THEN** a repository test fails

#### Scenario: Unnamed exclusion is refused
- **WHEN** an ignore pattern that the requirement does not name is added to `.oxlintrc.json` or `bunfig.toml` and `task test:unit` runs
- **THEN** a repository test fails and shows the pattern

#### Scenario: Format command leaves excluded files alone
- **WHEN** files under `packages/adapter-bun/` and `packages/packs/bundled/` are not formatted per `bun fmt` and `task fmt` runs
- **THEN** those files are unchanged

#### Scenario: No oxc packages
- **WHEN** `task test:unit` reads every `package.json`
- **THEN** a repository test fails if any declares `oxlint`, `oxlint-tsgolint` or `oxfmt`

#### Scenario: Every configured rule runs
- **WHEN** `task test:unit` runs
- **THEN** a repository test asks the linter which configured rules do not run and fails if there is any

#### Scenario: Lint result does not depend on an earlier typecheck
- **WHEN** `task lint:ts` runs right after `bun install` on a clean clone, and again after `task lint:types` has checked every project
- **THEN** both runs report no finding

#### Scenario: A file name does not relax the rules
- **WHEN** `packages/<name>/src/harness.ts` uses a non-null assertion and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Test file in a production folder is refused
- **WHEN** a file `packages/<name>/src/x.test.ts`, `packages/<name>/src/testing/x.ts` or `apps/web/src/lib/fakes/x.ts` exists and `task lint:ts` runs
- **THEN** the command exits with a non-zero status, names the file and says which folder it belongs in

#### Scenario: Test runner import in a production folder is refused
- **WHEN** a file under `packages/*/src` or `apps/*/src` with an ordinary name imports, dynamically imports or re-exports from `bun:test` and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Commit with a test in a production folder is stopped
- **WHEN** the hooks are installed, a contributor stages `packages/<name>/src/x.test.ts` and runs `git commit`
- **THEN** the `pre-commit` hook fails and no commit is created

#### Scenario: Test code stays free in its own folder
- **WHEN** a file under `packages/<name>/tests/` uses a non-null assertion and imports `bun:test`, and `task lint:ts` runs
- **THEN** the command does not report that file

## MODIFIED Requirements

### Requirement: Single quality command
The root `Taskfile.yml` SHALL provide `task check`, which runs, in this order, `task lint` (typecheck, TypeScript lint, format check, Rust fmt, clippy and production rules, Go fmt and vet), `task test` (package tests, Rust tests, Go tests) and `task build:web`, stops at the first failing step and exits with a non-zero status when any step fails. The root `package.json` MUST NOT declare `scripts`; repository commands live only in `Taskfile.yml`.

#### Scenario: Clean clone passes check
- **WHEN** a contributor runs `bun install && task check` on a clean clone
- **THEN** every step runs and the command exits with status 0

#### Scenario: Any failing step fails check
- **WHEN** any one of typecheck, lint, format check, tests or build fails
- **THEN** `task check` exits with a non-zero status

#### Scenario: Later steps do not run after a failure
- **WHEN** the typecheck step fails
- **THEN** `task check` does not run tests or build

#### Scenario: No root package scripts
- **WHEN** the repository tests read the root `package.json`
- **THEN** it has no `scripts` field

## REMOVED Requirements

### Requirement: Lint and format

**Reason**: `.svelte` files are now format-checked and exclusions have one home. Replaced by *Lint and format checks*, which replaces the scenario *Unformatted component is not reported* with *Unformatted component fails format check*; every other scenario is kept; *Lint error fails lint* and *Unformatted file fails format check* now refer to the named exclusions, and *Test code stays free in its own folder* no longer names `packages/adapter-bun/test/`, because the whole package is exempt.

**Migration**: run `task fmt` once on open branches.
