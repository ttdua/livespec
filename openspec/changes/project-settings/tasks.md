## 1. Event catalog and system event bus

Blocked by: none

- [x] 1.1 Add `project.settings-changed` (`version`, `changed`) to `EventPayloads` and `EVENT_TYPE_KEYS` in `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` to 20 types and the payload check
- [x] 1.2 Extract the delivery loop of `InMemoryEventBus` so a non-recording bus can share it
- [x] 1.3 Add `createEventBus()` to `packages/contracts/src/system/` and run `describeEventBusContract` against it

## 2. Projects package and domain model

Blocked by: 1

- [x] 2.1 Scaffold `packages/projects` (`@livespec/projects`, entries `.` and `./fakes`, dependencies `@livespec/contracts`, `@livespec/store`, `kysely` pinned to the store's version) and run `bun install`
- [x] 2.2 Domain values: forge kinds, `ProjectSettings`, `AppSettings`, setting names, defaults, `SettingsIssue` and the `invalid-settings` error
- [x] 2.3 Validators: new project input, project settings patch, app settings patch, all issues with dotted paths, unknown keys reported
- [x] 2.4 Decide functions: `createProject`, `changeProjectSettings`, `changeAppSettings`, `defaultAppSettings(home)`, with version check before comparison, no-op detection and changed paths
- [x] 2.5 Repository test guard: domain purity and no `AgentSessionPort` in `packages/projects/src` (`tests/repo/projects-guard.test.ts`)

## 3. Persistence: migrations, SQLite and in-memory repositories

Blocked by: 2

- [x] 3.1 `ProjectsTables` and the `projects` migration set (tables, unique repository index, history tables)
- [x] 3.2 Repository ports (`ProjectRepository` with `list()`, `AppSettingsRepository`) in `server/ports.ts`
- [x] 3.3 Shared repository contract tests; in-memory repositories in the `fakes` entry pass them
- [x] 3.4 SQLite repositories pass them, with optimistic version update, `project-exists` from the unique index, and re-validation on read that throws naming the project

## 4. Application services

Blocked by: 3

- [x] 4.1 `AppSettingsService`: `ensure(home)`, `get()`, `change(expectedVersion, patch)`, `history()`
- [x] 4.2 `ProjectService`: `add(input)`, `get(id)`, `list()`, `changeSettings(id, expectedVersion, patch)`, `history(id)`; one transaction per command, events published after commit, publish failures logged
- [x] 4.4 Wrap every command of both services in a `Tracer` span `projects.<command>` with `project.id` and `error.code` attributes
- [x] 4.3 Service tests for every `project-settings` scenario not covered by groups 2 and 3, on a test store with fakes

## 5. Composition root wiring

Blocked by: 1, 4

- [ ] 5.1 `AppDatabase` includes `ProjectsTables`; new tokens `EventBusToken`, `ProjectsToken`, `AppSettingsToken`
- [ ] 5.2 `wireApp` takes the event bus and binds both services (with the bound `Tracer`); `composeApp(config, { home })` migrates `projectsMigrations` and ensures app settings
- [ ] 5.3 `main.ts` and `hooks.server.ts` pass `readProcessInput().home`; `apps/web/package.json` depends on `@livespec/projects`
- [ ] 5.4 Update `tests/web/composition/*` for the modified scenarios and run `bun run check`
