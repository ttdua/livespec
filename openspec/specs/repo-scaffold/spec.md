# repo-scaffold Specification

## Purpose

Defines the Bun monorepo foundation of the livespec workbench: the workspace layout and pinned toolchain, the single `task check` quality gate (hooks and CI are specified by `ci-pipeline`), contributor conventions, and the project license that every later change builds on.

## Requirements

### Requirement: Bun workspace layout
The repository SHALL be a Bun workspace whose root `package.json` declares the workspaces `apps/*` and `packages/*`, contains a web application at `apps/web` and at least one package under `packages/`, and declares Bun 1.5 or later as its package manager and required engine. Bun SHALL be the only package manager: the repository MUST NOT contain a lockfile of another package manager.

#### Scenario: Clean clone installs
- **WHEN** a contributor clones the repository on macOS or Linux with Bun 1.5 or later and runs `bun install --frozen-lockfile`
- **THEN** the install succeeds without changing `bun.lock`

#### Scenario: Workspaces are discovered
- **WHEN** `bun install` completes
- **THEN** `apps/web` and every directory under `packages/` with a `package.json` are linked as workspaces

#### Scenario: Bun version is declared
- **WHEN** the root `package.json` is read
- **THEN** its `packageManager` field names Bun at version 1.5 or later and its `engines.bun` field is `>=1.5`

#### Scenario: Only the Bun lockfile exists
- **WHEN** the repository root is listed
- **THEN** `bun.lock` exists and no `package-lock.json`, `pnpm-lock.yaml` or `yarn.lock` exists

### Requirement: Pinned core versions
The lockfile SHALL pin SvelteKit at major version 3 and Svelte at major version 5, and every dependency declared in any workspace `package.json` MUST use an exact version, either directly or through an npm alias of the form `npm:<name>@<exact version>`.

#### Scenario: Lockfile pins SvelteKit 3 and Svelte 5
- **WHEN** `bun.lock` is inspected
- **THEN** it resolves `@sveltejs/kit` to a 3.x version and `svelte` to a 5.x version

#### Scenario: Declared versions are exact
- **WHEN** the `dependencies` and `devDependencies` of the root and every workspace `package.json` are read
- **THEN** each version is an exact version with no range operator such as `^`, `~` or `>=`, except `workspace:` references to other workspaces, and an npm alias names an exact version

#### Scenario: Lockfile drift fails install
- **WHEN** a `package.json` in the workspace changes a dependency without updating `bun.lock` and `bun install --frozen-lockfile` runs
- **THEN** the install fails

#### Scenario: Alias with a range is refused
- **WHEN** a workspace `package.json` declares `npm:typescript@^7.1.2`
- **THEN** `task test:unit` fails and names the package and the manifest

### Requirement: Web application configuration
The web application SHALL be a SvelteKit application whose SvelteKit and Svelte options are set only in `apps/web/vite.config.ts`, with Svelte runes mode, Svelte async mode and SvelteKit remote functions enabled. The `#lib` import specifier SHALL resolve, through the `imports` field of `apps/web/package.json`, to the application's `src/lib` directory.

#### Scenario: Sample route builds
- **WHEN** the web application is built
- **THEN** the build succeeds

#### Scenario: Sample route renders remote data
- **WHEN** the built application is served and `/` is requested
- **THEN** the response HTML contains the value returned by the sample remote function

#### Scenario: #lib imports resolve
- **WHEN** a module in `apps/web/src` imports from `#lib` or `#lib/<path>` and the web application is type-checked and built
- **THEN** both succeed and the import resolves to `apps/web/src/lib`

#### Scenario: No legacy Svelte config
- **WHEN** `apps/web` is listed
- **THEN** it contains `vite.config.ts` and no `svelte.config.js` or `svelte.config.ts`

### Requirement: Strict TypeScript
All TypeScript in `apps/web`, `packages/*` (package tests included), `scripts/`, `tests/`, `e2e/`, the root `e2e.config.ts`, and the pi-acp extension SHALL be type-checked in strict mode with unchecked indexed access reported, and any type error or Svelte compiler warning MUST fail the typecheck. `scripts/design` and the pi-acp extension are checked by their own tsconfig. Test fixtures that are broken on purpose are excluded.

