## MODIFIED Requirements

### Requirement: Seeding outside the agent
A journey SHALL seed data the UI cannot create yet only by calling the dev fixture remote functions from a `beforeEach` hook, and MUST NOT simulate user actions in the hook. The `browser.evaluate` calls of the hook SHALL be limited to seeding and resetting (`seedProject`, `seedUsage`, `seedSettings`, `seedWaitingRequest`, `seedChat`, `seedTimeline`, `seedClone`, `resetFixture`); the hook MUST run identically in record and replay. A journey that holds a fixture clone MAY call `releaseClone` from its body to stand in for the remote finishing, which the UI cannot cause.

#### Scenario: Seed does not operate the UI
- **WHEN** a journey needs a project
- **THEN** the hook creates it through `seedProject` and the journey opens it with `app.open`, with no click, key press or form input made by the hook

#### Scenario: Usage is seeded through the fixture
- **WHEN** a journey needs usage records
- **THEN** the hook records them, with the changes and workflow events they belong to, through `seedUsage`, and the seed helper refuses any other fixture function than `seedProject`, `seedUsage`, `seedSettings`, `seedWaitingRequest`, `seedChat`, `seedTimeline`, `seedClone`, `releaseClone` and `resetFixture`

#### Scenario: Settings data is seeded through the fixture
- **WHEN** a journey needs a second workflow pack, a pack holder, a skill source folder, an MCP server or a runtime report
- **THEN** the hook creates them through `seedSettings`, which returns the seeded project ids and fixture paths

#### Scenario: Waiting requests are seeded through the fixture
- **WHEN** a journey needs requests waiting for the user in a project
- **THEN** the hook stores them through `seedWaitingRequest`, which publishes `request.opened` for each, and the journey opens the project with `app.open`

#### Scenario: Chat is seeded through the fixture
- **WHEN** a journey needs chat messages, their routing and forge issues or pull requests
- **THEN** the hook stores them through `seedChat`, which returns the seeded message ids, and the journey opens the chat with `app.open`

#### Scenario: Clone progress is held by the fixture
- **WHEN** a journey needs a clone that pauses at 40 percent
- **THEN** the hook arranges it through `seedClone` with `pause-at:40`, and the journey lets it finish through `releaseClone` after checking the progress, with no timed hold

#### Scenario: Timelines are seeded through the fixture
- **WHEN** a journey needs a change or Shaping with past steps, units, reviews and agent sessions
- **THEN** the hook stores them through `seedTimeline`, whose sessions run on a scripted agent, and the journey opens the dialog with `app.open`
