## Design Summary

Settings screens for the three merged libraries (workflow packs, shared skills, MCP servers) and the app settings page for `config.toml`, built on the services the composition root already binds (`PacksToken`, `SkillLibraryToken`, `McpLibraryToken`, `ProjectsToken`, `AppSettingsToken`, the config settings service). Scope, out of scope and acceptance criteria are settled by issue #64; the issue lists no open questions. The one decision left open by a dependency (folder imports, from the `skill-library` note on #64) was settled in this brainstorm.

**Why:** the libraries exist as services but a user cannot reach them; without these screens no project can switch its pack, enable a skill or opt in to an MCP server, and the telemetry DSN can only be set by hand in `config.toml`.

**Who:** the single local user of the workbench.

### Two settings areas

- **App settings** (`/settings`), what applies to every project:
  - *App*: `config.toml` fields (telemetry DSN as a secret, environment, traces sample rate, logs on/off, log level), each read-only value marked with its source; the projects root and session limits (app settings from `project-settings`). A save shows "Restart to apply" for `config.toml` values.
  - *Skills*: import a source (git `https:` URL + ref, or an absolute folder under the user's home), update a source (creates new versions), list skills with their versions, orphaned skills marked; every library error code shown in words.
  - *MCP servers*: add, edit and remove a server (stdio command and arguments, or HTTP URL and header templates; variable names), with the hint that arguments and headers are stored text and secrets belong in variables referenced as `${NAME}`; a warning when a variable is named `LIVESPEC_*`; "Check" shows the outcome, the tools, and per variable where it resolved (`environment`, `keychain`, `missing`).
- **Project settings** (`/projects/<id>/settings`, linked from the project header), what one project chooses:
  - *Workflow pack*: the current pack and the installed packs; the switch is disabled while changes or Shapings hold the lock, shows why, and lists the holders.
  - *Skills*: every shared skill enabled by default; disable one, or limit it to roles and phase kinds.
  - *MCP servers*: opt in to a library server with optional role and phase-kind limits, change the limits, opt out.
  - *Runtime tools*: per agent, the servers and tools the runtime reported; deny or allow per role or for every role; forge or git servers flagged with a review hint, never denied automatically; denials that match nothing reported listed.
  - *Maintenance*: "Init specs" (the action comes from `spec-init`; until it ships the button is disabled with the reason). "Delete project" joins this section in `project-delete` (#169).

### Behaviour rules

- One request reads a whole settings page whatever the number of rows; every edit updates the page from its own result.
- The saved DSN is never shown again, only "set" or "not set"; an empty DSN field keeps the stored one.
- An invalid value is refused with its field named next to the input (for example the traces sample rate).
- App settings follow `app.settings-changed` live (a change in another tab shows without reload).
- Every user scenario of the new spec has one e2e Army journey with its recorded cache, and the change lists the scenario ↔ journey matrix.

### Changes to specified requirements

- `skill-library` › "Import a source" and "Allowed source locations": **altered**. The settings import refuses a folder outside the user's home. Decided here: limit folder imports to paths under the home directory (resolved, so a link cannot escape), refused as `invalid-source` on the path field. The service rule for git URLs is unchanged.
- `skill-library`: versions are read per skill today (`listVersions(name)`); a page that shows every skill's versions needs one read for all of them. **Added** requirement, existing ones unchanged.
- `mcp-library` › "Start check" and "Check with a missing variable": **altered**. A check also records where each declared variable resolved (`environment`, `keychain` or `missing`), never the value.
- `ui-shell-dialogs` › "Project navigation": **not altered**. The Settings link lives in the project header, outside the navigation the requirement fixes.
- `workflow-packs` › "Pack switch guard", "Pack list read"; `project-settings` › "Changing project settings", "Changing app settings"; `app-config` › "Settings view", "Settings write", "Secret write", "Settings write issues"; `mcp-library` › "Project opt-in", "Runtime deny list", "Forge and git flag", "Library list read", "Runtime tools list read"; `skill-library` › "Project skill settings", "Update from source": used as specified.

## Alternatives Considered

### Alternative A: Two route areas, app and project (chosen)
- **Approach**: `/settings` for app-level settings and the libraries, `/projects/<id>/settings` for the project's choices; one page query each.
- **Pros**: the scope of an edit is plain from where it is made; one query per page; deep links work; the place `project-delete` expects ("project maintenance section in the project settings") exists.
- **Cons**: two pages to build and two queries to keep fixed.
- **Why chosen**: see Agreed Approach.

### Alternative B: Settings as dialog kinds
- **Approach**: register `settings` dialog kinds on the dialog stack.
- **Pros**: reuses the two-panel layout.
- **Cons**: dialogs are for items (requests, changes); a settings page with tabs and forms does not fit a two-panel item view, and deep links per section get awkward.
- **Why not chosen**: wrong shape for a settings page.

### Alternative C: Libraries inside the project settings only
- **Approach**: one page per project holding both library management and the project's choices.
- **Pros**: one page.
- **Cons**: importing or editing a library item from a project page silently changes every project; app-level config has no home.
- **Why not chosen**: hides the scope of an edit.

## Agreed Approach

Alternative A. The user approved it together with the design above: the app area holds what changes every project (config, library contents), the project area holds what one project chooses (pack, skill state, opt-ins, denials, maintenance).

## Key Decisions

- Folder imports are limited to paths under the user's home directory (option 1 of three: home only / unrestricted behind the daemon guard / native chooser).
- Settings live in two route areas, app (`/settings`) and project (`/projects/<id>/settings`); the project page is linked from the project header, not the project navigation.
- "Init specs" is shown now, disabled with its reason until `spec-init` provides the action; the action is reached through a port with an in-memory fake.
- Library pages update from each edit's own result; only app settings follow a live event, because no library event exists in the app event catalog. A library edit made in another tab shows after reload.
- Seed data for packs, holders, skills and MCP servers goes through `tests/journeys/support/seed.ts` and the dev fixture.

## Open Questions

- None.