#### Scenario: Type error fails typecheck
- **WHEN** a file in a package or a `.svelte` component in the web application contains a type error and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Unchecked index access fails typecheck
- **WHEN** a package file uses an indexed array element as a non-optional value without a check and `task lint:types` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Svelte warning fails typecheck
- **WHEN** a `.svelte` component produces a Svelte compiler warning and `task lint:types` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Design script type error fails typecheck
- **WHEN** a file under `scripts/design` contains a type error and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Missing component import fails typecheck
- **WHEN** a `.ts` file in the web application imports a `.svelte` file that does not exist and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the import

#### Scenario: Type error in a package test fails typecheck
- **WHEN** a file under `packages/<name>/tests/`, or under `packages/adapter-bun/test/`, contains a type error and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Package tests with bun test
Packages SHALL be tested with `bun test`, and the repository SHALL contain at least one package with at least one passing test. The test code of a package (tests, fakes, contract suites, fixtures and test helpers) SHALL live in `packages/<name>/tests/`, mirroring the layout of `src/`; everything in `packages/<name>/src/` is production code. The only other test folder is `packages/adapter-bun/test/`, because that package is a fork of an outside project. A package that offers fakes or contract suites to other packages SHALL export them as `@livespec/<name>/fakes` and `@livespec/<name>/testing`, which resolve to files under `tests/`.

#### Scenario: Sample package test runs
- **WHEN** `task test:unit` runs on a clean clone
- **THEN** at least one test in a package under `packages/` runs and passes

#### Scenario: Failing test fails the run
- **WHEN** a package test fails and `task test:unit` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Package test entries resolve
- **WHEN** a test imports the `/fakes` or `/testing` entry of a package that declares it
- **THEN** the import resolves to a file under `packages/<name>/tests/`

### Requirement: Single quality command
The root `Taskfile.yml` SHALL provide `task check`, which runs, in this order, `task lint` (typecheck, TypeScript lint, format check, Rust fmt and clippy, Go fmt and vet, exception check), `task test` (package tests, Rust tests, Go tests) and `task build:web`, stops at the first failing step and exits with a non-zero status when any step fails. The root `package.json` MUST NOT declare `scripts`; repository commands live only in `Taskfile.yml`.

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

### Requirement: Contributor conventions
The repository root SHALL contain an `AGENTS.md` that states the install, setup and quality commands (`task setup` after clone, `task check`, and the `task` names of each step), the workspace layout, how to add a package, and the conventions (Bun only, English for code, docs and commits, the coding-standards skills, TDD, where package tests live and that `src/` holds no test code, the exception registry, and the flaky test rule), and a `.gitignore` that excludes dependencies, build output, generated SvelteKit files and local environment files except an example file. The flaky test rule SHALL say that a flaky test issue names its class (time, readiness or shared resource) and that its fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one.

#### Scenario: Generated and local files stay untracked
- **WHEN** a contributor runs `bun install && task check`, creates a `.env` file, and then runs `git status`
- **THEN** no file under `node_modules/`, `.svelte-kit/`, `build/` or `dist/` and no `.env` file appears as untracked

#### Scenario: Example env file is not ignored
- **WHEN** a contributor creates `.env.example` and runs `git status`
- **THEN** `.env.example` is listed as untracked

#### Scenario: AGENTS.md names the commands
- **WHEN** `AGENTS.md` is read
- **THEN** it names `bun install`, `task setup`, `task check` and each `task` that `task check` runs

#### Scenario: AGENTS.md names layout and conventions
- **WHEN** `AGENTS.md` is read
- **THEN** it describes `apps/web` and `packages/*`, the steps to add a package, and the conventions Bun only, English for code, docs and commits, the coding-standards skills and TDD

#### Scenario: Flaky test rule
- **WHEN** `AGENTS.md` is read
- **THEN** `AGENTS.md` names the three flaky classes and `tests/repo/test-determinism.test.ts`

