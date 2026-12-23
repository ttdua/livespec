## MODIFIED Requirements

### Requirement: Strict TypeScript
All TypeScript in `apps/web`, `packages/*` (package tests included), `scripts/`, `tests/`, `e2e/`, the root `e2e.config.ts` and `playwright.config.ts`, and the pi-acp extension SHALL be type-checked in strict mode with unchecked indexed access reported, and any type error or Svelte compiler warning MUST fail the typecheck. `scripts/design` and the pi-acp extension are checked by their own tsconfig. Test fixtures that are broken on purpose are excluded.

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

### Requirement: Lint and format
The repository SHALL lint JavaScript and TypeScript files with `bun lint` and check formatting with `bun fmt`, excluding `docs/`, `openspec/` and `LICENSE.md` from the format check, and a lint error or an unformatted file MUST fail the respective command. The script blocks of `.svelte` files are linted; `.svelte` files are not format-checked. Every rule in the lint configuration MUST run: a configured rule that the linter does not support fails the repository tests. The lint result MUST NOT depend on whether a typecheck or a build ran before. The repository MUST NOT depend on `oxlint`, `oxlint-tsgolint` or `oxfmt`.

The relaxed lint rules for test code SHALL be selected by folder, never by a file name or folder name that can occur under `src/`: every file under `packages/*/src` and `apps/*/src` gets the production rules. The repository's own lint plugin SHALL refuse test code there with the rule `livespec/no-test-code-in-src`: a JavaScript or TypeScript file whose name or folder marks it as test code (`*.test.*`, `*.spec.*`, `*.fake.*`, `fake.*`, `testing.*`, `testkit.*`, `test-support.*`, `*-test-kit.*`, or a folder named `test`, `tests`, `testing`, `fakes` or `test-support`), and any import or re-export of `bun:test`. The message MUST name the folder the code belongs in.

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
- **WHEN** a file under `packages/<name>/tests/` or `packages/adapter-bun/test/` uses a non-null assertion and imports `bun:test`, and `task lint:ts` runs
- **THEN** the command does not report that file

### Requirement: Contributor conventions
The repository root SHALL contain an `AGENTS.md` that states the install, setup and quality commands (`task setup` after clone, `task check`, and the `task` names of each step), the workspace layout, how to add a package, and the conventions (Bun only, English for code, docs and commits, the coding-standards skills, TDD, where package tests live and that `src/` holds no test code, and the flaky test rule), and a `.gitignore` that excludes dependencies, build output, generated SvelteKit files and local environment files except an example file. The flaky test rule SHALL say that a flaky test issue names its class (time, readiness or shared resource) and that its fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one.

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
