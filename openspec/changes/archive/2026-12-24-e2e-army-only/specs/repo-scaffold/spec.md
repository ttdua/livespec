## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Playwright test server port

**Reason**: Playwright and its fixed port are removed.

**Migration**: Run `task e2e:technical:replay`. Each run picks a free port, so parallel worktrees need no variable; see the `browser-tests` requirement Groups run side by side.

### Requirement: Test server ports documented

**Reason**: `LIVESPEC_E2E_PORT` no longer exists.

**Migration**: `AGENTS.md` follows the `browser-tests` requirement Browser test commands documented.