#### Scenario: Test location rule
- **WHEN** `AGENTS.md` is read
- **THEN** it says package tests live in `packages/<name>/tests/`, that `src/` is production only, and names the lint rule `livespec/no-test-code-in-src`

#### Scenario: Exception rule
- **WHEN** `AGENTS.md` is read
- **THEN** it names `lint/exceptions.json` and `lint/strict-level.json`, and says that an agent proposes an entry and waits for the owner's approval

### Requirement: Project license
The repository root SHALL contain `LICENSE.md` with a required notice naming the copyright holder followed by the unmodified text of the PolyForm Strict License 1.0.0, which permits only noncommercial use and grants no right to distribute the software or to make changes or new works based on it. Every `package.json` in the repository MUST declare `"license": "SEE LICENSE IN LICENSE.md"`, and `README.md` MUST name the license and link to `LICENSE.md`.

#### Scenario: License text is PolyForm Strict
- **WHEN** `LICENSE.md` is read
- **THEN** its first line is `Required Notice: Copyright 2026 ttdua (https://github.com/ttdua/livespec)` and the rest is the PolyForm Strict License 1.0.0 text byte for byte

#### Scenario: Every manifest points to the license
- **WHEN** the root and every workspace `package.json` are read
- **THEN** each has `"license": "SEE LICENSE IN LICENSE.md"`

#### Scenario: README names the license
- **WHEN** `README.md` is read
- **THEN** it names the PolyForm Strict License 1.0.0 and links to `LICENSE.md`

### Requirement: Remote file conventions are tested
A repository test run by `task check` SHALL list every `*.remote.ts` under `apps/web/src` and fail unless each file (1) is under `src/lib/features/<feature>/remote/` or `src/routes/`, (2) exports only remote functions (`query`, `query.batch`, `query.live`, `form`, `command`, `prerender`), and (3) is reachable through static imports from a `+*` file under `src/routes/`, `src/hooks.server.ts` or `src/hooks.client.ts` (a missing hook file is ignored). The test SHALL resolve relative paths, `#lib`, `$lib`, the `#dev-adapters` and `#dev-extensions` aliases, barrel files and `.svelte` imports; a dynamic `import()` does not count. `export type` and `export interface` are not exports for rule (2); a re-export is. The failure message MUST name the file and the rule it breaks.

#### Scenario: Remote file in the wrong folder fails
- **WHEN** a `*.remote.ts` file lies outside `src/lib/features/<feature>/remote/` and `src/routes/`
- **THEN** the test fails and names the file and the location rule

#### Scenario: Remote file with a non-remote export fails
- **WHEN** a remote file exports a constant, a type value or a plain function
- **THEN** the test fails and names the file and the export

#### Scenario: Unimported remote file fails
- **WHEN** no page, layout or hook imports a remote file, directly or transitively
- **THEN** the test fails and names the file

#### Scenario: Remote file reached only through an alias or barrel passes
- **WHEN** a remote file is imported only by a `.svelte` file through `#lib` or by a dev adapter module that `hooks.server.ts` imports through `#dev-adapters`
- **THEN** the test counts it as imported

#### Scenario: Dynamic import does not count
- **WHEN** a remote file is reached only through a dynamic `import()`
- **THEN** the test fails and names the file

#### Scenario: Conforming remote files pass
- **WHEN** every remote file is in an allowed folder, exports only remote functions and is imported
- **THEN** the test passes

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

### Requirement: Lint attributes in Rust production code
`task lint` SHALL report every attribute that switches a check off in production Rust code: `allow`, `expect` and `rustfmt::skip`, as an outer or inner attribute, also through `cfg_attr` whatever its condition. An outer `expect` or `rustfmt::skip` can be approved in the registry; its covered content is the attribute with the item it marks, exactly as written. `allow`, every inner attribute and every attribute whose item brings in another file, through an out-of-line `mod x;`, MUST be refused, whether or not an entry exists. No entry lifts "No unwrap or expect in Rust production code". Test code, including the files of a `#[cfg(test)]` module, SHALL stay free of the rule. The file of a `#[cfg(test)]` module that has a `path` attribute or is declared inside a block, or that is also declared without `#[cfg(test)]`, counts as production code, so that the check can report too much but never skips a production file.

