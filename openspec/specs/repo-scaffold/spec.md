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
All TypeScript in `apps/web`, `packages/*`, `scripts/`, `tests/`, `e2e/`, the root `e2e.config.ts` and `playwright.config.ts`, and the pi-acp extension SHALL be type-checked in strict mode with unchecked indexed access reported, and any type error or Svelte compiler warning MUST fail the typecheck. `scripts/design` and the pi-acp extension are checked by their own tsconfig. Test fixtures that are broken on purpose are excluded.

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

### Requirement: Package tests with bun test
Packages SHALL be tested with `bun test`, and the repository SHALL contain at least one package with at least one passing test.

#### Scenario: Sample package test runs
- **WHEN** `task test:unit` runs on a clean clone
- **THEN** at least one test in a package under `packages/` runs and passes

#### Scenario: Failing test fails the run
- **WHEN** a package test fails and `task test:unit` runs
- **THEN** the command exits with a non-zero status

### Requirement: Lint and format
The repository SHALL lint JavaScript and TypeScript files with `bun lint` and check formatting with `bun fmt`, excluding `docs/`, `openspec/` and `LICENSE.md` from the format check, and a lint error or an unformatted file MUST fail the respective command. The script blocks of `.svelte` files are linted; `.svelte` files are not format-checked. Every rule in the lint configuration MUST run: a configured rule that the linter does not support fails the repository tests. The lint result MUST NOT depend on whether a typecheck or a build ran before. The repository MUST NOT depend on `oxlint`, `oxlint-tsgolint` or `oxfmt`.

#### Scenario: Lint error fails lint
- **WHEN** a TypeScript file contains a lint error and `task lint:ts` runs
- **THEN** the command exits with a non-zero status

#### Scenario: Unformatted file fails format check
- **WHEN** a TypeScript or JSON file outside `docs/` and `openspec/` is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command exits with a non-zero status and lists the file

#### Scenario: Docs and license are not format-checked
- **WHEN** a Markdown file under `docs/` or `openspec/`, or `LICENSE.md`, is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command does not report that file

#### Scenario: Lint error in a component script fails lint
- **WHEN** the `<script lang="ts">` block of a `.svelte` file contains a lint error and `task lint:ts` runs
- **THEN** the command exits with a non-zero status and names the file

#### Scenario: Unformatted component is not reported
- **WHEN** a `.svelte` file is not formatted per `bun fmt` and `task lint:format` runs
- **THEN** the command does not report that file

#### Scenario: No oxc packages
- **WHEN** `task test:unit` reads every `package.json`
- **THEN** a repository test fails if any declares `oxlint`, `oxlint-tsgolint` or `oxfmt`

#### Scenario: Every configured rule runs
- **WHEN** `task test:unit` runs
- **THEN** a repository test asks the linter which configured rules do not run and fails if there is any

#### Scenario: Lint result does not depend on an earlier typecheck
- **WHEN** `task lint:ts` runs right after `bun install` on a clean clone, and again after `task lint:types` has checked every project
- **THEN** both runs report no finding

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
