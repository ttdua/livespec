## MODIFIED Requirements

### Requirement: Journeys cover user scenarios
Business-logic user journeys SHALL live in `tests/journeys/**/*.journey.ts` and run with e2e Army in a real browser. Each journey MUST cover exactly one spec scenario whose actor is the user (`WHEN the user …`), MUST be titled `<Requirement> / <Scenario>` with the names used in a living spec under `openspec/specs/` or in an `ADDED` or `MODIFIED` requirement of an active change under `openspec/changes/` (not `archive`), and no two journeys MUST cover the same scenario. A journey SHALL perform every user action with `agent.act` and check every result with a deterministic `expect`; it MUST NOT use `agent.assert`, `agent.waitFor` or `agent.extract`. Scenarios whose actor is not the user MUST NOT have a journey. The Playwright suite in `tests/e2e` SHALL stay and cover technical behaviour only.

#### Scenario: Journey names a living scenario
- **WHEN** `task test:unit` runs and a journey title names no scenario of a spec under `openspec/specs/` nor of an active change's delta spec, or two journeys name the same scenario
- **THEN** a repository test fails

#### Scenario: Journey of an active change
- **WHEN** an active change adds a scenario in its delta spec and a journey is titled with it before the change is archived
- **THEN** the repository test accepts the journey

#### Scenario: Actions through the agent, results through expect
- **WHEN** a journey is reviewed
- **THEN** every user action is an `agent.act` followed by an `expect` on the screen or browser, and no `agent.assert`, `agent.waitFor` or `agent.extract` is used

### Requirement: Initial journeys
The change SHALL provide one journey for each of these `ui-shell-dialogs` scenarios: Default view is Changes, Switching views, Unknown project (Project navigation); Related item stacks on top, Lower dialogs are inert (Dialog stack); Crumbs list the stack, Crumb returns to a dialog (Breadcrumb); Escape closes only the top, Back closes the top, Closing a deep-linked stack (Escape and Back close the top dialog); Draft survives closing, Draft survives a reload (Draft answers persist); Reloading a deep link reopens the stack (Deep links).

#### Scenario: All initial journeys recorded
- **WHEN** `task e2e:journeys:record` runs locally with a model configured
- **THEN** all 13 journeys pass and write entries under `.e2e/cache/`

### Requirement: Journey runner configuration
`e2e.config.ts` SHALL declare one target named `web` with a Chrome headless shell engine (Chrome for Testing, started from `CHROME_HEADLESS_SHELL_PATH`), an `app.url` of `http://127.0.0.1:0` so that each run serves the app on a free loopback port, and an `app.identity` of `http://127.0.0.1:4410/` with `app.environment` `test` so that cache keys do not depend on the assigned port. Its `app.command` SHALL run the existing dev server on `{port}` with `--strictPort`, passing the app's variables by name in `inheritEnv`, and MUST NOT set `reuseExisting`, so a run never attaches to a server it did not start. The cache SHALL be `read-write` outside CI and `read-only` with `strict` under `CI`. `.e2e/cache/` MUST be committed and the other `.e2e/*` paths MUST be gitignored. Dependencies `e2e`, `@e2e-dev/web`, `ai` (major 7) and `@ai-sdk/openai-compatible` SHALL be pinned exactly, and `playwright` MUST NOT be added.

#### Scenario: Cache committed, output ignored
- **WHEN** the repository tests run
- **THEN** `.e2e/cache/x` is not ignored and `.e2e/report.json` is ignored

#### Scenario: Pinned dependencies
- **WHEN** the repository tests run
- **THEN** the four dependencies are present in `package.json` with exact versions and no `playwright` dependency exists

#### Scenario: Identity keeps the recorded cache key
- **WHEN** the repository tests read the `web` target's app declaration
- **THEN** its `app.url` uses port `0`, its `app.command` passes `{port}` and `--strictPort` without `reuseExisting`, and its `app.identity` with its `app.environment` `test` digests to the `appIdentity` recorded in every `.e2e/cache/*.json` entry

#### Scenario: Two worktrees replay at the same time
- **WHEN** `task e2e:journeys:replay` runs in two worktrees at the same time
- **THEN** each run starts its own dev server on a different free port and both pass replayed from the committed cache

### Requirement: Model only locally
`e2e/model.ts` SHALL read `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY` from `process.env` only, with no dotenv and no `.env*` file. When `CI` is set, every model call MUST throw `CI_MODEL_CALL_FORBIDDEN`.

#### Scenario: Missing cache entry in replay
- **WHEN** one cache entry is removed and `task e2e:journeys:replay` runs
- **THEN** it fails with `CI_MODEL_CALL_FORBIDDEN`

#### Scenario: Replay without a model
- **WHEN** `task e2e:journeys:replay` runs with the committed cache and no `E2E_MODEL_*` variable
- **THEN** every journey passes replayed from the cache and no model token is used

### Requirement: CI replay gate
`.github/workflows/e2e.yml` SHALL have a `journeys` job that installs with the frozen lockfile, installs the pinned Chrome headless shell binary and its system libraries after checking its sha256 (through a shared composite action that the `playwright` job also uses, so one browser serves both Playwright and e2e Army), runs `task e2e:journeys:replay` (which sets `CI=1`), and uploads `.e2e/report.json` and `.e2e/results` when it fails. The workflow MUST NOT declare `E2E_MODEL_*` or any model key. The job runs after merge to `main`, not on pull requests.

#### Scenario: CI job shape
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts the `journeys` job in `e2e.yml`, the order frozen install → browser install with checksum → `task e2e:journeys:replay`, the failure artifact upload and the absence of `E2E_MODEL_*`

#### Scenario: CI job passes without a secret
- **WHEN** the `journeys` job runs on a push to `main`
- **THEN** it passes with no model secret declared

### Requirement: Rule for later changes
`AGENTS.md` SHALL document the commands `task e2e:journeys:record` and `task e2e:journeys:replay` and the rule that a change with user-facing scenarios adds one journey per scenario and commits the recorded cache in the same pull request. The design docs SHALL list `user-journeys` in wave 6 and in the `web-ui` module table (depending on `ui-shell-dialogs`) and name e2e Army as the user-journey runner in the Tests row of `30-platform.md` §1.

#### Scenario: Convention documented
- **WHEN** `task test:unit` runs
- **THEN** a repository test finds the two commands and the one-journey-per-scenario rule in `AGENTS.md`