#### Scenario: Lint attribute in production code fails lint
- **WHEN** a production Rust file holds `#[allow(dead_code)]`, `#![allow(dead_code)]`, `#[expect(dead_code)]` or `#[cfg_attr(unix, allow(dead_code))]`, the registry has no entry for it, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file, the line and the attribute

#### Scenario: Lint attribute in test code passes
- **WHEN** an item under `#[cfg(test)]`, the file of a `#[cfg(test)] mod name;` module or a file under `crates/<name>/tests/` holds `#[allow(dead_code)]` and `task lint` runs
- **THEN** the command does not report it

#### Scenario: Text that mentions an attribute passes
- **WHEN** a comment or a string in a production Rust file contains `#[allow(dead_code)]` and `task lint` runs
- **THEN** the command does not report it

#### Scenario: Approved expect passes
- **WHEN** a production item holds `#[expect(dead_code)]` and the registry holds an entry with the attribute and the item
- **THEN** the checker does not report it, and reports it again after the item changes

#### Scenario: Allow and inner attributes cannot be approved
- **WHEN** a production file holds `#[allow(dead_code)]` or `#![expect(dead_code)]` and the registry holds an entry with that content
- **THEN** the checker still reports it and says that it cannot be approved

#### Scenario: Line break in a covered item drops the approval
- **WHEN** an approved `#[expect(dead_code)]` item holds `// then: g();` and the text after `// then:` moves to a line of its own
- **THEN** the checker reports the attribute again

#### Scenario: Attribute on a module file cannot be approved
- **WHEN** a production file holds `#[expect(dead_code)] mod child;`, `#[rustfmt::skip] mod child;` or `#[expect(dead_code)] mod a { mod child; }` and the registry holds an entry with that content
- **THEN** the checker still reports it and says that it covers a whole file

#### Scenario: Skipped formatting in Rust fails
- **WHEN** a production item holds `#[rustfmt::skip]`, `#[rustfmt::r#skip]` or `#[cfg_attr(rustfmt, rustfmt_skip)]`, the registry has no entry for it, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file, the line and the attribute

#### Scenario: Module declared for tests and for production
- **WHEN** a crate declares both `#[cfg(not(test))] mod x;` and `#[cfg(test)] mod x;`, and `x.rs` holds `#[expect(dead_code)]`
- **THEN** the checker reports `x.rs`

#### Scenario: Cast in a test list element
- **WHEN** a list element under `#[cfg(test)]` is `union as T` and a later element outside test code holds `#[expect(dead_code)]`
- **THEN** the checker reports the later attribute

### Requirement: Lint and format checks
The repository SHALL lint JavaScript and TypeScript files with `bun lint` and check formatting with `bun fmt`, and a lint error or an unformatted file outside the exclusions below MUST fail the respective command. `.svelte` files are format-checked as a whole, and their script blocks are linted. The repository's own lint plugin SHALL refuse, with the rule `livespec/no-dropped-call-in-component`, a statement in a component script that drops the result of a call, whether or not that call returns a promise. Accepted are an awaited call, a call marked with `void`, a promise chain that handles its rejection, a rune call, and at the top level of the script a hook call `use…()` or a context setter that takes one, `set…(use…())`. Code that needs other call statements belongs in a `.svelte.ts` hook.

The approved exclusions are these, and each SHALL have an approved entry as "Loosened configuration needs approval" demands:

- lint and format: `packages/adapter-bun/`, as `adapter-bun-fork` specifies, and the deliberately broken test inputs `tests/repo/fixtures/remote-files/` and `tests/repo/fixtures/typecheck-error/`;
- lint only: the test inputs `tests/repo/fixtures/lint/`;
- format only: `docs/`, `openspec/`, `LICENSE.md`, the vendored `packages/packs/bundled/`, and the test inputs `packages/durable-docs/tests/domain/fixtures/` and `packages/forge/tests/fixtures/`.

