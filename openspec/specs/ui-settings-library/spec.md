# ui-settings-library Specification

## Purpose

Defines the settings screens of the livespec web UI: the app settings pages, each at its own path under one layout, with the App page at `/settings` (the `config.toml` form with the secret DSN, read-only values marked by source and a restart notice, plus the app settings followed live), the Skills page at `/settings/skills` (import, update and versions of shared skills) and the MCP servers page at `/settings/mcp` (add, edit, remove and check library servers), while `ui-settings-pools` defines the Pools and Deciders pages and the project `Models` section; and the project settings page at `/projects/<id>/settings` with the workflow pack switch and its holders, per-project skill state, MCP opt-ins with roles and phase kinds, the runtime deny list, the writable folders and the maintenance section; each page read by one query per store and each edit updating its page in the same request.

## Requirements

### Requirement: Settings areas
The application SHALL have the app settings pages `App` (`/settings`), `Pools` (`/settings/pools`), `Deciders` (`/settings/deciders`), `Skills` (`/settings/skills`) and `MCP servers` (`/settings/mcp`), which this specification also calls tabs, each at its own path under one layout whose navigation links them in that order and marks the current one, and a project settings page at `/projects/<id>/settings` with the sections `Workflow pack`, `Models`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders` and `Maintenance`, in that order. The home page MUST link to `/settings` and the project header MUST link to the project settings page, both with the text `Settings`. An unknown or malformed project id on the project settings page SHALL give a 404 "Project not found" page.

#### Scenario: Open the app settings
- **WHEN** the user clicks `Settings` on the home page
- **THEN** the URL is `/settings`, the navigation shows `App`, `Pools`, `Deciders`, `Skills`, `MCP servers` in that order and `App` is current

#### Scenario: Switch the settings page
- **WHEN** the user clicks `Skills` in the settings navigation
- **THEN** the URL is `/settings/skills`, `Skills` is current, and after a reload the same page is shown

#### Scenario: Open the project settings
- **WHEN** the user clicks `Settings` in the header of a project
- **THEN** the URL is `/projects/<id>/settings` and the sections `Workflow pack`, `Models`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders`, `Maintenance` are shown in that order

#### Scenario: Unknown project settings
- **WHEN** `/projects/<id>/settings` is requested for an id with no project
- **THEN** the response status is 404 and the page says "Project not found"

### Requirement: Workflow pack switch
The `Workflow pack` section SHALL list every installed pack with its current version number, mark the project's pack as current, and let the user switch to another installed pack. While the project has holders (started and not closed changes, open Shapings), the switch MUST be disabled and the section MUST say why ("The pack cannot change while work is in progress.") and list each holder by kind and title (its id when it has no title). A switch refused by the service (`pack-switch-refused`, `pack-not-installed`, `settings-conflict`) SHALL show the refusal and leave the shown pack unchanged.

#### Scenario: Switch the pack
- **WHEN** the user switches the pack of a project without holders to `fixture-pack`
- **THEN** `fixture-pack` is marked as the project's pack, and after a reload it still is

#### Scenario: Switch disabled while work is in progress
- **WHEN** the user opens the project settings of a project with a started change titled `Rate limit`
- **THEN** the pack switch is disabled, the section says "The pack cannot change while work is in progress." and lists the change `Rate limit`

#### Scenario: Refused switch keeps the pack
- **WHEN** a holder appears after the page was loaded and the switch is submitted
- **THEN** the section shows the refusal naming the holder and the project's pack is unchanged

### Requirement: Skill library management
The `Skills` tab SHALL list every skill source (kind, location, ref for git, revision, fetch time) and every shared skill (name, description, latest version, orphaned mark), and let the user:
- import a source: a git repository (`https:` URL and ref) or an absolute folder path;
- update a source;
- open a skill's versions, listing each version number, content hash prefix, revision and fetch time, newest first.

An import or update failure MUST be shown with a message for its code (`no-skills`, `invalid-skill` with each file issue, `name-taken`, `source-exists`, `unreachable`, `not-found`, `too-large`, `invalid-source`), and an update that changes nothing MUST say "Already up to date." An update that changes skills SHALL show the added, updated, orphaned and restored names.

#### Scenario: Import a folder source
- **WHEN** the user imports the folder holding skills `fixture-a` and `fixture-b`
- **THEN** the list shows `fixture-a` and `fixture-b` at version 1 and the source with kind `folder`

