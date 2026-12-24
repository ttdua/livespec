# browser-tests Specification

## Purpose

Defines how livespec tests its web app in a real browser: e2e Army as the only runner, user journeys and technical checks as two groups that run side by side, user actions through `agent.act` with a reviewed list of native exceptions, and run data that stays inside the worktree.

## Requirements

### Requirement: One browser test runner
Every browser test SHALL run with e2e Army, in one of two groups: journeys in `tests/journeys/**/*.journey.ts` (target `journeys`) and technical checks in `tests/e2e/**/*.check.ts` (target `technical`). A `package.json` MUST NOT declare `playwright` or `@playwright/test`, and no repository code MUST import `@playwright/test`.

#### Scenario: Playwright is gone
- **WHEN** `task test:unit` runs
- **THEN** a repository test finds no `playwright` or `@playwright/test` dependency in any manifest, no `playwright.config.ts`, and no import of `@playwright/test` in a TypeScript file under `apps/`, `packages/*/src/`, `packages/*/tests/`, `scripts/`, `tests/` or `e2e/`; bundled agent skills are not scanned

### Requirement: Technical checks
Technical checks SHALL cover behaviour that is not a user scenario, such as request counts, live streams, races, refused requests, secrets in responses and the built binary. Their titles are free. They MUST check results with a deterministic `expect` and MUST NOT use `agent.assert`, `agent.waitFor` or `agent.extract`. `task e2e:technical:replay` SHALL build the web app and replay them strictly without a model, and `task e2e:technical:record` SHALL record missing entries.

#### Scenario: Replay without a model
- **WHEN** `task e2e:technical:replay` runs with the committed cache and no `E2E_MODEL_*` variable
- **THEN** every technical check passes and no model token is used

#### Scenario: Model-judged result is refused
- **WHEN** a file under `tests/e2e/` calls `agent.assert`, `agent.waitFor` or `agent.extract`
- **THEN** `task test:unit` fails and names that file

### Requirement: Agent first actions
Journeys and technical checks SHALL perform every user action with `agent.act`. A native action MUST be used only when the agent step cannot be replayed because it changes no visible control or route, as shown by a recording attempt, or when no user goal can express the action, such as an action at an exact moment inside a race, an exact scroll offset or a swallowed browser event.

#### Scenario: Unlisted native action is refused
- **WHEN** a file under `tests/e2e/`, `tests/journeys/` or `e2e/` makes a counted native call that the native action list does not name
- **THEN** `task test:unit` fails and names the file and the line

#### Scenario: Browser back is counted
- **WHEN** a check calls `screen.back()` and the native action list does not name it
- **THEN** `task test:unit` fails and names the file and the line

#### Scenario: Agent action needs no entry
- **WHEN** a technical check performs its action with `agent.act` and checks it with `expect`
- **THEN** the guard accepts it

#### Scenario: Convenience is not a reason
- **WHEN** a reviewer finds an entry justified by speed, cost or stability
- **THEN** the entry is refused and the step is written with `agent.act`

### Requirement: Calls that are not user actions
Opening or reloading a page, seeding through the dev fixture, reading the page, observing or intercepting requests, controlling the clock and starting a second session SHALL NOT count as user actions and MAY use the native API.

#### Scenario: Opening a page needs no entry
- **WHEN** a check calls `screen.navigate`, `screen.reload`, `context.route`, `context.trackRequests`, `context.clock`, `context.newScreen` or `launch`
- **THEN** the guard accepts it without an entry

### Requirement: Counted native calls
The guard SHALL count these native calls: locator actions, `keyboard`, `mouse`, `screen.back`, `screen.forward`, scrolling, tapping at a point, and every `evaluate`.

#### Scenario: Every evaluate is counted
- **WHEN** a check reads a value through `screen.evaluate` and the native action list does not name the call
- **THEN** `task test:unit` fails and names the file and the line

### Requirement: Native action list
`tests/repo/native-actions.json` SHALL list each counted call with its `file`, `line` text, `count`, `test` (the test title, or the name of the helper that holds the call, in a support file or in the check file), `kind` (`not-replayable`, `not-expressible` or `not-an-action`) and a non-empty `reason`. An `evaluate` call that only reads the page or calls the dev fixture SHALL be listed as `not-an-action`. A stale entry MUST fail `task test:unit`.

#### Scenario: Stale entry is refused
- **WHEN** a listed native call is removed from its file and its entry stays
- **THEN** `task test:unit` fails and names the entry

#### Scenario: Entry without a reason is refused
- **WHEN** an entry has an empty `reason` or `test`, or an unknown `kind`
- **THEN** `task test:unit` fails and names the entry

### Requirement: Test run directory
Each group SHALL keep its app data, app log and temporary files in `.e2e/run/<group>/` inside the worktree, and its report in `.e2e/<group>/`. The group's tasks SHALL empty the run directory before each run, read-only files included, and SHALL make it the temporary directory of the runner, the browser and the app, also when the shell already sets `TMPDIR`.

#### Scenario: Each run starts empty
- **WHEN** a run directory holds read-only materialised skills from an earlier run and the group's task starts
- **THEN** its data directory is empty before the app starts

#### Scenario: Exported data directory is ignored
- **WHEN** the shell exports `LIVESPEC_DATA_DIR` and a group runs
- **THEN** the app under test uses `.e2e/run/<group>/data`

### Requirement: No leftovers in the system temp folder
A run of either group MUST NOT add an entry to the system temp folder, whether it passes, fails or is interrupted. Listing tests or failing on a missing browser path MUST NOT create a data directory there.

#### Scenario: Interrupted run leaves the temp folder clean
- **WHEN** the shell's `TMPDIR` points to an empty directory and a technical run passes, fails or is killed while a test is running
- **THEN** that directory is still empty, and the next run empties what is left in `.e2e/run/technical/`

#### Scenario: Listing and a missing browser create nothing
- **WHEN** the shell's `TMPDIR` points to an empty directory, and `e2e list` runs or a run starts without `CHROME_HEADLESS_SHELL_PATH` and without a `chrome-headless-shell` on `PATH`
- **THEN** that directory holds no data directory

### Requirement: Groups run side by side
Each run SHALL serve the app on a free loopback port that it picks itself, so both groups can run at the same time in one worktree and in several worktrees. Tests MUST take the app origin from the runner and MUST NOT hardcode it. Two runs of the same group in one worktree at the same time are not supported.

#### Scenario: Both groups at the same time
- **WHEN** `task e2e:journeys:replay` and `task e2e:technical:replay` run at the same time in one worktree
- **THEN** both pass, each with its own server, data directory and report

#### Scenario: Hardcoded origin is refused
- **WHEN** a file under `tests/e2e/` or `tests/journeys/` holds `127.0.0.1:` followed by a fixed port number
- **THEN** `task test:unit` fails and names that file

#### Scenario: Technical checks in two worktrees
- **WHEN** `task e2e:technical:replay` runs in two worktrees at the same time
- **THEN** both pass

### Requirement: Browser test commands documented
`AGENTS.md` and the design docs SHALL name e2e Army as the only browser test runner. `AGENTS.md` SHALL document the replay and record tasks of both groups, the agent-first rule with the native action list, and that each run picks a free port. It MUST NOT mention Playwright or `LIVESPEC_E2E_PORT`.

#### Scenario: AGENTS.md describes one runner
- **WHEN** `task test:unit` runs
- **THEN** a repository test finds the four tasks, `tests/repo/native-actions.json` and "free port" in `AGENTS.md`, and neither `Playwright` nor `LIVESPEC_E2E_PORT` in `AGENTS.md` and `docs/design/workbench/`
