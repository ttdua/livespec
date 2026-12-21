## MODIFIED Requirements

### Requirement: App settings form
The `App` tab SHALL also show the app settings: projects root, the session limits `totalSessions` and `shapingSessions`, and the outbox retention as a choice of `1 day`, `7 days` or `30 days`, saved with the version they were read at. Issues MUST be shown on their fields; a `settings-conflict` MUST show "Settings changed since they were loaded. Reload and try again." Every shown app setting MUST update without reload when an `app.settings-changed` event is published.

#### Scenario: Change the session limit
- **WHEN** the user sets total sessions to `12` and saves
- **THEN** total sessions shows `12`, and after a reload it still does

#### Scenario: Change the outbox retention
- **WHEN** the user chooses `7 days` for the outbox retention and saves
- **THEN** the outbox retention shows `7 days`, and after a reload it still does

#### Scenario: Shaping limit above the total is refused
- **WHEN** the user sets shaping sessions to `9` while total sessions is `8` and saves
- **THEN** the shaping sessions field shows its refusal and the stored limits are unchanged

#### Scenario: Stale app settings save is refused
- **WHEN** app settings change elsewhere after the App tab was loaded, and its app settings form is then saved
- **THEN** the form shows "Settings changed since they were loaded. Reload and try again." and the stored settings are those of the other change

#### Scenario: Change from another tab shows live
- **WHEN** the App tab is open and app settings are changed elsewhere to total sessions `10`
- **THEN** total sessions shows `10` without a reload

### Requirement: Settings remote functions
The settings pages SHALL follow `30-platform.md` §1b:
- one `query` per settings store a page shows returns every row of it: `getAppConfig`, `getAppSettings` and `getFailedEffects` (App tab), `getSkillLibrary` (Skills tab), `getMcpLibrary` (MCP servers tab), `getProjectSettings(projectId)` (project page);
- each row edit is a `form.for(id)`, and every edit, the config form included, `.set`s the query it changed in the same request;
- app settings follow one `query.live` that yields the app settings version;
- every argument has a Valibot schema; the DSN field is named `_dsn`;
- every remote file lives in `features/settings/remote/` and is traced as `remote:<file>/<name>`.

A settings query MUST NOT make a service call per listed skill, server, tool, holder or failed effect; the runtime tools read is one call per worker-pool agent.

#### Scenario: Library page requests do not grow with rows
- **WHEN** the Skills tab is rendered with 1 and with 20 skills, and the MCP servers tab with 1 and with 20 servers
- **THEN** each pair makes the same number of remote requests and the same number of library service calls

#### Scenario: Failed effects reads do not grow with rows
- **WHEN** the `App` tab is rendered with 1 and with 20 failed effects
- **THEN** both make the same number of remote requests and the same number of failed effects service calls

#### Scenario: Project settings requests do not grow with rows
- **WHEN** the project settings page is rendered with 1 and with 20 skills, servers and reported tools, for the same agents
- **THEN** both make the same number of remote requests and the same number of service calls

#### Scenario: An edit refreshes in the same request
- **WHEN** a skill is disabled in a project's settings, a source is updated on the Skills tab, a server is checked on the MCP servers tab, and the config form is saved
- **THEN** each edit makes exactly one remote request and the page shows the new state from its response

#### Scenario: The DSN never reaches the browser
- **WHEN** `config.toml` holds a DSN and the App tab is loaded and saved
- **THEN** no response body of the page contains the DSN

## ADDED Requirements

### Requirement: Failed effects section
The `App` tab SHALL show, after the app settings, a "Failed effects" section listing every failed effect, newest first, with its kind, idempotency key, last error, failure time and a `Retry` button, or "No failed effects." when there is none. `Retry` SHALL retry the effect through the failed effects service, which wakes the dispatcher, and show the list read afterwards; retrying an effect no longer failed MUST change nothing.

#### Scenario: Failed effect is shown
- **WHEN** the dev fixture seeds a failed effect of kind `fixture.effect` with key `fixture:1` and last error `forge unavailable`, and the user opens the `App` tab
- **THEN** the "Failed effects" section shows `fixture.effect`, `fixture:1` and `forge unavailable` with a `Retry` button

#### Scenario: Retry runs the effect
- **WHEN** the user clicks `Retry` on the failed effect `fixture:1` whose handler now succeeds
- **THEN** the section shows "No failed effects.", and after a reload it still does

#### Scenario: No failed effects
- **WHEN** no effect is failed and the user opens the `App` tab
- **THEN** the "Failed effects" section shows "No failed effects."

