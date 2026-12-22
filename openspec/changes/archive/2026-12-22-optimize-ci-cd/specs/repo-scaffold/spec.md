## MODIFIED Requirements

### Requirement: Strict TypeScript
All TypeScript in `apps/web` and in `packages/*` SHALL be type-checked in strict mode with unchecked indexed access reported, and any type error or Svelte compiler warning MUST fail the typecheck. Scripts under `scripts/` are not type-checked; they are linted and format-checked like other files.

#### Scenario: Type error fails typecheck
- **WHEN** a file in a package or a `.svelte` component in the web application contains a type error and `task lint:types` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Unchecked index access fails typecheck
- **WHEN** a package file uses an indexed array element as a non-optional value without a check and `task lint:types` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Svelte warning fails typecheck
- **WHEN** a `.svelte` component produces a Svelte compiler warning and `task lint:types` runs
- **THEN** the command exits with a non-zero status

### Requirement: Package tests with bun test
Packages SHALL be tested with `bun test`, and the repository SHALL contain at least one package with at least one passing test.

#### Scenario: Sample package test runs
- **WHEN** `task test:unit` runs on a clean clone
- **THEN** at least one test in a package under `packages/` runs and passes

#### Scenario: Failing test fails the run
- **WHEN** a package test fails and `task test:unit` runs
- **THEN** the command exits with a non-zero status

### Requirement: Lint and format
The repository SHALL lint JavaScript and TypeScript files with oxlint and check formatting with oxfmt, excluding `docs/`, `openspec/` and `LICENSE.md` from the format check, and a lint error or an unformatted file MUST fail the respective command. `.svelte` files are covered by the typecheck only, not by lint or format.

#### Scenario: Lint error fails lint
- **WHEN** a TypeScript file contains an oxlint error and `task lint:ts` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Unformatted file fails format check
- **WHEN** a TypeScript or JSON file outside `docs/` and `openspec/` is not formatted per oxfmt and `task lint:format` runs
- **THEN** the command exits with a non-zero status and lists the file

#### Scenario: Docs and license are not format-checked
- **WHEN** a Markdown file under `docs/` or `openspec/`, or `LICENSE.md`, is not formatted per oxfmt and `task lint:format` runs
- **THEN** the command does not report that file

### Requirement: Single quality command
The root `Taskfile.yml` SHALL provide `task check`, which runs, in this order, `task lint` (typecheck, TypeScript lint, format check, Rust fmt and clippy, Go fmt and vet), `task test` (package tests, Rust tests, Go tests) and `task build:web`, stops at the first failing step and exits with a non-zero status when any step fails. The root `package.json` MUST NOT declare `scripts`; repository commands live only in `Taskfile.yml`.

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
The repository root SHALL contain an `AGENTS.md` that states the install, setup and quality commands (`task setup` after clone, `task check`, and the `task` names of each step), the workspace layout, how to add a package, and the conventions (Bun only, English for code, docs and commits, the coding-standards skills, TDD, and the flaky test rule), and a `.gitignore` that excludes dependencies, build output, generated SvelteKit files and local environment files except an example file. The flaky test rule SHALL say that a flaky test issue names its class (time, readiness or shared resource) and that its fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one.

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

### Requirement: Playwright test server port
`playwright.config.ts` SHALL take the dev server port for `task e2e:playwright` from `LIVESPEC_E2E_PORT`, defaulting to `4399` when the variable is unset or blank, and SHALL use that one value for the `webServer` command (with `--strictPort`), the `webServer` URL and the `dev` project's `baseURL`. A value that is not an integer between 1 and 65535 MUST fail the run with an error that names `LIVESPEC_E2E_PORT`. Tests under `tests/e2e/` MUST take the app origin from Playwright's `baseURL`.

#### Scenario: Default port
- **WHEN** `LIVESPEC_E2E_PORT` is unset or blank
- **THEN** the port is `4399`

#### Scenario: Port override
- **WHEN** `LIVESPEC_E2E_PORT` is `4500`, with or without surrounding whitespace
- **THEN** the port is `4500`

#### Scenario: Invalid port
- **WHEN** `LIVESPEC_E2E_PORT` is `abc`, `45.5`, `4500x`, `0` or `70000`
- **THEN** the port lookup throws an error naming `LIVESPEC_E2E_PORT`

#### Scenario: No hardcoded origin in Playwright tests
- **WHEN** the repository tests scan `tests/e2e/`
- **THEN** no file contains `127.0.0.1:4399`

#### Scenario: Two worktrees run Playwright at the same time
- **WHEN** one worktree runs `task e2e:playwright` and another runs it with `LIVESPEC_E2E_PORT=4500` at the same time
- **THEN** both runs pass

### Requirement: Test server ports documented
`AGENTS.md` SHALL document `LIVESPEC_E2E_PORT` as the way to run `task e2e:playwright` beside another worktree, and SHALL state that journeys pick a free port on their own.

#### Scenario: AGENTS.md names the port variable
- **WHEN** `AGENTS.md` is read
- **THEN** it names `LIVESPEC_E2E_PORT` and says journeys pick a free port

## REMOVED Requirements

### Requirement: Continuous integration

**Reason**: Typecheck, lint, format check, tests and build now run on the developer machine through the git hooks (`ci-pipeline` / *Local git hooks*), not on every pull request and push to `main`.

**Migration**: Contributors run `task setup` once after clone; CI stages are specified by `ci-pipeline` (*Pull request workflow*, *E2E after merge*).
