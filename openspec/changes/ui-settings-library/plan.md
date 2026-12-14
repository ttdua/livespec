# ui-settings-library Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-settings-library`, `skill-library`, `mcp-library`, `user-journeys`) and `design.md` (decisions D1–D12).

**Goal:** App and project settings pages for workflow packs, skills, MCP servers and `config.toml`, on three small library changes (folder roots, every skill's versions, secret origin).

**Architecture:** `@livespec/skills` and `@livespec/mcp-library` close their gaps first (Tasks 1, 2). A new web feature `apps/web/src/lib/features/settings/` follows the `features/usage` layout: Valibot `schemas/`, pure `server/` view services over the bound library services, thin `remote/` files, `domain/` messages, hooks and components; routes only compose. The dev fixture gains `seedSettings` for journeys.

**Tech Stack:** Bun, TypeScript, SvelteKit 3.5 remote functions (`query`, `query.live`, `form`, `form.for`), Svelte 5 runes, Valibot 1.6, Kysely on `bun:sqlite`, Tailwind 4 + shadcn-svelte, `bun:test`, Playwright (technical checks), e2e Army (journeys).

## Global Constraints

- Bun only; exact versions; no new third-party dependency.
- `#lib` imports, never `$lib`; components never import `*.remote.ts`; hooks export one `use…()` returning an exported interface (skill `svelte-coding-standards`).
- Every remote argument has a Valibot schema; no `'unchecked'`; mutations `.set` the page query (design D3); `form.for(id)` for row forms.
- Secret fields start with `_`; the DSN never appears in a response, log or span.
- Copy fixed by the spec, verbatim: "Settings", "Project not found", "The pack cannot change while work is in progress.", "Already up to date.", "The folder must be inside your home folder.", "No skills found in this source.", "Stored as plain text. Put secrets in variables and reference them as ${NAME}.", "livespec uses this variable itself; its value would be passed to the server.", "Can write to the forge or push. Review before allowing.", "Allowed", "Not reported yet", "All roles", "All phases", "Spec init is not available yet.", "Set", "Not set", "Clear DSN", "Set by command line", "Set by environment", "Saved. Restart livespec to apply.", "Settings changed since they were loaded. Reload and try again."
- Lint strict in production code; any suppression needs an owner-approved entry in `lint/exceptions.json` (ask first).
- English for code, docs and commits; commit after each task. Skills: `coding-standards`, `ddd-standards`, `svelte-coding-standards`; `test-from-spec`, `e2e-army-testing` for journeys.

## Review Focus

- **Folder path with `..` or a trailing slash** (`<home>/a/../../etc`, `<home>/`) → resolved before comparison; `..` escaping home is `invalid-source`, `<home>/` is accepted; tests in `folder-roots.test.ts` (Task 1).
- **Root prefix trick** (`/home/u` root, path `/home/user2`) → refused; the comparison is on path segments, not string prefix; test in `folder-roots.test.ts` (Task 1).
- **Config form submitted with a read-only field tampered in** (disabled input re-enabled in devtools) → `writeSettings` refuses it with an issue on that field; the remote does not filter it silently; test in `app-config.service.test.ts` (Task 3).
- **Empty limit selection in opt-in / skill limit forms** → sent as `null` (no limit), never `[]` (which the services refuse); schema transform test in `schemas.test.ts` (Task 3).
- **Server removed in another tab before a row form submits** (`server-not-found`, `skill-not-found`) → row error message and page query re-set without the row; test in `mcp-library.service.test.ts` (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SourceFetcherOpts` | modified | `GitFetcherOpts & { folderRoots?: readonly string[] }` passed to `createSourceFetcher(opts)` (`packages/skills/src/adapters/fetch/index.ts`) | yes (package API) |
| `isInsideRoots` | new | `(path: string, roots: readonly string[]) => Promise<boolean>` in `packages/skills/src/adapters/fetch/folder-roots.ts`; `realpath` both, compare by `relative()` not starting with `..` and not absolute | no |
| `createFolderFetcher` | new | `(roots?: readonly string[]) => SourceFetcher` in `folder.ts`; refusal `domainError("invalid-source", "folder must be inside an allowed folder", { reason: "outside-roots" })`; `folderFetcher = createFolderFetcher()` kept | yes |
| `SkillLibrary.listAllVersions` | new | `() => Promise<ReadonlyMap<string, readonly SkillVersion[]>>` | yes |
| `SkillsRepository.allVersions` | new | `() => Promise<ReadonlyMap<string, readonly SkillVersion[]>>`, one query ordered by `name, version` | no |
| `SecretOrigin` | new | `"environment" \| "keychain"` (`packages/mcp-library/src/ports.ts`) | yes |
| `SecretSource` | modified | `{ get(name: string): Promise<{ value: string; origin: SecretOrigin } \| undefined> }` | yes |
| `InMemorySecretSource` | modified | `constructor(values: Record<string, string \| { value: string; origin: SecretOrigin }>)`; string → origin `environment` | yes (fakes) |
| `VariableResolution` | new | `{ name: string; resolution: SecretOrigin \| "missing" }` | yes |
| `ServerCheck` | modified | adds `variables: readonly VariableResolution[]` | yes |
| `mcp_servers.check_variables` | new | nullable TEXT, JSON `VariableResolution[]`; migration `202612150100_mcplibrary_add_check_variables` in `mcpLibraryMigrations` | no |
| `SpecInitState` | new | `{ available: false; reason: string } \| { available: true; openChange: { id: string; name: string } \| null }` | yes (bound by `spec-init`) |
| `SpecInit` | new | `{ state(projectId: ProjectId): Promise<SpecInitState>; start(projectId: ProjectId): Async<{ id: string; name: string }, "unavailable" \| "already-open"> }` in `apps/web/src/lib/features/settings/server/spec-init.ts` | yes |
| `unavailableSpecInit` | new | adapter in `spec-init.ts` reporting `{ available: false, reason: "Spec init is not available yet." }` | no |
| `InMemorySpecInit` | new | fake in `features/settings/server/spec-init.fake.ts` (imported only by tests and the dev adapters) with `setAvailable(open?: { id; name } \| null)`, `started: ProjectId[]` | no |
| `ConfigSettingsToken`, `SpecInitToken` | new | DI tokens in `tokens.ts`; `ConfigSettingsToken` bound from `ProcessInput` + `createConfigFileStore(<dataDir>/config.toml)`; `wireApp` adapters gain `configSettings?: ConfigSettings`, `specInit?: SpecInit`; `composeApp` deps gain `input: ProcessInput` (design D9b) | no |
| `SkillLibraryView` | new | `{ sources: readonly SourceRecord[]; skills: readonly (SkillRecord & { versions: readonly SkillVersion[] })[] }` (versions newest first) | no |
| `ProjectSettingsView` | new | `{ project: { id: string; name: string; settingsVersion: number; workflowPack: string }; packs: PackList; skills: readonly { skill: SkillRecord; setting: ProjectSkillSetting }[]; mcp: readonly LibraryServerView[]; runtime: readonly { agentId: string; view: RuntimeView }[]; specInit: SpecInitState }` | no |
| `AppConfigView` | new | `{ status: "ok"; fields: Pick<SettingsView, "_dsn" \| "environment" \| "tracesSampleRate" \| "logs" \| "level"> } \| { status: "unreadable"; message: string }` | no |
| Schemas | new | `features/settings/schemas/`: `projectIdSchema` (string 1..64), `sourceFormSchema` (`{ kind: "git"; url; ref } \| { kind: "folder"; path }`), `sourceIdSchema`, `serverFormSchema` (`{ originalName?: string; name; transport: "stdio" \| "http"; command?; args: string (one per line); url?; headers: string ("Name: value" per line); variables: string (one per line) }`), `skillSettingFormSchema` (`{ projectId; name; enabled: boolean; roles: string[]; phaseKinds: string[] }`, empty arrays → `null`), `optInFormSchema` (`{ projectId; name; on: boolean; roles; phaseKinds }`), `denialFormSchema` (`{ projectId; agentId; kind: "server" \| "tool"; name; role: string \| "all"; action: "deny" \| "allow" }`), `packSwitchFormSchema` (`{ projectId; expectedVersion: integer ≥1; packId }`), `appConfigFormSchema` (`{ _dsn?: string; clearDsn?: boolean; environment?: string; tracesSampleRate?: number; logs?: "true" \| "false"; level?: string }`; empty strings kept as `""` for the service mapping of design D9b), `appSettingsFormSchema` (`{ expectedVersion; projectsRoot: string; totalSessions: number; shapingSessions: number }`), `settingsTabSchema` (`"app" \| "skills" \| "mcp"`) | no |
| Remote `app-config.remote.ts` | new | `getAppConfig(): AppConfigView`; form `saveAppConfig` → `{ saved: true }` after `getAppConfig().set(view)` | no |
| Remote `app-settings.remote.ts` | new | `getAppSettings(): Versioned<AppSettings>`; `getAppSettingsVersion = query.live(): number`; form `saveAppSettings` | no |
| Remote `skills.remote.ts` | new | `getSkillLibrary(): SkillLibraryView`; forms `importSkillSource` → `{ imported: string[] }`, `updateSkillSource.for(sourceId)` → `UpdateResult` | no |
| Remote `mcp.remote.ts` | new | `getMcpLibrary(): readonly LibraryServerView[]`; forms `saveMcpServer.for(name \| "new")`, `removeMcpServer.for(name)`, `checkMcpServer.for(name)` | no |
| Remote `project-settings.remote.ts` | new | `getProjectSettings(projectId): ProjectSettingsView`; forms `switchPack`, `setProjectSkill.for(name)`, `setMcpOptIn.for(name)`, `setRuntimeDenial.for(key)`, `initSpecs` | no |
| `SETTINGS_MESSAGES` | new | `Readonly<Record<string, string>>` code → copy in `features/settings/domain/messages.ts` | no |
| `DevAdapters.adapters()` | modified | adds `holderSources?: readonly HolderSource[]` (forwarded to the existing `composeApp` dep), `mcpLibrary?: { secrets?: SecretSource; probe?: McpProbe }`, `skillFolderRoots?: readonly string[]`, `specInit?: SpecInit`, `decorateSettingsServices?: SettingsDecorators` | no |
| `SettingsDecorators` | new | `{ skills?: (s: SkillLibrary) => SkillLibrary; mcp?: (s: McpLibrary) => McpLibrary; packs?: (s: PacksService) => PacksService; projects?: (s: ProjectService) => ProjectService }`, applied in `wireApp` like `decorateUsageReports` | no |
| Fixture `seedSettings` | new | `seedSettings(arg?: { rows?: 1 \| 20; variant?: "skills-imported" \| "skill-changed" \| "spec-init-available" \| "dsn-stored" }): string` JSON `SeededSettings`. `skills-imported`: folder `pair` already imported; `skill-changed`: imported, then `fixture-a/SKILL.md` edited on disk; `spec-init-available`: the fixture `SpecInit` reports available; `dsn-stored`: `config.toml` of the dev data dir holds a fixture DSN | no (dev only) |
| `SeededSettings` | new | `{ projectId: string; heldProjectId: string; skillFolders: { pair: string; empty: string; outside: string }; servers: string[] }` | no |
| `seedSettings` helper | new | `tests/journeys/support/seed.ts`: `seedSettings(browser, variant?): Promise<SeededSettings>`; `callFixture` gains an optional JSON-serialisable argument; `SEED_ALLOWED` adds `seedSettings` | no |

---

## Task 1: Skill library folder roots and every skill's versions — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/skills/src/adapters/fetch/folder-roots.ts`, `packages/skills/src/adapters/fetch/folder-roots.test.ts`
- Modify: `packages/skills/src/adapters/fetch/{index,folder}.ts` (check only in `createFolderFetcher`, not in `readFolderFiles`), `packages/skills/src/store/skills-repository.ts`, `packages/skills/src/server/{queries,skill-library,traced}.ts`, `packages/skills/src/store/skills-repository.test.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:** Produces `SourceFetcherOpts`, `isInsideRoots`, `SkillLibrary.listAllVersions` (Contracts).

- [ ] **Step 1:** Failing tests `folder-roots.test.ts` (tmp dir as `<home>`): `/etc` refused; `<home>/link` → outside folder refused; `<home>/s/a` with skill imported; `<home>/a/../../etc` refused; root `/tmp/x/u` vs path `/tmp/x/user2` refused; `<home>/` accepted. Each refusal through `createSourceFetcher({ folderRoots: [home] }).fetch(...)` returns `invalid-source` with message "folder must be inside an allowed folder".
- [ ] **Step 2:** Run `bun test packages/skills/src/adapters/fetch` → FAIL; implement `isInsideRoots` and the check in `folderFetcher` (fetcher built with roots); run → PASS.
- [ ] **Step 3:** Failing test in `skills-repository.test.ts` "Versions of every skill": `a` v1, v2 and `b` v1 → map `a`→[1,2], `b`→[1]; with a counting Kysely log hook the read issues 1 query; empty library → empty map. Implement `allVersions` (one select ordered by name, version) and `listAllVersions` (traced as `skills.listAllVersions`, per the living spec "Traced library commands"); run → PASS.
- [ ] **Step 4:** `wire.ts`: only the `SkillLibraryToken` binding's default fetcher becomes `createSourceFetcher({ folderRoots: [a.skills.home, ...(a.skills.folderRoots ?? [])] })`; the `PacksToken` binding keeps `createSourceFetcher()`. `wire.test.ts`: a folder import outside home through the wired library fails with `invalid-source` and `details.reason` `outside-roots`; the bundled pack still installs.
- [ ] **Step 5:** `bun test packages/skills tests/web/composition` → PASS; commit `feat(skills): limit folder sources to allowed roots and read every skill's versions`.

---

## Task 2: MCP secret origin and variable resolutions — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/mcp-library/src/ports.ts`, `packages/mcp-library/src/index.ts` (export `SecretOrigin`, `VariableResolution`), `packages/mcp-library/src/domain/{values,plan}.ts`, `packages/mcp-library/src/fakes/fakes.test.ts`, `packages/mcp-library/src/server/test-support.ts`, `packages/mcp-library/src/adapters/env-then-keychain.ts` (+ test), `packages/mcp-library/src/fakes/secret-source.ts` (+ test), `packages/mcp-library/src/testing/secret-source-contract.ts`, `packages/mcp-library/src/server/{variables,check,plan}.ts`, `packages/mcp-library/src/server/{check,secrets,rebuild}.test.ts`, `packages/mcp-library/src/store/{schema,migrations,servers-repository}.ts`, `packages/mcp-library/src/store/{migrations,repository}.test.ts`; any other `ServerCheck` literal found by `bun run typecheck`

**Interfaces:** Produces `SecretOrigin`, `SecretSource`, `VariableResolution`, `ServerCheck.variables`, `InMemorySecretSource` (Contracts).

- [ ] **Step 1:** `secret-source.test.ts` "In-memory source with a given origin" (`DOCS_TOKEN` keychain object, `API_KEY` string → environment). Update the contract suite: known name → `{ value: "v1", origin }` with origin one of the two; unknown/empty → `undefined`. Update `env-then-keychain.test.ts`: "Environment wins" → origin `environment`; "Keychain fallback" → origin `keychain`. Run → FAIL.
- [ ] **Step 2:** Change `SecretSource`, `envThenKeychain`, `InMemorySecretSource`; `resolveVariables` returns `Map<string, { value; origin }>`; plan and check use `.value`; run `bun test packages/mcp-library` → PASS except check tests.
- [ ] **Step 3:** Failing tests in `check.test.ts`: "Check records variable resolutions" (`DOCS_TOKEN` env, `DOCS_URL` keychain → `[{DOCS_TOKEN, environment}, {DOCS_URL, keychain}]` in the result and in `listServers()`); "Missing variable" now also asserts both `missing`; probe failure outcome still records resolutions. Migration test: `check_variables` exists; repository test "Check stored before resolutions were recorded": a row with `check_variables` NULL reads `variables: []`.
- [ ] **Step 4:** Add migration `202612150100_mcplibrary_add_check_variables` (`alter table mcp_servers add column check_variables text`), schema field, `saveCheck` writes JSON, reader parses with a Valibot list schema; `runCheck` builds `variables` in declaration order. `secrets.test.ts` "Value never reaches the database" still passes (only names and origins stored). Run → PASS.
- [ ] **Step 5:** `bun test packages/mcp-library packages/session-pool tests/web/composition` → PASS; commit `feat(mcp-library): record where each server variable resolved`.

---

## Task 3: Settings feature server side — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/features/settings/server/{spec-init,spec-init.fake,skill-library.service,mcp-library.service,project-settings.service,app-config.service}.ts`, `apps/web/src/lib/features/settings/domain/messages.ts`, `apps/web/src/lib/features/settings/schemas/*.schema.ts`, `apps/web/src/lib/features/settings/remote/{app-config,app-settings,skills,mcp,project-settings}.remote.ts`, `apps/web/src/lib/features/settings/index.ts`, `tests/web/settings/{schemas,spec-init,skill-library.service,mcp-library.service,project-settings.service,app-config.service,messages}.test.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`, `apps/web/src/main.ts`, `apps/web/src/hooks.server.ts`, `tests/web/composition/{wire,compose}.test.ts`

**Interfaces:** Consumes `listAllVersions`, `ServerCheck.variables`. Produces `SpecInit*`, `*View`, schemas, remote functions (Contracts). View services are pure functions taking the narrow service `Pick<…>` they use, so tests pass fakes/spies and count calls.

- [ ] **Step 1:** `spec-init.test.ts`: `unavailableSpecInit.state(p)` → `{ available: false, reason: "Spec init is not available yet." }`, `start` → `unavailable`; `InMemorySpecInit` with `setAvailable()` → `start(p)` records `p` and returns a change; with an open change → `already-open`. Implement; PASS.
- [ ] **Step 2:** `schemas.test.ts`: empty `roles`/`phaseKinds` → `null`; `"1,5"` sample rate refused by type; `serverFormSchema` turns lines into `args`, `headers` record and `variables`; `denialFormSchema` role `all` → `null`. Implement; PASS.
- [ ] **Step 3:** `skill-library.service.test.ts`: with 1 and 20 skills, `skillLibraryView` makes exactly 3 calls (`listSources`, `listSkills`, `listAllVersions`) and returns versions newest first. `mcp-library.service.test.ts`: `mcpLibraryView` 1 call; `saveServer` maps `invalid-server` `details.field` (`command`, `headers.Authorization`) to the form path, `name-taken` to `name`, `server-not-found` to a form-level message. Implement; PASS.
- [ ] **Step 4:** `project-settings.service.test.ts`: call counts equal for 1 vs 20 skills/servers/tools with 2 agents (`get`, `list`, `listSkills`, `projectSkills`, `listServers`, `listAgents`, `runtimeTools`×2, `state`); unknown project → `project-not-found`; holders pass through from `PackList`. Implement; PASS.
- [ ] **Step 5:** `app-config.service.test.ts` (real `createConfigSettings` on a tmp `config.toml`): view holds only the five fields and no DSN value; patch building: empty `_dsn` omitted, `clearDsn` → `_dsn: null`, unchanged read-only field passed through and a changed one refused on its field; malformed file → `{ status: "unreadable", message: /^config.toml:/ }`; empty `environment` from `file` → `null`, from `default` → omitted; `logs: "false"` → `false`. Implement; PASS.
- [ ] **Step 6:** Tokens and binding (design D9b): `ConfigSettingsToken` lazy singleton from `composeApp` dep `input` and `createConfigFileStore(join(config.dataDir, "config.toml"))`; `SpecInitToken` (default `unavailableSpecInit`); `main.ts` passes `input`, `hooks.server.ts` passes `{ ...input, argv: [] }` (the value given to `loadAppConfig`). `compose.test.ts`: both tokens resolve, and a compose with an input whose argv is `["dev"]` fails at `loadAppConfig`, not later. PASS.
- [ ] **Step 7:** Remote files per Contracts: each form validates, calls the service, maps errors with `invalidFromDomain` / `invalid(...)` (config issues: `issue.<field>` or form-level), then `.set`s the page query with a fresh view; `getAppSettingsVersion` uses `liveValue` over `EventBusToken.subscribe("app.settings-changed", …)` on the app scope; unknown project → `error(404, "Project not found")`. `messages.test.ts`: every `ImportErrorCode`, `McpLibraryErrorCode` used by the forms has a message; `invalid-source` with `reason: "outside-roots"` maps to "The folder must be inside your home folder." on `path`, any other `invalid-source` to "This source cannot be used.". Confirm the `remote-files` Vite plugin (`apps/web/remote-files-plugin.ts`) picks up `features/settings/remote/*.remote.ts`; a `tests/web/telemetry/remote-trace.test.ts` case asserts a `saveAppConfig` span has no attribute containing the submitted DSN.
- [ ] **Step 8:** `bun run typecheck && bun test tests/web` → PASS. The repository check that every remote file is imported by a page runs green only after Task 4 imports them; it is not part of this task's gate. Commit `feat(web): settings view services and remote functions`.

---

## Task 4: Settings pages UI — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/src/routes/settings/+page.svelte`, `apps/web/src/routes/projects/[project]/settings/+page.svelte`, `apps/web/src/lib/features/settings/hooks/{use-settings-tab,use-app-settings-live,use-project-settings,use-pack-switch,use-skill-setting,use-mcp-opt-in,use-runtime-denial}.svelte.ts` (`use-project-settings` only reads the page query; each section has its own form hook), `apps/web/src/lib/features/settings/components/{SettingsPage,AppTab,AppConfigForm,AppSettingsForm,SkillsTab,SkillImportForm,SkillVersions,McpTab,McpServerForm,McpCheckResult,ProjectSettingsPage,PackSection,ProjectSkillsSection,ProjectMcpSection,RuntimeToolsSection,MaintenanceSection,LimitPicker}.svelte`, `tests/web/settings/tab.test.ts`
- Modify: `apps/web/src/routes/+page.svelte`, `apps/web/src/lib/features/shell/components/ProjectHeader.svelte`, `tests/web/shell/*` if snapshots name header content

**Interfaces:** Consumes the remote functions and views of Task 3. Read skills `svelte-coding-standards` and `svelte-core-bestpractices` first; use the shadcn-svelte components already under `shared/components/ui`.

- [ ] **Step 1:** Routes and links: `/settings` renders `SettingsPage` with `tab` from `parseTab(page.url.searchParams)` (unknown → `app`; `tab.test.ts`); project route awaits `useProject` like the layout and renders `ProjectSettingsPage`. "Settings" links on the home page and `ProjectHeader`.
- [ ] **Step 2:** `AppTab`: `AppConfigForm` (labels "Telemetry DSN", "Environment", "Traces sample rate", "Send logs", "Log level"; disabled fields with "Set by …"; DSN placeholder empty, status "Set"/"Not set", "Clear DSN" checkbox; field issues via `field.issues()`; "Saved. Restart livespec to apply." from `saveAppConfig.result`); unreadable view shows its message. `AppSettingsForm` ("Projects root", "Total sessions", "Shaping sessions"; hidden `expectedVersion`); `useAppSettingsLive` refreshes `getAppSettings()` when the live version changes.
- [ ] **Step 3:** `SkillsTab`: sources table; `SkillImportForm` (kind radio "Git repository" / "Folder"; "Repository URL", "Ref", "Folder path"; folder refusal "The folder must be inside your home folder." on the path field); per-source "Update" form showing "Already up to date." or the changed names; skills table with "Versions" disclosure (`SkillVersions`, newest first, 12-char hash).
- [ ] **Step 4:** `McpTab`: servers table; `McpServerForm` ("Name", "Transport", "Command", "Arguments", "URL", "Headers", "Variables"), stored-text hint next to Arguments and Headers, `LIVESPEC_*` warning per variable line; "Remove" with a confirmation "Remove <name>? Projects that use it lose it."; "Check" row form; `McpCheckResult` (outcome words, message, tools, variable → `environment`/`keychain`/`missing`).
- [ ] **Step 5:** Project sections: `PackSection` (radio per pack with version, disabled + reason + holder list when `packs.holders.length > 0`, refusal message); `ProjectSkillsSection` (switch + `LimitPicker` for roles from `SESSION_ROLES` and phase kinds from `PHASE_KINDS`); `ProjectMcpSection` (on/off + limits); `RuntimeToolsSection` (per agent: report time or "Not reported yet", rows with "Allowed"/denied roles, flag hint, deny form with role select incl. "All roles", remove denial, unmatched denials); `MaintenanceSection` ("Init specs" button, disabled reason or open change name).
- [ ] **Step 6:** `bun run check` → PASS; manual run on the dev server (`bun run --filter @livespec/web dev`) through every section; commit `feat(web): app and project settings pages`.

---

## Task 5: Dev fixture seeding for settings — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/{settings-seed,fixture-holders,fixture-mcp,settings-counters}.ts`, `tests/web/dev-fixture/settings-seed.test.ts`, `tests/web/dev-fixture/settings-counters.test.ts`
- Modify: `apps/web/src/dev/{dev-extensions,adapters.server,adapters-none.server}.ts`, `apps/web/src/lib/features/dev-fixture/server/handles.ts`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `apps/web/src/lib/server/composition/{compose,wire}.ts`, `apps/web/src/hooks.server.ts`, `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`, `tests/repo/journeys.test.ts`, `tests/e2e/support/fixture.ts`

**Interfaces:** Produces `DevAdapters.adapters()` additions, `seedSettings`, `SeededSettings` (Contracts). Fixture skill folders live under `<LIVESPEC_DATA_DIR>/fixture-skills/` (passed as an extra folder root by the dev adapters); `outside` is the fixed path `/etc/livespec-fixture-outside` (never created; outside home and the fixture roots — deviation: a data dir under home would make a data-dir sibling allowed), so recorded goals are stable.

- [ ] **Step 1:** `settings-seed.test.ts` against a wired test app with fakes: after `seedSettingsScenario(ports)` — packs list has `agent-skills` and `fixture-pack`; project A has no holder, project B has change holder titled `Rate limit`; folder `pair` holds skills `fixture-a`, `fixture-b`, `empty` holds none; servers `docs` (`DOCS_TOKEN` env, `DOCS_URL` keychain; probe tools `search`, `fetch`) and `wiki` (`WIKI_TOKEN` missing) exist; agent `pi` reported server `github` and tool `web_search`; seeding twice is idempotent; `{ rows: 20 }` gives 20 skills, 20 servers, 20 reported tools.
- [ ] **Step 2:** Implement `settings-seed.ts`, `fixture-holders.ts` (mutable holder source keyed by project), `fixture-mcp.ts` (scripted probe + in-memory secret source with origins); handles gain them; `resetFixture` clears holders, removes seeded servers/sources/skill settings/opt-ins/denials, re-points seeded projects to `agent-skills`, rewrites the fixture folders' original content (undoing `skill-changed`) and removes the `dsn-stored` DSN and any test-written key from the dev `config.toml`; `fixture-pack` stays installed (packs are insert-only) and seeding is idempotent when it exists. PASS.
- [ ] **Step 3:** Dev adapters return `holderSources` (forwarded to the existing `composeApp` dep `holderSources`, no second path), `mcpLibrary`, `skillFolderRoots`, an `InMemorySpecInit` and `decorateSettingsServices` (counters from `settings-counters.ts`; `settings-counters.test.ts`: calls counted per read method, `reset()`); `composeApp` deps `ui` pass the others to `wireApp`; `adapters-none.server.ts` omits them; `wire.test.ts` covers presence/absence. Fixture command `settingsCalls()` returns the counter total.
- [ ] **Step 4:** `seedSettings` fixture command (Valibot arg `optional(object({ rows: optional(union([literal(1), literal(20)])), variant: optional(picklist(["skills-imported", "skill-changed", "spec-init-available", "dsn-stored"])) }))`; `settings-seed.test.ts` covers each variant); `seed.ts` helper; `SEED_ALLOWED` and its repo test accept `seedSettings`; `tests/e2e/support/fixture.ts` gains it.
- [ ] **Step 5:** `bun test tests/web/dev-fixture tests/repo` → PASS; commit `test(web): seed settings data through the dev fixture`.

---

## Task 6: Technical checks — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `tests/e2e/settings-request-count.e2e.ts`, `tests/e2e/settings.e2e.ts`
- Modify: `tests/e2e/support/fixture.ts`, `tests/e2e/binary.e2e.ts`, `tests/web/telemetry/remote-trace.test.ts`

**Interfaces:** Consumes `measureRequests` (`tests/e2e/support/request-count.ts`), `seedSettings`.

- [ ] **Step 1:** `tests/e2e/support/fixture.ts` gains `seedSettings` and `settingsCalls` callers (counters come from Task 5); `binary.e2e.ts`: the binary serves no `seedSettings` fixture and `/settings` lists no fixture server.
- [ ] **Step 2:** `settings-request-count.e2e.ts`: "Library page requests do not grow with rows" (`/settings?tab=skills` and `?tab=mcp`, rows 1 vs 20); "Project settings requests do not grow with rows" (rows 1 vs 20, same agents); "An edit refreshes in the same request" (disable a project skill, update a source, check a server, save the config form → each exactly one `/_app/remote/` request, new state rendered).
- [ ] **Step 3:** `settings.e2e.ts`: "The DSN never reaches the browser" (`seedSettings({ variant: "dsn-stored" })`, load and save the App tab, no response body contains it); "Change from another tab shows live" (context A saves total sessions 10 through the remote; context B shows 10 without reload); "Stale app settings save is refused" (B loaded before A's save, then saves → conflict copy, stored value is A's); "Unknown project settings" (404 + "Project not found"); "Value from the environment is read-only" is a journey precondition the dev server cannot set, so it is tested here by starting the binary with `LIVESPEC_LOG_LEVEL=debug` (as `binary.e2e.ts` does).
- [ ] **Step 4:** `remote-trace.test.ts` (the existing `tests/web` harness that builds and calls the app's remote endpoint): a `getSkillLibrary` call yields span `remote:src/lib/features/settings/remote/skills.remote.ts/getSkillLibrary`.
- [ ] **Step 5:** `bun run test:e2e` → PASS; commit `test(web): settings request counts and technical checks`.

---

## Task 7: User journeys — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `tests/journeys/settings-areas.journey.ts`, `tests/journeys/settings-pack.journey.ts`, `tests/journeys/settings-skills.journey.ts`, `tests/journeys/settings-mcp.journey.ts`, `tests/journeys/settings-project.journey.ts`, `tests/journeys/settings-app.journey.ts`, `.e2e/cache/*` (recorded)

**Interfaces:** Consumes `seedProject`, `seedSettings`, `resetFixture`. Read skills `e2e-army-testing` and `e2e-army-browser` first. Each file: `beforeEach` → `app.open("/")`, `resetFixture`, `seedSettings` (a `describe` per variant where a scenario needs one: `skills-imported` for update and versions, `skill-changed` for "Update creates a new version", `spec-init-available` for "Init specs starts a change", `dsn-stored` for "Clear the DSN"); one `agent.act` per user action, then locator `expect`s; preconditions that need a state change outside the UI (a holder appearing after load, a changed skill folder, spec init available) are set by the fixture in `beforeEach` before `app.open`, never mid-journey.

- [ ] **Step 1:** Write the journeys of the matrix below.
- [ ] **Step 2:** `bun test tests/repo/journeys.test.ts` → PASS.
- [ ] **Step 3:** Record: `bun run test:journeys --workers 1` with `E2E_MODEL_*` exported; fix goals per the skill.
- [ ] **Step 4:** Replay: `bun run test:journeys:replay` → all replayed; the only DSN in the cache is the fixture value `https://key@errors.example/1` (safe to commit); no other token appears.
- [ ] **Step 5:** Commit journeys and cache together `test(journeys): settings for packs, skills, MCP servers and app config`.

**Scenario ↔ journey matrix (user scenarios):**

| Scenario | Journey file |
|---|---|
| Settings areas / Open the app settings | `settings-areas.journey.ts` |
| Settings areas / Open the project settings | `settings-areas.journey.ts` |
| Workflow pack switch / Switch the pack | `settings-pack.journey.ts` |
| Workflow pack switch / Switch disabled while work is in progress | `settings-pack.journey.ts` |
| Skill library management / Import a folder source | `settings-skills.journey.ts` |
| Skill library management / Update creates a new version | `settings-skills.journey.ts` |
| Skill library management / Unchanged update | `settings-skills.journey.ts` |
| Skill library management / Folder outside home is refused | `settings-skills.journey.ts` |
| Skill library management / Import failure is named | `settings-skills.journey.ts` |
| Project skill state / Disable a skill for a project | `settings-project.journey.ts` |
| Project skill state / Limit a skill to roles | `settings-project.journey.ts` |
| MCP library management / Add a server | `settings-mcp.journey.ts` |
| MCP library management / Stored-text hint | `settings-mcp.journey.ts` |
| MCP library management / Daemon variable warning | `settings-mcp.journey.ts` |
| MCP library management / Invalid command is shown on its field | `settings-mcp.journey.ts` |
| MCP library management / Remove a server | `settings-mcp.journey.ts` |
| MCP server check / Check lists tools and variable sources | `settings-mcp.journey.ts` |
| MCP server check / Missing variable is named | `settings-mcp.journey.ts` |
| Project MCP opt-in / Opt in with a role limit | `settings-project.journey.ts` |
| Project MCP opt-in / Opt out | `settings-project.journey.ts` |
| Runtime deny list / Deny a tool for a role | `settings-project.journey.ts` |
| Runtime deny list / Flagged server is only a hint | `settings-project.journey.ts` |
| Runtime deny list / Remove a denial | `settings-project.journey.ts` |
| Project maintenance / Init specs not available yet | `settings-project.journey.ts` |
| Project maintenance / Init specs starts a change | `settings-project.journey.ts` |
| App config form / Save the log level | `settings-app.journey.ts` |
| App config form / Invalid sample rate is refused | `settings-app.journey.ts` |
| App config form / Saved DSN is not shown again | `settings-app.journey.ts` |
| App config form / Clear the DSN | `settings-app.journey.ts` |
| App settings form / Change the session limit | `settings-app.journey.ts` |
| App settings form / Shaping limit above the total is refused | `settings-app.journey.ts` |

---

## Task 8: Full gate — implements 8

**Covers:** 8.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6, Task 7

- [ ] **Step 1:** `bun run check` → every step passes.
- [ ] **Step 2:** `bun run test:e2e` → PASS (needs `CHROME_HEADLESS_SHELL_PATH`).
- [ ] **Step 3:** `bun run test:journeys:replay` → every journey replayed, none recorded.

---

## Scenario → test

**ui-settings-library**
- User scenarios of the matrix above → their journey files (Task 7)
- Settings areas / Unknown project settings → `tests/e2e/settings.e2e.ts` (Task 6)
- Workflow pack switch / Refused switch keeps the pack → `tests/web/settings/project-settings.service.test.ts` (`switchPack` with a holder added after the view: refusal names the holder, view re-set unchanged) (Task 3)
- App config form / Value from the environment is read-only → `tests/e2e/settings.e2e.ts` on the binary with `LIVESPEC_LOG_LEVEL=debug` (Task 6)
- App settings form / Change from another tab shows live → `tests/e2e/settings.e2e.ts` (Task 6)
- App settings form / Stale app settings save is refused → `tests/e2e/settings.e2e.ts` (Task 6)
- Settings remote functions / Library page requests do not grow with rows → `tests/e2e/settings-request-count.e2e.ts` (Task 6) + `skill-library.service.test.ts`, `mcp-library.service.test.ts` call counts (Task 3)
- Settings remote functions / Project settings requests do not grow with rows → `settings-request-count.e2e.ts` (Task 6) + `project-settings.service.test.ts` (Task 3)
- Settings remote functions / An edit refreshes in the same request → `settings-request-count.e2e.ts` (Task 6)
- Settings remote functions / The DSN never reaches the browser → `settings.e2e.ts` (Task 6) + `app-config.service.test.ts` (Task 3)

**skill-library**
- Non-https URL is refused / Option-like ref is refused / Relative folder is refused / Fetch failures are named → existing fetcher tests (unchanged)
- Folder outside the roots is refused / Link out of the roots is refused / Folder inside the roots is imported → `folder-roots.test.ts` (Task 1)
- Versions of every skill → `skills-repository.test.ts` (Task 1)

**mcp-library**
- Environment wins / Keychain fallback / Locked keychain is missing / Locked keychain warns once per variable → `env-then-keychain.test.ts` (Task 2)
- Check lists tools / Check records variable resolutions → `check.test.ts` (Task 2)
- Check stored before resolutions were recorded → `repository.test.ts` (Task 2)
- Stdio server checked through the SDK probe / Server that never answers / Command that cannot start → existing SDK probe tests (unchanged)
- Missing variable → `check.test.ts` (Task 2)
- State survives a rebuild → `rebuild.test.ts`; Secret sources behave alike → `secret-source.test.ts` and `env-then-keychain.test.ts` via the contract suite (Task 2)
- In-memory source with a given origin → `fakes/secret-source.test.ts` (Task 2)

**user-journeys**
- Seed does not operate the UI / Usage is seeded through the fixture / Settings data is seeded through the fixture → `tests/repo/journeys.test.ts` (Task 5)
