# user-journeys Specification

## Purpose

Defines the business-logic user journeys of the livespec workbench: e2e Army journeys in a real browser (Chrome headless shell), one per spec scenario whose actor is the user, driven by `agent.act` and checked with `expect`, with seeding through the dev fixture only, recorded locally with a model and replayed in CI from a committed cache without a model, plus the scenario-to-journey traceability and the rule that later user-facing changes ship their journeys.

## Requirements

### Requirement: Journeys cover user scenarios
Business-logic user journeys SHALL live in `tests/journeys/**/*.journey.ts` and run with e2e Army in a real browser. Each journey MUST cover exactly one spec scenario whose actor is the user (`WHEN the user …`), MUST be titled `<Requirement> / <Scenario>` with the names used in a living spec under `openspec/specs/` or in an `ADDED` or `MODIFIED` requirement of an active change under `openspec/changes/` (not `archive`), and no two journeys MUST cover the same scenario. A journey SHALL perform every user action as the `browser-tests` requirement Agent first actions states and check every result with a deterministic `expect`; it MUST NOT use `agent.assert`, `agent.waitFor` or `agent.extract`. Scenarios whose actor is not the user MUST NOT have a journey. Technical behaviour is covered by the technical checks of `browser-tests`.

#### Scenario: Journey names a living scenario
- **WHEN** `task test:unit` runs and a journey title names no scenario of a spec under `openspec/specs/` nor of an active change's delta spec, or two journeys name the same scenario
- **THEN** a repository test fails

#### Scenario: Journey of an active change
- **WHEN** an active change adds a scenario in its delta spec and a journey is titled with it before the change is archived
- **THEN** the repository test accepts the journey

#### Scenario: Actions through the agent, results through expect
- **WHEN** a journey is reviewed
- **THEN** every user action is an `agent.act` followed by an `expect` on the screen, or a listed native action, and no `agent.assert`, `agent.waitFor` or `agent.extract` is used

### Requirement: Initial journeys
The change SHALL provide one journey for each of these `ui-shell-dialogs` scenarios: Default view is Changes, Switching views, Unknown project (Project navigation); Related item stacks on top, Lower dialogs are inert (Dialog stack); Crumbs list the stack, Crumb returns to a dialog (Breadcrumb); Escape closes only the top, Back closes the top, Closing a deep-linked stack (Escape and Back close the top dialog); Draft survives closing, Draft survives a reload (Draft answers persist); Reloading a deep link reopens the stack (Deep links).

#### Scenario: All initial journeys recorded
- **WHEN** `task e2e:journeys:record` runs locally with a model configured
- **THEN** all 13 journeys pass and write entries under `.e2e/cache/`

### Requirement: Seeding outside the agent
A journey SHALL seed data the UI cannot create yet only by calling the dev fixture remote functions through the seed helper, in a `beforeEach` hook or in its body before its first user action, and seeding MUST NOT simulate user actions. The `screen.evaluate` calls of the seed helper SHALL be limited to seeding and resetting (`seedProject`, `seedProjects`, `seedSpecs`, `seedUsage`, `seedSettings`, `seedFailedEffect`, `seedBoard`, `seedWaitingRequest`, `seedRequest`, `seedChat`, `seedTimeline`, `resetFixture`, `seedAccounts`, `seedConnection`, `seedRepositories`, `seedClone`, `releaseClone`, `seedOrchestratorModel`, `seedEnvironment`, `seedPools`); seeding MUST run identically in record and replay. A journey that holds a fixture clone MAY call `releaseClone` from its body to stand in for the remote finishing, which the UI cannot cause.

#### Scenario: Seed does not operate the UI
- **WHEN** a journey needs a project
- **THEN** the hook creates it through `seedProject` and the journey opens it with `openPage`, with no click, key press or form input made by the hook

#### Scenario: Usage is seeded through the fixture
- **WHEN** a journey needs usage records
- **THEN** the hook records them, with the changes and workflow events they belong to, through `seedUsage`, and the seed helper refuses any other fixture function than `seedProject`, `seedProjects`, `seedSpecs`, `seedUsage`, `seedSettings`, `seedFailedEffect`, `seedBoard`, `seedWaitingRequest`, `seedRequest`, `seedChat`, `seedTimeline`, `resetFixture`, `seedAccounts`, `seedConnection`, `seedRepositories`, `seedClone`, `releaseClone`, `seedOrchestratorModel`, `seedEnvironment` and `seedPools`

#### Scenario: Settings data is seeded through the fixture
- **WHEN** a journey needs a second workflow pack, a pack holder, a skill source folder, an MCP server or a runtime report
- **THEN** the hook creates them through `seedSettings`, which returns the seeded project ids and fixture paths

#### Scenario: Waiting requests are seeded through the fixture
- **WHEN** a journey needs requests waiting for the user in a project
- **THEN** the hook stores them through `seedWaitingRequest`, which publishes `request.opened` for each, and the journey opens the project with `openPage`

