## Why

Later changes need a Project to attach work to and the settings that steer it: `change-lifecycle` reads the workflow pack and gate settings, `ui-connections-projects` adds and lists projects, and the session pool reads the mode and the frontier switch when it creates a session. None of this exists yet. This change delivers the Project aggregate, project settings and app settings as validated domain code stored in SQLite, with history, so those changes can build on a stable model.

## What Changes

- New package `@livespec/projects` (`packages/projects`), part of the `workflow-core` module:
  - Project aggregate: repository (forge, host, owner, name), integration branch, clone path, and project settings: connection reference and orchestrator model (chosen when the project is added), mode `standard`, frontier switch off, `planGate` `always`, `dependencyBlock` `start`, `specConcurrency` `lock`, workflow pack `agent-skills`.
  - App settings: projects root `<home>/ls_projects`, total sessions 8, concurrent shaping sessions 2.
  - Validation that refuses invalid input as a whole with one issue per field path.
  - Settings history for project and app settings: one numbered version per accepted change.
  - Listing projects, for the project list screen of `ui-connections-projects`.
  - SQLite tables through the store's module migrations, and services that write in one transaction, publish events after commit, and trace each command through the `Tracer` port.
- **Domain event catalog** (`domain-contracts`)
  - From: a closed catalog of 19 event types.
  - To: 20 types; `project.settings-changed` with the new settings version and the names of the changed settings.
  - Reason: changing the mode (or any project setting) must emit an event, and the catalog requires new events to be added to it.
  - Impact: non-breaking; exhaustive switches over `DomainEvent["type"]` must handle the new type.
- **System event bus** (`domain-contracts`): the `system` entry gains an in-process `EventBus` adapter, so the app can publish events in production (today only the recording fake exists).
- **Composition root** (`composition-root`)
  - From: binds the store (outbox migrations only), `Clock`, `IdGenerator`, `Logger`, `Tracer`.
  - To: also runs the projects migrations, binds the system `EventBus` and the project and app settings services, and stores the default app settings on first start; `composeApp` receives the home directory from its caller.
  - Reason: the services must be reachable from request handlers; the home directory is needed for the projects root default without reading the environment.
  - Impact: callers of `composeApp` (`main.ts`, `hooks.server.ts`) pass `home`.

Out of scope: cloning and worktrees, forge connections and tokens, pools, deciders, the tier mix of each mode and the difficulty → model mapping, workflow pack contents, `config.toml` settings, and any UI.

## Capabilities

### New Capabilities
- `project-settings`: the Project aggregate, project settings and app settings with their defaults, validation, history and the settings-changed event.

### Modified Capabilities
- `domain-contracts`: the domain event catalog gains `project.settings-changed`; the `system` entry gains an in-process `EventBus`.
- `composition-root`: the composition root migrates the projects tables, binds the event bus and the settings services, and takes the home directory.

## Impact

- New: `packages/projects` (depends on `@livespec/contracts`, `@livespec/store`, `kysely`).
- Modified: `packages/contracts/src/events/catalog.ts` and its tests, `packages/contracts/src/system/`, `apps/web/src/lib/server/composition/*`, `apps/web/src/main.ts`, `apps/web/src/hooks.server.ts`, `apps/web/package.json`, `tests/web/composition/*`.
- Database: new tables `projects`, `project_settings_versions`, `app_settings`, `app_settings_versions` in the shared SQLite file.