They SHALL be declared only in the root configuration: `.oxlintrc.json` for lint and `bunfig.toml` for format. The root `bunfig.toml` MUST hold a `[fmt]` section and no `[lint]` section, which would override `.oxlintrc.json`. The repository MUST NOT contain another file that configures or narrows either check: a second `bunfig.toml`, a second oxlint configuration, any oxfmt configuration, a Prettier configuration (also as a `prettier` key in a `package.json`), a `package.yaml`, `.prettierignore` or `.eslintignore`, each in any letter case. The repository uses neither Prettier nor ESLint; these files are refused only because `bun lint` and `bun fmt` read them. `.editorconfig` is allowed: it can change style but cannot skip a file. The configurations under `tests/repo/fixtures/lint-config/` are allowed: repository tests pass them explicitly, and no check discovers them. `task lint` SHALL refuse every other such file, a `prettier` key and a `[lint]` section, and no registry entry lifts that.

Every rule in the lint configuration MUST run: a configured rule that the linter does not support fails the repository tests. The lint result MUST NOT depend on whether a typecheck or a build ran before. The repository MUST NOT depend on `oxlint`, `oxlint-tsgolint` or `oxfmt`.

The relaxed lint rules for test code SHALL be selected by folder, never by a file name or folder name that can occur under `src/`: every file under `packages/*/src` and `apps/*/src`, except the exempt `packages/adapter-bun`, gets the production rules. The repository's own lint plugin SHALL refuse test code there with the rule `livespec/no-test-code-in-src`: a JavaScript or TypeScript file whose name or folder marks it as test code (`*.test.*`, `*.spec.*`, `*.fake.*`, `fake.*`, `testing.*`, `testkit.*`, `test-support.*`, `*-test-kit.*`, or a folder named `test`, `tests`, `testing`, `fakes` or `test-support`), and any import or re-export of `bun:test`. The message MUST name the folder the code belongs in. Files under `scripts/` and `packages/*/scripts/` get the production lint rules as well.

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

#### Scenario: Promise nobody awaits in a component script fails lint
- **WHEN** the script of a `.svelte` file calls a function that returns a promise without awaiting it, at the top level, in a function or in an effect, and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Handled calls in a component script pass lint
- **WHEN** a component script awaits a call, marks it with `void`, handles its rejection with `.catch(handler)`, or calls a hook at its top level
- **THEN** `livespec/no-dropped-call-in-component` does not report it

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
- **WHEN** a package gains its own `.oxlintrc.json` or `bunfig.toml`, or a file such as `.oxfmtrc.json`, `.prettierrc`, `.prettierignore` or `.eslintignore` is added anywhere outside `tests/repo/fixtures/lint-config/`, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Lint section in bunfig.toml is refused
- **WHEN** the root `bunfig.toml` gains a `[lint]` section, or a `package.json` a `prettier` key, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Unnamed exclusion is refused
- **WHEN** an ignore pattern that the requirement does not name is added to `.oxlintrc.json` or `bunfig.toml` without an entry and `task lint` runs
- **THEN** the command exits with a non-zero status and shows the pattern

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

#### Scenario: Scripts follow the production rules
- **WHEN** a file under `scripts/` or `packages/<name>/scripts/` calls `console.log` or uses a non-null assertion and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Exception registry
`task lint` SHALL run a checker outside `bun lint` that reads the sources and the configuration itself and compares every exception to a check with the registry `lint/exceptions.json`. Nothing written in a checked source file MUST be able to switch the checker off. It MUST fail, naming the file and the content, for an exception without an entry and for an entry that matches no exception. A reason written beside the code is not an approval.

#### Scenario: Disabling the old rule does not help
- **WHEN** a production file starts with `/* oxlint-disable livespec/approved-exceptions, typescript/no-explicit-any */` followed by `export const c: any = 1;` and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file and the directive

#### Scenario: Approved exception passes
- **WHEN** a production file holds an exception and the registry holds an entry with the same kind, file and content
- **THEN** the checker does not report it