#### Scenario: Update creates a new version
- **WHEN** the user updates a source whose skill `fixture-a` has changed files since the import
- **THEN** the result lists `fixture-a` as updated, and `fixture-a`'s versions list versions 2 and 1

#### Scenario: Unchanged update
- **WHEN** the user updates a source whose files did not change
- **THEN** the tab says "Already up to date." and no version is added

#### Scenario: Folder outside home is refused
- **WHEN** the user imports a folder outside the user's home folder
- **THEN** the folder path field shows "The folder must be inside your home folder." and no source is added

#### Scenario: Import failure is named
- **WHEN** the user imports a folder that holds no skill
- **THEN** the tab shows "No skills found in this source." and no source is added

### Requirement: Project skill state
The project `Skills` section SHALL list every shared skill with the project's setting: enabled or disabled, and its role and phase-kind limits ("All roles", "All phases" when none). The user SHALL be able to disable a skill, enable it, and limit it to selected roles and phase kinds; an empty selection means no limit. An `invalid-setting` refusal SHALL be shown on the skill's row.

#### Scenario: Disable a skill for a project
- **WHEN** the user disables `fixture-a` in a project's settings
- **THEN** `fixture-a` is shown as disabled, and after a reload it still is, while another project still shows it enabled

#### Scenario: Limit a skill to roles
- **WHEN** the user limits `fixture-a` to the role `main`
- **THEN** `fixture-a` shows the limit `main` and "All phases"

### Requirement: MCP library management
The `MCP servers` tab SHALL list every library server (name, transport summary, variables, last check) and let the user add, edit and remove a server: a name, a transport (`stdio` with an absolute command and arguments, or `http` with a URL and header templates) and variable names. Next to the arguments and the headers the form MUST show "Stored as plain text. Put secrets in variables and reference them as ${NAME}." A variable name starting with `LIVESPEC_` MUST show the warning "livespec uses this variable itself; its value would be passed to the server." without refusing it. An `invalid-server` refusal MUST be shown on the field it names; `name-taken` on the name. Removing a server SHALL ask for confirmation ("Remove <name>? Projects that use it lose it.").

#### Scenario: Add a server
- **WHEN** the user adds server `notes` with command `/usr/local/bin/notes-mcp` and variable `NOTES_TOKEN`
- **THEN** `notes` is listed with transport `stdio` and variable `NOTES_TOKEN` and no check

#### Scenario: Stored-text hint
- **WHEN** the user opens the add-server form
- **THEN** the hint "Stored as plain text. Put secrets in variables and reference them as ${NAME}." is shown next to the arguments and next to the headers

#### Scenario: Daemon variable warning
- **WHEN** the user declares the variable `LIVESPEC_TELEMETRY_DSN` in the add-server form
- **THEN** the form shows "livespec uses this variable itself; its value would be passed to the server." next to it, and the server can still be added

#### Scenario: Invalid command is shown on its field
- **WHEN** the user adds a stdio server with the command `npx`
- **THEN** the command field shows the refusal and no server is added

#### Scenario: Remove a server
- **WHEN** the user removes server `docs` and confirms
- **THEN** `docs` is no longer listed

### Requirement: MCP server check
The user SHALL be able to check a library server. After a check the server row MUST show the outcome (`ok`, `missing-variable`, `start-failed`, `timeout`, `protocol-error`) in words, the message for a failed check, the tools with their descriptions for an `ok` check, and for each declared variable where it resolved: `environment`, `keychain` or `missing`. No variable value is ever shown.

#### Scenario: Check lists tools and variable sources
- **WHEN** server `docs` declares `DOCS_TOKEN` (set in the environment) and `DOCS_URL` (in the keychain) and the user checks it
- **THEN** the row shows `ok`, the tools `search` and `fetch`, `DOCS_TOKEN` from `environment` and `DOCS_URL` from `keychain`

#### Scenario: Missing variable is named
- **WHEN** server `wiki` declares `WIKI_TOKEN`, which neither the environment nor the keychain holds, and the user checks it
- **THEN** the row shows `missing-variable` and `WIKI_TOKEN` as `missing`

### Requirement: Project MCP opt-in
The project `MCP servers` section SHALL list every library server with the project's opt-in: off, or on with its role and phase-kind limits ("All roles", "All phases" when none). The user SHALL be able to opt in, change the limits and opt out; an empty selection means no limit. A server is off by default.

#### Scenario: Opt in with a role limit
- **WHEN** the user opts the project in to `docs` limited to the roles `main` and `reviewer`
- **THEN** `docs` is shown on with `main`, `reviewer` and "All phases", and after a reload it still is

