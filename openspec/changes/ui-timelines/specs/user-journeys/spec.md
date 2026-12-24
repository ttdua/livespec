## MODIFIED Requirements

### Requirement: Seeding outside the agent
A journey SHALL seed data the UI cannot create yet only by calling the dev fixture remote functions through the seed helper, in a `beforeEach` hook or in its body before its first user action, and seeding MUST NOT simulate user actions. The `browser.evaluate` calls of the seed helper SHALL be limited to seeding and resetting, with the fixture functions the repository's journey check allows; seeding MUST run identically in record and replay. A journey that holds a fixture clone MAY call `releaseClone` from its body to stand in for the remote finishing, which the UI cannot cause.

#### Scenario: Seed does not operate the UI
- **WHEN** a journey needs a project
- **THEN** the hook creates it through `seedProject` and the journey opens it with `app.open`, with no click, key press or form input made by the hook

#### Scenario: Usage is seeded through the fixture
- **WHEN** a journey needs usage records
- **THEN** the hook records them, with the changes and workflow events they belong to, through `seedUsage`, and the repository's journey check refuses a seed helper that calls a fixture function it does not allow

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