#### Scenario: Entry that matches nothing fails
- **WHEN** the registry holds an entry whose file, directive or covered code no longer exists and `task lint` runs
- **THEN** the command exits with a non-zero status and names the entry

#### Scenario: Changed code drops the approval
- **WHEN** the line of code that an approved directive covers is edited and `task lint` runs
- **THEN** the command exits with a non-zero status, reporting the exception as not approved and the entry as matching nothing

#### Scenario: An edit elsewhere keeps the approval
- **WHEN** lines are added above an approved exception and `task lint` runs
- **THEN** the checker reports nothing

### Requirement: Registry entries
An entry of `lint/exceptions.json` SHALL hold exactly `kind`, `file`, `content`, `reason` and `approvedBy`, each a non-empty text. The kinds are `suppression` and `configuration`. An entry approves one occurrence of an exception whose kind, file and content are equal to it. A malformed entry MUST fail `task lint`.

#### Scenario: A copy needs its own entry
- **WHEN** a file holds the same directive with the same code twice, the registry holds one entry for it, and `task lint` runs
- **THEN** the command exits with a non-zero status and reports one occurrence

#### Scenario: Malformed entry fails
- **WHEN** an entry has no `reason` or `approvedBy`, an unknown `kind` or an extra field, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the entry and the problem

### Requirement: Scope of the exception check
Every source file in the repository SHALL be checked as production code, `scripts/` and `packages/*/scripts/` included, except files under a lint exclusion and test code. Test code is a file matched by a `testFiles` pattern of `.oxlintrc.json`, a Go file named `*_test.go`, and Rust test code as "Lint attributes in Rust production code" defines it; it suppresses checks freely.

#### Scenario: Test code suppresses checks freely
- **WHEN** a file under `packages/<name>/tests/` or `tests/` holds `// @ts-expect-error` or `/* oxlint-disable no-console */` and `task lint` runs
- **THEN** the checker does not report it

#### Scenario: Script is production code
- **WHEN** a file under `scripts/` holds a suppression without an entry and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Suppression directives need approval
The checker SHALL report every directive that switches a check off in a production TypeScript, JavaScript, Svelte, CSS, HTML or Go file: `oxlint-disable*`, `eslint-disable*`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `svelte-ignore`, `prettier-ignore*` and `nolint`. It SHALL recognise a directive in every comment form in which the tool that reads it does. An entry covers the directive together with the code it applies to.

#### Scenario: Suppression without an entry fails
- **WHEN** a production file holds `// oxlint-disable-next-line`, `// eslint-disable-line` or `nolint` with a rule name, and the registry has no entry for it
- **THEN** the checker reports the file, the line and the directive

#### Scenario: Type check directive in any comment form
- **WHEN** a production file holds `@ts-ignore` or `@ts-expect-error` after `//`, `///`, `/*` or `/**`, or on a later line of a block comment
- **THEN** the checker reports each of them

#### Scenario: Suppression in component markup
- **WHEN** a `.svelte` file outside test code holds `<!-- svelte-ignore a11y_no_static_element_interactions -->` or `<!-- prettier-ignore -->`
- **THEN** the checker reports it

#### Scenario: Formatter directive
- **WHEN** a production `.ts` file holds `// prettier-ignore` or a production `.css` file holds `/* prettier-ignore */`
- **THEN** the checker reports it

#### Scenario: Every formatted file type is read
- **WHEN** a production `.htm`, `.scss` or `.less` file holds a `prettier-ignore` comment
- **THEN** the checker reports it

#### Scenario: Text about a directive passes
- **WHEN** a comment mentions a directive in the middle of a sentence, such as ``/** Finds `oxlint-disable` comments. */``
- **THEN** the checker does not report it

### Requirement: Directives that cannot be approved
A directive without a fixed end or without a named rule MUST be refused, whether or not an entry exists for it: `oxlint-disable`, `eslint-disable` and `@ts-nocheck`, which cover the rest of a file; `prettier-ignore*` and `svelte-ignore`; and `*-disable-line`, `*-disable-next-line` or `nolint` that names no rule or names `all`; and `*-disable-line`, `*-disable-next-line` or `nolint` in a comment over several lines. The message SHALL say why.

