## MODIFIED Requirements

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
