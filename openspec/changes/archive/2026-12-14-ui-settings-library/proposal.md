## Why

Workflow packs, the skill library and the MCP library are merged as services, but a user cannot reach them: no project can switch its pack, disable a shared skill or opt in to an MCP server, and the telemetry DSN can only be set by editing `config.toml` by hand. This change adds the settings screens that close that gap, following the remote functions rules so each page costs a fixed number of requests.

## What Changes

- New app settings area `/settings` with three tabs:
  - **App**: the `config.toml` form (telemetry DSN as the secret field `_dsn`, environment, traces sample rate, logs, log level) with read-only values marked by source and a "Restart to apply" notice after a save; the projects root and session limits, following `app.settings-changed` live.
  - **Skills**: import a git or folder source, update a source (new versions), every skill with its versions.
  - **MCP servers**: add, edit, remove and check library servers, with the stored-text hint, the `LIVESPEC_*` variable warning and the resolution of each variable after a check.
- New project settings page `/projects/<id>/settings`, linked from the project header: workflow pack switch (disabled with the holders listed), per-project skill state, MCP opt-ins with roles and phase kinds, the runtime deny list with forge/git review hints, and a maintenance section with "Init specs" (disabled with its reason until `spec-init` ships).
- Remote functions per `30-platform.md` §1b: one `query` per page, `form.for(id)` per row edit that `.set`s the page query, one `query.live` for app settings.
- User journeys for every new user scenario, with the recorded cache.

**Allowed source locations (skill-library)**
- From: a `folder` source is any absolute path.
- To: a `folder` source must resolve, after following links, inside one of the library's allowed folder roots (the user's home in the application); otherwise `invalid-source`.
- Reason: the settings UI exposes import to the browser; a folder import must not read system folders (`skill-library` note on #64).
- Impact: non-breaking for existing callers that pass no roots (tests); the application passes the home directory.

**Versions read (skill-library)**
- From: versions are read per skill (`listVersions(name)`).
- To: one read also returns the versions of every skill.
- Reason: the Skills tab shows every skill's versions with a fixed number of service calls.
- Impact: additive.

**Start check (mcp-library)**
- From: a check stores the outcome, message, missing names and tools.
- To: a check also stores, per declared variable, where it resolved (`environment`, `keychain` or `missing`); the secret source reports where a value came from.
- Reason: carried over from `mcp-library` verify (D5): the user must see where each variable is resolved.
- Impact: `SecretSource.get` returns the value with its origin (internal callers only); one additive nullable column on `mcp_servers`.

**Seeding outside the agent (user-journeys)**
- From: the seed helper allows `seedProject`, `seedUsage` and `resetFixture`.
- To: it also allows `seedSettings`, which seeds packs, holders, skill sources, MCP servers and runtime reports.
- Reason: the UI cannot create a second pack, a holder or a runtime report.
- Impact: dev-only.

## Capabilities

### New Capabilities
- `ui-settings-library`: the app settings area (App, Skills, MCP servers tabs) and the project settings page (workflow pack, skills, MCP servers, runtime tools, maintenance), their remote functions and live update.

### Modified Capabilities
- `skill-library`: folder sources limited to allowed roots; one read for every skill's versions.
- `mcp-library`: the secret source reports a value's origin; a check records each variable's resolution.
- `user-journeys`: the seed helper also allows `seedSettings`.

## Impact

- `apps/web`: new feature `src/lib/features/settings/` (schemas, server, remote, hooks, components); routes `src/routes/settings/+page.svelte` and `src/routes/projects/[project]/settings/+page.svelte`; links in `ProjectHeader.svelte` and `src/routes/+page.svelte`; composition binds the config settings service and the `SpecInit` port; dev fixture `seedSettings` and dev adapters for the MCP probe, secret source, holder source and skill folder root.
- `packages/skills`: `folderRoots` dependency and `listAllVersions()`.
- `packages/mcp-library`: `SecretSource` result shape, `check_variables` column (migration), check view.
- Tests: `tests/web/settings/*`, Playwright request-count and live checks, journeys under `tests/journeys/settings-*.journey.ts` with `.e2e/cache/`.
- No new third-party dependency.