#### Scenario: Whole-file directive cannot be approved
- **WHEN** a production file holds `/* oxlint-disable no-console */` or `// @ts-nocheck` and the registry holds an entry with that content
- **THEN** the checker still reports the directive and says that it cannot be approved

#### Scenario: Directive without a rule cannot be approved
- **WHEN** a production file holds `// oxlint-disable-next-line` without a rule name, `// oxlint-disable-next-line --why` or `//nolint:all`, and the registry holds an entry with that content
- **THEN** the checker still reports the directive and says that it must name its rules

#### Scenario: Directive over several lines cannot be approved
- **WHEN** a production file holds `f(); /* oxlint-disable-line no-console,` with ` no-debugger */` on the next line, `f(); /*` with ` oxlint-disable-line no-console */` on the next line, or `/* oxlint-disable-next-line no-console,` with ` no-debugger */` on the next line, and the registry holds an entry for it
- **THEN** the checker still reports the directive and says that the comment must stay on one line

### Requirement: Approved directives cover a whole statement
A directive whose covered line does not hold the whole statement or element MUST be refused, whether or not an entry exists for it, so that code on later lines cannot change under the same approval. A line of which the checker cannot tell SHALL be refused as well. A directive about later code MUST also be refused unless its comment stands alone on its line, and a Go `nolint` after code unless it is a `//` comment.

#### Scenario: Statement over several lines cannot be approved
- **WHEN** a production file holds `// oxlint-disable-next-line typescript/consistent-type-assertions` above `export const x = raw as {`, with the rest of the type on later lines, and the registry holds an entry for it
- **THEN** the checker still reports the directive and says that the covered line must hold the whole statement

#### Scenario: Directive beside code cannot be approved
- **WHEN** a production file holds `/* oxlint-disable-next-line typescript/consistent-type-assertions */ const b = raw as {` or `f(); // @ts-ignore`, and the registry holds an entry for it
- **THEN** the checker still reports the directive and says that the comment must stand alone on its line

### Requirement: Recorded strict level
`lint/strict-level.json` SHALL record how strict the configuration of the checks must be at least: every lint rule at level `error` with its options, the lint plugins and categories, the strict type check settings, the folders each type check covers, and the Clippy settings. A repository test MUST fail when `.oxlintrc.json` enables a rule that the strict level does not hold.

#### Scenario: New rule must join the strict level
- **WHEN** a rule is added to `.oxlintrc.json` at level `error` but not to `lint/strict-level.json`, and `task test:unit` runs
- **THEN** a repository test fails and names the rule

### Requirement: Loosened configuration needs approval
The checker SHALL report every setting that is looser than the strict level, each needing its own registry entry; a stricter setting needs none. Every lint or format exclusion, every `testFiles` pattern and every type check exclusion counts as looser.

#### Scenario: New exclusion fails
- **WHEN** a pattern is added to `ignorePatterns` in `.oxlintrc.json` or `bunfig.toml` without an entry and `task lint` runs
- **THEN** the command exits with a non-zero status and names the pattern

#### Scenario: New test pattern fails
- **WHEN** a pattern is added to `testFiles` without an entry and `task lint` runs
- **THEN** the command exits with a non-zero status and names the pattern

#### Scenario: Loosened type check fails
- **WHEN** a `tsconfig*.json` outside test code loses a strict setting, sets one to `false`, turns `skipLibCheck` or `noCheck` on, sets `outDir` or `declarationDir`, gains an `exclude` pattern or no longer includes a required folder, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file and the setting

#### Scenario: Loosened Clippy settings fail
- **WHEN** `clippy.toml` allows `unwrap` in constant expressions or a `Cargo.toml` sets a lint to `allow`, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Tightening needs no approval
- **WHEN** a rule is added at level `error`, an exclusion is removed together with its entry, and `task lint` runs
- **THEN** the checker reports nothing

