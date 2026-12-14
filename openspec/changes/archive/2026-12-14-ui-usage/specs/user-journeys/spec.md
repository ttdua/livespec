## MODIFIED Requirements

### Requirement: Journeys cover user scenarios
Business-logic user journeys SHALL live in `tests/journeys/**/*.journey.ts` and run with e2e Army in a real browser. Each journey MUST cover exactly one spec scenario whose actor is the user (`WHEN the user …`), MUST be titled `<Requirement> / <Scenario>` with the names used in a living spec under `openspec/specs/` or in an `ADDED` or `MODIFIED` requirement of an active change under `openspec/changes/` (not `archive`), and no two journeys MUST cover the same scenario. A journey SHALL perform every user action with `agent.act` and check every result with a deterministic `expect`; it MUST NOT use `agent.assert`, `agent.waitFor` or `agent.extract`. Scenarios whose actor is not the user MUST NOT have a journey. The Playwright suite in `tests/e2e` SHALL stay and cover technical behaviour only.

#### Scenario: Journey names a living scenario
- **WHEN** `bun run test` runs and a journey title names no scenario of a spec under `openspec/specs/` nor of an active change's delta spec, or two journeys name the same scenario
- **THEN** a repository test fails

#### Scenario: Journey of an active change
- **WHEN** an active change adds a scenario in its delta spec and a journey is titled with it before the change is archived
- **THEN** the repository test accepts the journey

#### Scenario: Actions through the agent, results through expect
- **WHEN** a journey is reviewed
- **THEN** every user action is an `agent.act` followed by an `expect` on the screen or browser, and no `agent.assert`, `agent.waitFor` or `agent.extract` is used

### Requirement: Seeding outside the agent
A journey SHALL seed data the UI cannot create yet only by calling the dev fixture remote functions from a `beforeEach` hook, and MUST NOT simulate user actions in the hook. The `browser.evaluate` calls of the hook SHALL be limited to seeding and resetting (`seedProject`, `seedUsage`, `resetFixture`); the hook MUST run identically in record and replay.

#### Scenario: Seed does not operate the UI
- **WHEN** a journey needs a project
- **THEN** the hook creates it through `seedProject` and the journey opens it with `app.open`, with no click, key press or form input made by the hook

#### Scenario: Usage is seeded through the fixture
- **WHEN** a journey needs usage records
- **THEN** the hook records them, with the changes and workflow events they belong to, through `seedUsage`, and the seed helper refuses any other fixture function than `seedProject`, `seedUsage` and `resetFixture`
