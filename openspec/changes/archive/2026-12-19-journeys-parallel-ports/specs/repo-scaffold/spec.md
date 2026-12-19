## ADDED Requirements

### Requirement: Playwright test server port
`playwright.config.ts` SHALL take the dev server port for `bun run test:e2e` from `LIVESPEC_E2E_PORT`, defaulting to `4399` when the variable is unset or blank, and SHALL use that one value for the `webServer` command (with `--strictPort`), the `webServer` URL and the `dev` project's `baseURL`. A value that is not an integer between 1 and 65535 MUST fail the run with an error that names `LIVESPEC_E2E_PORT`. Tests under `tests/e2e/` MUST take the app origin from Playwright's `baseURL`.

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
- **WHEN** one worktree runs `bun run test:e2e` and another runs it with `LIVESPEC_E2E_PORT=4500` at the same time
- **THEN** both runs pass

### Requirement: Test server ports documented
`AGENTS.md` SHALL document `LIVESPEC_E2E_PORT` as the way to run `bun run test:e2e` beside another worktree, and SHALL state that journeys pick a free port on their own.

#### Scenario: AGENTS.md names the port variable
- **WHEN** `AGENTS.md` is read
- **THEN** it names `LIVESPEC_E2E_PORT` and says journeys pick a free port