#### Scenario: Opt out
- **WHEN** the user opts the project out of `docs`
- **THEN** `docs` is shown off

### Requirement: Runtime deny list
The `Runtime tools` section SHALL show, per agent of the worker pool, the MCP servers and extension tools the runtime last reported (with the report time, or "Not reported yet"), each with the roles it is denied for ("Allowed" when none), and the project's denials that match nothing reported. The user SHALL be able to deny a server or tool for every role or for one role, and remove a denial. A server flagged as forge or git MUST show "Can write to the forge or push. Review before allowing." and MUST NOT be denied unless the user denies it.

#### Scenario: Deny a tool for a role
- **WHEN** the user denies the tool `web_search` of agent `pi` for the role `reviewer`
- **THEN** `web_search` shows denied for `reviewer`, and after a reload it still does

#### Scenario: Flagged server is only a hint
- **WHEN** the user opens the project settings and agent `pi` reported the server `github`
- **THEN** `github` shows "Can write to the forge or push. Review before allowing." and "Allowed"

#### Scenario: Remove a denial
- **WHEN** the user removes the denial of server `github` for every role
- **THEN** `github` shows "Allowed"

### Requirement: Project maintenance
The `Maintenance` section SHALL offer "Init specs", which starts spec initialisation through the `SpecInit` port. When the port reports spec init unavailable, the button MUST be disabled and show the port's reason; when a spec-init change is already open, the button MUST be disabled and name that change. The composition root SHALL bind an adapter that reports "Spec init is not available yet." until the `spec-init` change binds its own.

#### Scenario: Init specs not available yet
- **WHEN** the user opens the project settings
- **THEN** "Init specs" is disabled and the section says "Spec init is not available yet."

#### Scenario: Init specs starts a change
- **WHEN** the user clicks "Init specs" while the `SpecInit` port reports spec init available
- **THEN** the port is asked to start spec init for the project, and the section names the change it returned

### Requirement: App config form
The `App` tab SHALL show a form for the `config.toml` settings `_dsn` (Telemetry DSN), `environment`, `tracesSampleRate`, `logs` and `level`, read through `readSettingsView()`. A field that is not editable MUST be disabled and show "Set by <source>" (`argv` → "command line", `env` → "environment"). The DSN field MUST never be filled: it shows "Set" or "Not set", an empty DSN on save keeps the stored one, and a separate "Clear DSN" choice removes it. A save SHALL write through the settings write; each issue with a field MUST be shown on that field and a form-level issue above the form; a successful save MUST show "Saved. Restart livespec to apply." A `config.toml` that cannot be read MUST show its `config.toml:` message instead of the form.

#### Scenario: Save the log level
- **WHEN** the user sets the log level to `warn` and saves
- **THEN** the form shows "Saved. Restart livespec to apply." and, after a reload, the log level is `warn`

#### Scenario: Invalid sample rate is refused
- **WHEN** the user sets the traces sample rate to `2` and saves
- **THEN** the traces sample rate field shows its refusal, no restart notice is shown and the stored rate is unchanged

#### Scenario: Saved DSN is not shown again
- **WHEN** the user enters the DSN `https://key@errors.example/1` and saves
- **THEN** after a reload the DSN field is empty and shows "Set"

#### Scenario: Clear the DSN
- **WHEN** the user chooses "Clear DSN" while a DSN is stored, and saves
- **THEN** the DSN field shows "Not set"

#### Scenario: Value from the environment is read-only
- **WHEN** `LIVESPEC_LOG_LEVEL=debug` is set for the daemon and the App tab is opened
- **THEN** the log level field is disabled, shows `debug` and "Set by environment"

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

### Requirement: Writable folders section
The `Writable folders` section of the project settings page SHALL show the project's `writableFolders` in one text field, one path per line, say that reviewers and verifiers may write to these folders besides the build folders git ignores, and let the user save the list. Blank lines and spaces around a path SHALL be dropped. A refused save SHALL show each issue with the path it is about, or the refusal's message, and keep the text the user entered.

#### Scenario: Save a writable folder
- **WHEN** the user enters `node_modules/.cache` in the `Writable folders` section and saves
- **THEN** the section shows `node_modules/.cache`, and after a reload it still does

#### Scenario: Refused writable folder
- **WHEN** the user enters `../outside` and saves
- **THEN** the section shows an issue naming `../outside`, the field still holds it, and after a reload the stored list is unchanged