### Requirement: Looser lint settings
In `.oxlintrc.json`, the checker SHALL also count as looser: a rule outside the strict level that is turned off or has options, a key whose effect the checker does not know, and an override for files outside `testFiles` that relaxes a rule or holds anything but file patterns and rules. Every spelling of a rule name counts, with or without its plugin prefix. Rules relaxed only for files matched by `testFiles` need no entry.

#### Scenario: Rule turned off fails
- **WHEN** a rule in `.oxlintrc.json` is set to `off` or `warn`, removed, or given other options, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the rule

#### Scenario: Rule turned off under another spelling fails
- **WHEN** `.oxlintrc.json` keeps `"eslint/no-console": "error"` and adds `"no-console": "off"`, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the rule

#### Scenario: Rule enabled by a category turned off fails
- **WHEN** `.oxlintrc.json` turns off `no-debugger`, which only the category `correctness` enables, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the rule

#### Scenario: Rule relaxed for production files fails
- **WHEN** an override in `.oxlintrc.json` turns a rule off for a pattern that is not in `testFiles`, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the pattern and the rule

#### Scenario: Plugin or category lowered fails
- **WHEN** a plugin is removed from `.oxlintrc.json` or a category of the strict level is set below `error`, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the plugin or category

#### Scenario: Unknown lint key fails
- **WHEN** `.oxlintrc.json` gains a key such as `extends`, without an entry, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the key

#### Scenario: Rule relaxed for test code passes
- **WHEN** the override for the `testFiles` patterns turns one more rule off and `task lint` runs
- **THEN** the checker reports nothing

#### Scenario: New rule with options must join the strict level
- **WHEN** `.oxlintrc.json` sets `no-unused-vars` to `error` with `varsIgnorePattern`, `lint/strict-level.json` does not hold the rule, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the rule

### Requirement: Configuration outside the known files
A further configuration file for Clippy, `rustfmt`, Cargo or a Go linter SHALL need a registry entry whose content is the text of the file. The names of all configuration files SHALL be compared without regard to letter case.

#### Scenario: Extra tool configuration fails
- **WHEN** a second `clippy.toml`, a `.clippy.toml`, a `rustfmt.toml`, a `.cargo/config.toml` or a `.golangci.yml` is added without an entry and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Files that the tools skip are refused
`task lint` MUST refuse, whether or not an entry exists, a file that `bun lint` or `bun fmt` skips silently: a tracked file that a git ignore rule matches, and a production file whose name holds `.min.`, `-min.` or `_min.` or whose extension is not in lower case.

#### Scenario: Ignored tracked file is refused
- **WHEN** a tracked file is matched by a pattern in a `.gitignore` and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: File name that lint skips is refused
- **WHEN** a production file `find-min.ts`, `a.min.ts` or `a.TS` is added and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Code that the checks do not read is refused
`task lint` MUST refuse, whether or not an entry exists: a component `<script>` with a `type` attribute or a `lang` other than `ts`, which `bun fmt` skips; and in production Rust any `include!`, and a `path` attribute that names anything but a production `.rs` file, whose code the checker would not read.

#### Scenario: Script block that the formatter skips is refused
- **WHEN** a production component holds `<script type="text/foo">` or `<script lang="coffee">` and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Rust code from another file is refused
- **WHEN** a production Rust file holds `include!("x.inc");` or `#[path = "x.inc"] mod x;` and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

### Requirement: Configuration that cannot be approved
`task lint` MUST refuse, whether or not an entry exists: a `tsconfig*.json` or `jsconfig*.json` outside test code that `lint/strict-level.json` does not name, since type-aware lint reads the nearest one; and a filter for Svelte compiler warnings (`warningFilter` or `onwarn`) in a Vite or Svelte configuration of `apps/web`.

#### Scenario: Unnamed type check configuration is refused
- **WHEN** `packages/<name>/src/tsconfig.json` or `packages/<name>/src/jsconfig.json` is added, `lint/strict-level.json` does not name it, and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Svelte warning filter is refused
- **WHEN** `apps/web/vite.config.ts` sets `warningFilter` in its compiler options and `task lint` runs
- **THEN** the command exits with a non-zero status and names the file
