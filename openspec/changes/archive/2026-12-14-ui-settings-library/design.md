## Context

The services this change shows already exist and are bound in the composition root (`apps/web/src/lib/server/composition/wire.ts`): `PacksToken` (`PacksService.list(projectId)` returns packs, versions and holders in one call), `SkillLibraryToken`, `McpLibraryToken`, `ProjectsToken` (`changeSettings` with the pack switch guard), `AppSettingsToken` (publishes `app.settings-changed`). The config settings service (`createConfigSettings` in `@livespec/config`) is not bound yet. The web app follows the feature-first layout of `features/usage` (schemas, server, remote, hooks, components) and the shared `invalidFromDomain` / `errorFromDomain` mapping (`apps/web/src/lib/server/remote/domain-error.ts`). The project screen layout renders `ProjectHeader` and `ProjectNav`; `ui-shell-dialogs` fixes the navigation entries.

Gaps found against the approved scope:
- Skill versions are only readable per skill (`listVersions(name)`), so a page listing every skill's versions would make one call per row.
- `SecretSource.get` returns only the value, so a check cannot say where a variable resolved.
- The folder fetcher reads any absolute path.
- `spec-init` (#48) has not shipped; "Init specs" has no action to call.
- The UI cannot create a second pack, a holder or a runtime report, so journeys need a fixture seed.

## Goals / Non-Goals

**Goals:**
- The two settings areas of `brainstorm.md`, each read by one page query and updated from each edit's own result.
- The three library gaps closed inside their owning packages, with their spec deltas.
- Request-count proof for each list page and a journey per user scenario.

**Non-Goals:**
- Pack install or update from the UI (no pack source other than the bundled one exists; the issue scopes only the per-project pack).
- "Delete project" (`project-delete` #169) and the spec-init action itself (`spec-init` #48).
- App events for library changes (no event in the catalog; see Risks).
- Pools, deciders, mode and frontier (`ui-settings-pools` #58); connections and the project list (`ui-connections-projects` #50).

## Decisions

### D1. Feature `settings` with one remote file per resource
`apps/web/src/lib/features/settings/` holds:
- `remote/app-config.remote.ts`: `getAppConfig` query and `saveAppConfig` form;
- `remote/app-settings.remote.ts`: `getAppSettings` query, `getAppSettingsVersion` live query and `saveAppSettings` form;
- `remote/skills.remote.ts`: `getSkillLibrary` query and the `importSkillSource`, `updateSkillSource` forms;
- `remote/mcp.remote.ts`: `getMcpLibrary` query and the `saveMcpServer`, `removeMcpServer`, `checkMcpServer` forms;
- `remote/project-settings.remote.ts`: `getProjectSettings` query and the `switchPack`, `setProjectSkill`, `setMcpOptIn`, `setRuntimeDenial` forms, plus `initSpecs` form.

Server services in `server/` assemble page views from the library services (pure mapping, no SQL). Why: §1b one remote file per resource, thin adapters; one page query per page. Alternative (one remote file for everything) rejected: no ownership boundaries, harder request-count proof.

### D2. Page views
- `getSkillLibrary()` → `{ sources, skills: [{ …skill, versions }] }` from `listSources`, `listSkills`, `listAllVersions` (3 service calls whatever the number of skills).
- `getMcpLibrary()` → `listServers()` (1 call).
- `getProjectSettings(projectId)` → `{ project: { id, name, settingsVersion, workflowPack }, packs: PackList, skills: [{ skill, setting }], mcp: LibraryServerView[], runtime: [{ agentId, view: RuntimeView }], specInit: SpecInitState }`. Calls: `projects.get`, `packs.list(id)`, `skills.listSkills`, `skills.projectSkills(id)`, `mcp.listServers(id)`, `pools.listAgents()`, `mcp.runtimeTools` once per agent, `specInit.state(id)`. The runtime read is per agent, not per row: the number of agents is the pool size, independent of the number of skills, servers or tools listed; the request-count proof varies the rows (skills, servers, tools), not the agents. Recorded as an accepted bound.
- `getAppConfig()` → the `readSettingsView()` entries of the five fields in scope (`_dsn`, `environment`, `tracesSampleRate`, `logs`, `level`); the other config fields (`port`, `open`, `databasePath`, `busyTimeoutMs`, `release`, `teaConfig`) are out of the issue's scope and not shown. A malformed `config.toml` makes the read fail; the page then shows the `config.toml:` message instead of the form.

Why separate app config and app settings queries: different stores, different conflict models (file vs versioned rows), and only app settings has a live event.

### D3. Edits `.set` the page query
Each form returns at most a small result (`{ saved: true }`, the imported names, the update result) and calls `getX(arg).set(newView)` after re-reading the view in the same request (the services return the changed entity, not the page, so the remote re-assembles the page view through the server service; that is one page read per mutation, still single-flight). Row forms use `form.for(id)`: skill name, server name, `${agentId}:${kind}:${name}` for denials, pack id. Why re-read over patching the cached view: the services' return values do not carry derived fields (holders, check, opt-in), and patching would duplicate domain rules on the client.

### D4. Config form and the restart notice
`saveAppConfig` is a `form` with fields named by the settings field names (`_dsn`, `environment`, `tracesSampleRate`, `logs`, `level`). The schema checks types only (number, boolean, picklist for level); ranges come from `writeSettings` issues mapped through `invalid(issue.<field>(...))`, form-level issues through `invalid(message)`. An empty `_dsn` means "keep" (the service rule); a separate "Clear DSN" checkbox sends `null`. On success the form `.set`s `getAppConfig()` with the returned view and returns `{ saved: true }`, which the page renders as "Saved. Restart livespec to apply." Read-only fields render disabled with "Set by <source>" and are not submitted. The DSN input never receives a value (`_` prefix, and the view has none).

### D5. App settings live
`getAppSettingsVersion` is a `query.live` on the app scope yielding the app settings version from `liveValue` over `app.settings-changed`; the hook calls `getAppSettings().refresh()` when it changes. Why version not payload: §1b live queries stream a small version.

### D6. Folder roots in the fetcher
`createSourceFetcher({ folderRoots })`: when `folderRoots` is given, the folder fetcher (`createFolderFetcher(roots)`; the exported `folderFetcher` stays unlimited) resolves a `folder` source's path with `realpath` and requires it to equal or be inside one resolved root, comparing path segments, else `invalid-source` with `details.reason: "outside-roots"`. The check is in the folder fetcher only, never in `readFolderFiles`, which the git fetcher uses on its temporary clone. Absent → no limit. Only the skill library's fetcher (`wire.ts`, `SkillLibraryToken`) gets `[home]`; the packs service keeps its own unlimited fetcher (packs are not imported from the UI). The UI shows "The folder must be inside your home folder." only for `reason: "outside-roots"`; other `invalid-source` cases keep their generic message. Why in the fetcher, not the remote function: the rule holds for update too and needs file-system resolution, which belongs in the adapter; the remote stays thin. Alternative (check in the remote with `path.resolve`) rejected: a symlink under home would escape.

### D7. Secret origin
`SecretSource.get(name)` returns `{ value, origin: "environment" | "keychain" } | undefined`. The check stores `variables: [{ name, resolution: "environment" | "keychain" | "missing" }]` in a new nullable JSON column `check_variables` (migration in the `mcplibrary` set; old rows read as `[]`). Why change the port rather than add a second method: one lookup, no double keychain read. Callers are internal (`resolveVariables`, the fake, the env-then-keychain adapter, the contract suite).

### D8. Variable name warning and stored-text hint are UI rules
The `LIVESPEC_*` warning and the stored-text hint are rendered by the server form component from the typed variable list; they are not library validation (a `LIVESPEC_*` variable stays valid, as the carried-over note says "warn").

### D9. Spec init port
`SpecInit` port in `apps/web/src/lib/features/settings/server/spec-init.ts`: `state(projectId): Promise<{ available: false; reason: string } | { available: true; openChange: { id: string; name: string } | null }>` and `start(projectId): Async<{ id: string; name: string }, "unavailable" | "already-open">`. The composition root binds `unavailableSpecInit` (reason "Spec init is not available yet.") until `spec-init` binds its own; an in-memory fake (`spec-init.fake.ts`, dev and tests only) drives tests and journeys. Why the web app rather than `@livespec/contracts`: the only consumer is this page, and `spec-init` will bind an adapter over its own service; a contracts port would be wider than needed. The issue's "ports and fakes from domain-contracts" convention is met in spirit: the port and fake ship with the consumer, as `AttentionSource` does (`features/shell/server/attention.ts`).

### D9b. Config settings binding
`composeApp` gains a dep `input: ProcessInput`, the same value given to `loadAppConfig` (`{ ...input, argv: [] }` on the dev server), and binds `ConfigSettingsToken` lazily (`singleton`) to `createConfigSettings({ input, store: createConfigFileStore(join(config.dataDir, "config.toml")) })`; the constructor only throws for an invalid env or argv, which `loadAppConfig` already refused at start. Form semantics: an empty non-secret text field whose source is `file` sends `null` (remove), an empty one from `default` is omitted; `logs` is a `true`/`false` select (no ambiguous unchecked checkbox).

### D10. Dev fixture `seedSettings`
One fixture command seeds: a second pack `fixture-pack` (installed from an in-memory snapshot through `PacksService.install`), a holder for the seeded project (through a fixture `HolderSource` bound by the dev adapters), a skill folder source under a fixture root (the dev adapters pass the fixture folder as an extra allowed root), MCP server `docs` with variables, a scripted probe and in-memory secret source for the dev server, and a runtime report for agent `pi` with server `github` and tool `web_search`. `resetFixture` clears them. Dev holder sources use the existing `composeApp` dep `holderSources`; dev adapters gain optional `mcpLibrary`, `skillFolderRoots`, `specInit` and `decorateSettingsServices` (call counters for the request-count checks); the binary omits them (`adapters-none.server.ts`). Fixture folder paths are fixed under `<LIVESPEC_DATA_DIR>/fixture-skills/` (the outside folder too, as a sibling not under the roots) so recorded journey goals are stable. Why: the UI cannot create these, and the user-journeys rule forbids seeding through the agent.

### D11. Navigation
`ProjectHeader` gains a "Settings" link to `/projects/<id>/settings`; the home page gains a "Settings" link to `/settings`. Neither changes `ui-shell-dialogs`' navigation requirement.

### D12. Errors and copy
Library error codes map to fixed messages in `features/settings/domain/messages.ts` (for example `name-taken` → "A skill with this name comes from another source.", `unreachable` → "The repository could not be reached."); `invalid-skill` lists its per-file issues. Business errors go through `invalid(...)`; unknown project → `error(404, "Project not found")`.

## Risks / Trade-offs

- [Library edits made in another tab are not live] → reload shows them; a library event can be added later without changing the page contract. Recorded in brainstorm Key Decisions.
- [Runtime tools read is one call per agent] → bounded by the pool size; the request-count test keeps the agent count fixed and varies rows (D2).
- [`SecretSource` shape change breaks out-of-tree adapters] → none exist; all callers are in the repo and updated in one task.
- [Folder root check is a time-of-check race (a link swapped after `realpath`)] → the fetcher already ignores symlinks inside the source; only the root path is resolved, and the daemon user owns home.
- [Page re-read after every edit costs one page read] → single-flight, one request; acceptable versus duplicating view assembly on the client.

## Migration Plan

`mcplibrary` migration adds `mcp_servers.check_variables` (nullable text). Existing checks read with no variable resolutions; the next check fills it. Rollback: the column is ignored by older code.

## Open Questions

None.
