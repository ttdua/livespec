## Context

`@livespec/contracts` gives the kernel (`Result`, `DomainError`, branded ids incl. `ProjectId`, `RepoRef`, `ModelRef`, `PROJECT_MODES`), a closed event catalog and the `EventBus` port with only a recording fake. `@livespec/store` gives Kysely on `bun:sqlite`, per-module migrations and `transact`, which returns the recorded events after commit. The composition root (`apps/web/src/lib/server/composition/`) builds the app scope from `AppConfig`; `AppConfig` has no home directory and no domain settings (D29). Domain packages must not import `@livespec/di` (repo test) and must not read `process.env` (repo test).

## Goals / Non-Goals

**Goals:** a domain package for projects and settings with pure decision functions, SQLite persistence, application services, and wiring into the app scope.

**Non-Goals:** see the proposal's out-of-scope list; no HTTP endpoints or remote functions (the UI changes add them).

## Decisions

### D1. Package `@livespec/projects` with domain / server / store layers

```
packages/projects/src/
  domain/   values, validation, project, project-settings, app-settings (pure)
  server/   ports.ts, add-project, update-project-settings, app-settings services
  store/    schema + migrations, SQLite repositories
  fakes/    in-memory repositories (entry `@livespec/projects/fakes`)
  index.ts  public API
```

Why a package and not `apps/web/src/lib/server/...`: `change-lifecycle`, `mcp-library` and the session pool are packages or server code that need these types without importing the web app. Name follows the aggregate (`projects`), the module stays `workflow-core`. Domain files import only `@livespec/contracts` and never Kysely or `@livespec/store`; `server/` imports domain, ports, `transact` and Kysely types; `store/` holds the SQL. A repo guard enforces domain purity per directory and the absence of `AgentSessionPort` in all of `src/`.

### D2. Pure decide functions, services do load → decide → save in one transaction

`domain/` exposes functions such as `createProject(input, ctx)` and `changeProjectSettings(current, patch, ctx)` returning `Result<Decision, DomainError<…>>`; `ctx` carries `now` and ids, so domain code never reads the clock or generates ids. A decision holds the new state, the history version to append, and the events. Services open one `transact` per command, call the repository with `trx`, record the events, and after commit publish them on the `EventBus`. The package takes no `AgentSessionPort`, so a settings change cannot reach sessions; a repo test checks this. A publish failure is logged, not thrown: the write already committed (`PublishReport` failures go to the `Logger`).

Alternative: write and publish through the outbox. Rejected for now: no subscriber needs at-least-once delivery yet, and the event bus is in-process; a subscriber that needs durability can enqueue an effect from its handler later.

### D2a. Tracing and listing

Each service command runs in `tracer.span("projects.<command>", …)` (`add-project`, `change-settings`, `ensure-app-settings`, `change-app-settings`); refusals set `error.code` instead of `recordError` (they are outcomes, not failures). Reads (`get`, `list`, `history`) are not traced: they are cheap single queries and would flood traces. `list()` reads all projects ordered by `created_at, id`; no paging, since a single user has few projects.

### D3. Validation errors: one `invalid-settings` error with issues

Validation returns `DomainError<"invalid-settings">` with `details.issues: { path, message }[]`, every issue at once, paths dotted from the input root (`settings.planGate`, `repo.owner`, `limits.totalSessions`). Unknown keys in a patch are issues too (`settings.colour: unknown setting`), so a typo is not silently ignored. Input arrives as `unknown` at the service boundary and is narrowed by the validator; no schema library is added (the config package also hand-validates).

### D4. Persistence shape

| Table | Columns |
|---|---|
| `projects` | `id` pk, `forge`, `host`, `owner`, `name`, `integration_branch`, `clone_path`, `created_at`, `settings_version`, `settings` (JSON); unique (`host`, `owner`, `name`) |
| `project_settings_versions` | `project_id` fk, `version`, `settings` (JSON), `changed` (JSON array of dotted setting paths), `changed_at`; pk (`project_id`, `version`) |
| `app_settings` | single row `id = 1`, `version`, `settings` (JSON) |
| `app_settings_versions` | `version` pk, `settings` (JSON), `changed` (JSON), `changed_at` |

Settings are JSON because they are always read and written as one validated value and will grow; columns would mean a migration per new setting. JSON is parsed and re-validated on read; a bad row throws an `Error` naming the project (a defect, not a domain outcome) instead of leaking. The unique index enforces one project per repository even under a race; the repository maps the error to `project-exists` only when it is `SQLITE_CONSTRAINT_UNIQUE` on all of `projects.host`, `projects.owner`, `projects.name` (SQLite names columns, not unique indexes); any other constraint error, such as a duplicate id, rethrows. Times are epoch ms (as the outbox). Migration names `<ts>_projects_<desc>`.

Optimistic concurrency: `changeProjectSettings` takes the expected version; the update is `where settings_version = expected`, and zero rows updated → `settings-conflict` error. Same for app settings. Without this, two tabs editing would overwrite each other silently, and history would show a change the second writer never saw.

### D5. Event `project.settings-changed`

Payload `{ version: number; changed: readonly string[] }` (contracts cannot import `ProjectSettingName`; the projects package emits only its own names) (no snapshot: readers load current settings; the payload stays small and stable). Added to `EventPayloads` and `EVENT_TYPE_KEYS`. App settings changes emit no domain event: `DomainEvent` requires `projectId`, and no reader needs one yet (session limits are read when a slot is requested).

### D6. System `EventBus`

`@livespec/contracts/system` gains `createEventBus()`: same delivery and failure semantics as `InMemoryEventBus` without recording published events (no unbounded memory). Implementation shares the delivery loop with the fake so both pass `describeEventBusContract`.

### D7. Composition root

`composeApp(config, { home, err? })` — `home` required; `main.ts` passes `compose: (config) => composeApp(config, { home })` to the daemon (whose `compose` type stays `(config) => Promise<Scope>`), and `hooks.server.ts` reuses its one `readProcessInput()` result. If `ensure(home)` fails, the built scope is disposed (closing the store) and the outer cleanup must not destroy the store again. After migrating `[storeMigrations, projectsMigrations]`, the root calls `ensureAppSettings(home)`, which stores defaults with version 1 only if no row exists (an existing row, even with another root, is kept). Bindings added: `EventBusToken`, `ProjectsToken` (project service), `AppSettingsToken` (app settings service), all app-scoped singletons created from the bound store, clock, ids, bus and logger. `AppDatabase` becomes `OutboxTables & ProjectsTables`.

### D8. Clone path

`clonePath` is computed by the pure domain function `createProject` from the projects root read in the same transaction: the root without trailing `/`, then `/<owner>/<name>` (root `/` gives `/<owner>/<name>`), then stored. No `node:path` in the domain; paths are POSIX, an accepted limitation since the app targets macOS and Linux. The domain validates that owner and name are single safe path segments (no `/`, `\`, leading `.`, control characters; so `.` and `..` are refused) so the path cannot escape the root. `ensureAppSettings` refuses a relative `home`.

## Risks / Trade-offs

- [JSON settings drift from the type] → re-validate on read with the same validator; tests round-trip every setting.
- [Events lost if the process dies between commit and publish] → acceptable while subscribers only refresh views; the outbox path stays available (D2).
- [`composeApp` signature change] → two callers in this repo, updated in the same change; tests cover both.
- [Unique constraint error text from SQLite] → match code and all three columns in one place; tests for duplicate repository (mapped) and duplicate id (rethrown).

## Migration Plan

New tables only, created by the projects migration set on start; no data migration. Rollback: an older binary ignores the extra tables.

## Open Questions

None.