#### Scenario: Chat is seeded through the fixture
- **WHEN** a journey needs chat messages, their routing and forge issues or pull requests
- **THEN** the hook stores them through `seedChat`, which returns the seeded message ids, and the journey opens the chat with `openPage`

#### Scenario: Clone progress is held by the fixture
- **WHEN** a journey needs a clone that pauses at 40 percent
- **THEN** the hook arranges it through `seedClone` with `pause-at:40`, and the journey lets it finish through `releaseClone` after checking the progress, with no timed hold

#### Scenario: Timelines are seeded through the fixture
- **WHEN** a journey needs a change or Shaping with past steps, units, reviews and agent sessions
- **THEN** the hook stores them through `seedTimeline`, whose sessions run on a scripted agent, and the journey opens the dialog with `openPage`

#### Scenario: Pools are seeded through the fixture
- **WHEN** a journey needs agent runtimes, scored worker models, orchestrator providers or decider entries
- **THEN** the hook stores them through `seedPools`, whose runtimes are checked by a scripted agent probe

#### Scenario: Requests are seeded through the fixture
- **WHEN** a journey needs a stored question or gate with evidence, a briefing, earlier rounds or an answer
- **THEN** the hook stores it through `seedRequest`, which uses the requests services and returns the ids by name, and the journey opens it with `openPage`

### Requirement: Journey runner configuration
`e2e.config.ts` SHALL declare two targets, `journeys` and `technical`, each with its own `tests` pattern, a Chrome headless shell engine (Chrome for Testing, started from `CHROME_HEADLESS_SHELL_PATH`) and its own app service. Each service SHALL run the existing dev server on the port the run picks with `--strictPort`, MUST NOT fix a port or set `reuseExisting`, so a run never attaches to a server it did not start, and MUST start only for its own target. Both targets SHALL pin the `identity` `http://127.0.0.1:4410/` and the `environment` `test` so that cache keys do not depend on the assigned port. The cache SHALL be `read-write` outside CI and `read-only` with `strict` under `CI`. `.e2e/cache/` MUST be committed and the other `.e2e/*` paths MUST be gitignored. Dependencies `e2e` (`0.27.0-beta.0`), `@e2e-dev/web` (`0.18.0-beta.0`), `ai` (major 7) and `@ai-sdk/openai-compatible` SHALL be pinned exactly, and `playwright` MUST NOT be added.

#### Scenario: Cache committed, output ignored
- **WHEN** the repository tests run
- **THEN** `.e2e/cache/x` is not ignored, and `.e2e/journeys/report.json`, `.e2e/technical/report.json` and `.e2e/run/journeys/data/x` are ignored

#### Scenario: Pinned dependencies
- **WHEN** the repository tests run
- **THEN** the four dependencies are present in `package.json` with exact versions and no `playwright` dependency exists

#### Scenario: Identity keeps the recorded cache key
- **WHEN** the repository tests read both targets
- **THEN** neither app service fixes a port or sets `reuseExisting`, each passes the picked port and `--strictPort` to the dev server, and each target's `identity` with its `environment` `test` digests to the `appIdentity` recorded in every `.e2e/cache/*.json` entry

#### Scenario: Only the selected target's server starts
- **WHEN** a run selects `--target technical`
- **THEN** the app service of `journeys` is not started

#### Scenario: Two worktrees replay at the same time
- **WHEN** `task e2e:journeys:replay` runs in two worktrees at the same time
- **THEN** each run starts its own dev server on a different free port and both pass replayed from the committed cache

### Requirement: Model only locally
`e2e/model.ts` SHALL read `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY` from `process.env` only, with no dotenv and no `.env*` file. When `CI` is set, every model call MUST throw `CI_MODEL_CALL_FORBIDDEN`, and the replay tasks SHALL set `CI=1` whatever the shell exports.

#### Scenario: Missing cache entry in replay
- **WHEN** one cache entry is removed and `task e2e:journeys:replay` runs
- **THEN** it fails with `REPLAY_MISSING` and calls no model

#### Scenario: Replay without a model
- **WHEN** `task e2e:journeys:replay` runs with the committed cache and no `E2E_MODEL_*` variable
- **THEN** every journey passes replayed from the cache and no model token is used

### Requirement: CI replay gate
`.github/workflows/e2e.yml` SHALL have a `journeys` job that installs with the frozen lockfile, installs the pinned Chrome headless shell binary and its system libraries after checking its sha256 (through a shared composite action that the `technical` job also uses), runs `task e2e:journeys:replay` (which sets `CI=1`), and uploads `.e2e/journeys/` when it fails. The workflow MUST NOT declare `E2E_MODEL_*` or any model key. The job runs after merge to `main`, not on pull requests.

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
