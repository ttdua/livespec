# Project Settings Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (project-settings, domain-contracts, composition-root) and `design.md`.

**Goal:** Deliver the Project aggregate, project settings and app settings with defaults, validation, history and the `project.settings-changed` event, stored in SQLite and wired into the composition root.

**Architecture:** New package `@livespec/projects` with `domain/` (pure decide functions and validators), `server/` (ports and services that run load → decide → save in one `transact` and publish events after commit), `store/` (migrations and SQLite repositories) and `fakes/` (in-memory repositories). `@livespec/contracts` gains the event type and a system `EventBus`; the web composition root migrates, ensures app settings from `home` and binds the services.

**Tech Stack:** Bun, TypeScript (strict), Kysely 0.29.9 on `bun:sqlite` via `@livespec/store`, `bun:test`.

## Global Constraints

- Bun only; pin exact versions (`kysely` `0.29.9`, same as `packages/store`); `"license": "SEE LICENSE IN LICENSE.md"`; `"private": true`, `"type": "module"`.
- Domain modules import only `@livespec/contracts` and relative domain modules; no `Date.now()`, `new Date()` without args, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`.
- No package reads `process.env` (existing `tests/repo/config-env.test.ts`); `packages/*` never import `@livespec/di` (`tests/repo/di-guard.test.ts`).
- Defaults: mode `standard`, frontier `false`, `planGate` `always`, `dependencyBlock` `start`, `specConcurrency` `lock`, `workflowPack` `agent-skills`; app `projectsRoot` `<home>/ls_projects`, `totalSessions` 8, `shapingSessions` 2.
- Migration names `<YYYYMMDDHHmm>_projects_<snake_case>`, set name `projects`.
- Business outcomes are `Result` values with `DomainError`; only defects (corrupt rows, DB failure) throw.
- Gate: `bun run check` passes at the end of every task.

## Review Focus

1. Concurrent add of the same repository → the unique index, not a pre-check alone, must yield `project-exists` (Task 3: SQLite test inserting twice through two repository calls in separate transactions).
2. `projectsRoot` with a trailing slash (`/data/projects/`) or `/` → clone path has no double slash (Task 2 `project.test.ts`: `/data/projects/acme/api`, root `/` → `/acme/api`).
3. Patch with a value of the wrong type (`frontier: "yes"`, `limits: null`) → issue at that path, no throw (Task 2 validator tests).
4. Event publish handler throws → the command still returns success and the failure is logged (Task 4 test with a throwing subscriber and a recording logger).
5. Settings JSON missing a key added by a later version (forward compat) → the read throws naming the project, never returns a partial object (Task 3 corrupt-row test covers a missing key as well as a bad value).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["project.settings-changed"]` | modified (`@livespec/contracts`) | `{ readonly version: number; readonly changed: readonly string[] }` | yes |
| `createEventBus` | new (`@livespec/contracts/system`) | `() => EventBus` — same delivery/failure semantics as `InMemoryEventBus`, retains nothing | yes |
| `FORGE_KINDS`, `ForgeKind` | new | `["github", "gitea"] as const` | yes |
| `ProjectRepo` | new | `RepoRef & { readonly forge: ForgeKind }` | yes |
| `PLAN_GATES`, `DEPENDENCY_BLOCKS`, `SPEC_CONCURRENCIES` | new | `["always","on-escalation"]`, `["start","build"]`, `["lock","detect"]` (as const) | yes |
| `ProjectSettings` | new | `Readonly<{ connection: string; orchestratorModel: ModelRef; mode: ProjectMode; frontier: boolean; planGate: PlanGate; dependencyBlock: DependencyBlock; specConcurrency: SpecConcurrency; workflowPack: string }>` | yes |
| `ProjectSettingName` | new | `keyof ProjectSettings` | yes |
| `ProjectSettingsPatch` | new | `Partial<ProjectSettings>` (input arrives as `unknown`) | yes |
| `DEFAULT_PROJECT_SETTINGS` | new | `Omit<ProjectSettings, "connection" \| "orchestratorModel">` with the defaults above | yes |
| `AppSettings` | new | `Readonly<{ projectsRoot: string; limits: Readonly<{ totalSessions: number; shapingSessions: number }> }>` | yes |
| `defaultAppSettings` | new | `(home: string) => Result<AppSettings, DomainError<"invalid-settings">>` (relative `home` → issue at `home`) | yes |
| `Versioned<T>` | new | `Readonly<{ version: number; value: T }>` | yes |
| `HistoryEntry<T>` | new | `Readonly<{ version: number; settings: T; changed: readonly string[]; changedAt: Date }>` — `changed` holds dotted paths, `[]` for version 1 | yes |
| `Project` | new | `Readonly<{ id: ProjectId; repo: ProjectRepo; integrationBranch: string; clonePath: string; createdAt: Date; settings: Versioned<ProjectSettings> }>` | yes |
| `NewProjectInput` | new | `{ repo: ProjectRepo; integrationBranch: string; connection: string; orchestratorModel: ModelRef }` (validated from `unknown`) | yes |
| `SettingsIssue` | new | `Readonly<{ path: string; message: string }>` | yes |
| `InvalidSettings` | new | `DomainError<"invalid-settings">` with `details: { issues: readonly SettingsIssue[] }` | yes |
| `ProjectErrorCode` | new | `"invalid-settings" \| "project-exists" \| "project-not-found" \| "settings-conflict"` | yes |
| `validateNewProject` | new | `(input: unknown) => Result<NewProjectInput, InvalidSettings>`; paths `repo.forge`, `repo.host`, `repo.owner`, `repo.name`, `integrationBranch`, `connection`, `orchestratorModel.agentId`, `orchestratorModel.modelId` | yes |
| `validateProjectSettingsPatch` | new | `(patch: unknown) => Result<ProjectSettingsPatch, InvalidSettings>`; paths prefixed `settings.` | yes |
| `validateAppSettingsPatch` | new | `(patch: unknown, current: AppSettings) => Result<AppSettingsPatch, InvalidSettings>`; paths prefixed `settings.` (`settings.limits.shapingSessions` checked against the merged total) | yes |
| `AppSettingsPatch` | new | `{ projectsRoot?: string; limits?: { totalSessions?: number; shapingSessions?: number } }` | yes |
| `DecideContext` | new | `Readonly<{ now: Date; eventId: EventId }>` — values, not generators (domain stays pure); a decision emits at most one event | yes |
| `createProject` | new | `(input: NewProjectInput, projectsRoot: string, projectId: ProjectId, ctx: DecideContext) => { project: Project; history: HistoryEntry<ProjectSettings>; event: EventOf<"project.added"> }` | yes |
| `clonePathFor` | new (domain, internal) | `(root: string, owner: string, name: string) => string` — root without trailing `/`, then `/<owner>/<name>` | no |
| `SettingsChange<T>` | new | `{ kind: "unchanged" } \| { kind: "changed"; next: Versioned<T>; history: HistoryEntry<T> }` | yes |
| `changeProjectSettings` | new | `(project: Project, expectedVersion: number, patch: ProjectSettingsPatch, ctx: DecideContext) => Result<{ change: SettingsChange<ProjectSettings>; event?: EventOf<"project.settings-changed"> }, DomainError<"settings-conflict">>` | yes |
| `changeAppSettings` | new | `(current: Versioned<AppSettings>, expectedVersion: number, patch: AppSettingsPatch, now: Date) => Result<SettingsChange<AppSettings>, DomainError<"settings-conflict">>` | yes |
| Span names | new | `projects.add-project`, `projects.change-settings`, `projects.ensure-app-settings`, `projects.change-app-settings`; attributes `project.id` (when known), `error.code` (on a refused command) | yes |
| `ProjectsTables` | new | `{ projects; project_settings_versions; app_settings; app_settings_versions }` per design D4 (times epoch ms, JSON as text) | yes |
| `projectsMigrations` | new | `ModuleMigrations` `{ module: "projects", migrations: { "202612080000_projects_create_tables": … } }` | yes |
| `ProjectRepository` | new | `{ findById(id): Promise<Project \| undefined>; insert(project, history): Promise<Result<void, DomainError<"project-exists">>>; saveSettings(id, expectedVersion, next, history): Promise<Result<void, DomainError<"settings-conflict">>>; history(id): Promise<readonly HistoryEntry<ProjectSettings>[]>; list(): Promise<readonly Project[]> }` (ordered by `created_at`, then `id`) | yes |
| `AppSettingsRepository` | new | `{ get(): Promise<Versioned<AppSettings> \| undefined>; insertInitial(value, history): Promise<boolean>; save(expectedVersion, next, history): Promise<Result<void, DomainError<"settings-conflict">>>; history(): Promise<readonly HistoryEntry<AppSettings>[]> }` | yes |
| `RepositoryFactory` | new | `(db: Kysely<ProjectsTables>) => { projects: ProjectRepository; appSettings: AppSettingsRepository }` (the service calls it through one helper `reposFor(trx)` with a single documented cast from `Transaction<OutboxTables & ProjectsTables>`, as `transaction.ts` does); `sqliteRepositories` (root) and `InMemoryRepositories` (fakes, `.for(trx?)` ignoring trx) | yes |
| `ProjectServiceDeps` | new | `{ db: Kysely<OutboxTables & ProjectsTables>; repos: RepositoryFactory; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer }` | yes |
| `ProjectService` | new | `add(input: unknown): Async<Project, ProjectErrorCode>; get(id: ProjectId): Async<Project, "project-not-found">; list(): Promise<readonly Project[]>; changeSettings(id: ProjectId, expectedVersion: number, patch: unknown): Async<Project, ProjectErrorCode>; history(id: ProjectId): Async<readonly HistoryEntry<ProjectSettings>[], "project-not-found">` | yes |
| `AppSettingsService` | new | `ensure(home: string): Promise<Versioned<AppSettings>>` (throws on relative home); `get(): Promise<Versioned<AppSettings>>` (throws `Error("app settings missing")` when none are stored); `change(expectedVersion: number, patch: unknown): Async<Versioned<AppSettings>, "invalid-settings" \| "settings-conflict">`; `history(): Promise<readonly HistoryEntry<AppSettings>[]>` | yes |
| `AppDatabase` | modified (web) | `OutboxTables & ProjectsTables` | no |
| `EventBusToken`, `ProjectsToken`, `AppSettingsToken` | new (web) | `token<EventBus>("EventBus")`, `token<ProjectService>("ProjectService")`, `token<AppSettingsService>("AppSettingsService")` | no |
| `AppAdapters` | modified (web) | adds `bus: EventBus` | no |
| `composeApp` | modified (web) | `(config: AppConfig, deps: { home: string; err?: (m: string) => void }) => Promise<Scope>` | no |

Apply deviations (internal, recorded in apply.md): added domain full-value validators `validateProjectSettings(value: unknown)` and `validateAppSettings(value: unknown)` (stored rows are validated by the domain, not by `store/rows.ts`); added internal modules `domain/fields.ts`, `domain/decide.ts` (`DecideContext`, `SettingsChange`, `decideChange`), `server/deps.ts` (`ProjectServiceDeps`, `reposFor`), `server/traced.ts`; `AppSettingsDeps` exported from the root entry.

Notes: `NewProjectInput` validation of `orchestratorModel.agentId` uses `parseId("agent", …)`. The repository's `insert` maps the error to `project-exists` only when its `code` is `SQLITE_CONSTRAINT_UNIQUE` and its message names `projects.host`, `projects.owner` and `projects.name`; any other error (duplicate id included) rethrows. Read paths re-validate stored JSON with the same validators and throw `Error("corrupt settings for project <id>: …")` / `"corrupt app settings: …"`.

---

## Task 1: Event catalog and system event bus — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`, `packages/contracts/src/events/fake.ts`, `packages/contracts/src/system/index.ts`
- Create: `packages/contracts/src/events/deliver.ts`, `packages/contracts/src/system/event-bus.ts`, `packages/contracts/src/system/event-bus.test.ts`

- [ ] **Step 1:** In `catalog.test.ts` add a `"project.settings-changed"` entry to `samples`, rename the test to "lists the 20 types…", change the expected list to 20 types ending with `project.settings-changed` and `new Set(EVENT_TYPES).size` to 20 (the `ts-expect-error` exhaustiveness case stays valid); add a type-level payload check `const p: EventPayloads["project.settings-changed"] = { version: 2, changed: ["mode"] }`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/events/catalog.test.ts` → FAIL (19 types / type error in `bun run typecheck`).
- [ ] **Step 3:** Add the payload and the key `"project.settings-changed": true` (last) in `catalog.ts`.
- [ ] **Step 4:** Write `system/event-bus.test.ts`: `describeEventBusContract("createEventBus", () => subject(createEventBus()))` with a local copy of the `subject()` helper of `events/fake.test.ts` (it is not exported), plus test `does not retain published events` asserting `"published" in bus` is false.
- [ ] **Step 5:** Run it → FAIL (`createEventBus` missing).
- [ ] **Step 6:** Move the subscription list and delivery loop of `InMemoryEventBus` into `events/deliver.ts` as `class Subscriptions { subscribe(type, h): () => void; deliver(events, onEach?: (e) => void): Promise<PublishReport> }`; `InMemoryEventBus` records in `onEach`; `system/event-bus.ts` exports `createEventBus(): EventBus` without recording; export it from `system/index.ts`.
- [ ] **Step 7:** Run `bun test packages/contracts` and `bun run typecheck` → PASS.
- [ ] **Step 8:** Commit `feat(contracts): project.settings-changed event and system event bus`.

## Task 2: Projects package and domain model — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/projects/package.json`, `packages/projects/src/index.ts`, `packages/projects/src/fakes/index.ts` (empty export for now), `packages/projects/src/domain/{values.ts,issues.ts,validate-project.ts,validate-settings.ts,project.ts,project-settings.ts,app-settings.ts,diff.ts}` and a `*.test.ts` beside each of `validate-project`, `validate-settings`, `project`, `project-settings`, `app-settings`, `diff`
- Create: `tests/repo/projects-guard.test.ts`
- Modify: `bun.lock` (via `bun install`)

**Interfaces:** Produces every domain contract above (`ProjectSettings` … `changeAppSettings`, `defaultAppSettings`, `DecideContext`, `SettingsChange`).

- [ ] **Step 1:** Create `package.json` (`@livespec/projects`, exports `"."` → `./src/index.ts`, `"./fakes"` → `./src/fakes/index.ts`, dependencies `"@livespec/contracts": "workspace:*"`, `"@livespec/store": "workspace:*"`, `"kysely": "0.29.9"`); add `packages/projects/src/index.ts` and `src/fakes/index.ts` as `export {};`; run `bun install`; run `bun test tests/repo` → PASS (manifest, license and exact-version invariants accept the package).
- [ ] **Step 2: Guard test first.** `tests/repo/projects-guard.test.ts` exports `findProjectsViolations(files)` and tests: (a) repository invariant → `[]` for non-test files under `packages/projects/src`; (b) a fake domain file importing `kysely` → reports its path; (c) a fake domain file calling `Date.now()` → reports its path; (d) any non-test file under `packages/projects/src` mentioning `AgentSessionPort` → reports its path. Reuse `stripComments` from `tests/repo/helpers.ts`. Patterns: imports other than `@livespec/contracts` and `./`/`../` within `domain/`; `\bDate\.now\(`, `\bnew Date\(\s*\)`, `\bMath\.random\(`, `\bcrypto\.randomUUID\(`, `\bBun\.`, `\bprocess\.` (domain only); `AgentSessionPort` (all of `src/`). Run: fixture cases (b)–(d) go red before `findProjectsViolations` is written, then green; (a) is a regression guard and passes on the empty package.
- [ ] **Step 3: Validator tests** (`validate-project.test.ts`, `validate-settings.test.ts`), each asserting `result.ok === false` and `result.error.code === "invalid-settings"` and the exact `details.issues.map(i => i.path)`:
  - owner `acme/../../etc` → `["repo.owner"]`
  - owner `.hidden`, name `a\\b`, integrationBranch `""` → `["repo.owner","repo.name","integrationBranch"]`
  - name `"api\u0007"` → `["repo.name"]`; host `""` → `["repo.host"]`
  - forge `"gitlab"` → `["repo.forge"]`
  - connection `""`, orchestratorModel `{ agentId: "", modelId: "" }` → `["connection","orchestratorModel.agentId","orchestratorModel.modelId"]`
  - missing connection → `["connection"]`
  - patch `{ planGate: "sometimes", mode: "turbo" }` → contains `settings.planGate` and `settings.mode`
  - patch `{ colour: "red" }` → `["settings.colour"]`; patch `{ frontier: "yes" }` → `["settings.frontier"]`; patch `"x"` (not an object) → `["settings"]`; patch `{ orchestratorModel: { modelId: "m" } }` → `["settings.orchestratorModel.agentId"]` (both fields required)
  - app patch `{ limits: { totalSessions: 0 } }` → `["settings.limits.totalSessions"]`; `{ projectsRoot: "projects" }` → `["settings.projectsRoot"]`; `{ limits: { shapingSessions: 9 } }` with current total 8 → `["settings.limits.shapingSessions"]`; `{ limits: null }` → `["settings.limits"]`
  - valid inputs return `ok` with the narrowed value.
- [ ] **Step 4:** Run → FAIL; implement `values.ts` (constants, types, `DEFAULT_PROJECT_SETTINGS`), `issues.ts` (`invalidSettings(issues)` builder, `IssueCollector` with `at(path, message)`), `validate-project.ts`, `validate-settings.ts`. Use `isOneOf` and `parseId` from contracts; absolute path check is `value.startsWith("/")` (POSIX-only app; no `node:path` in domain). Run → PASS.
- [ ] **Step 5: Decide tests:**
  - `project.test.ts` `createProject`: input `github.com/acme/api`, branch `main`, root `/home/u/ls_projects` → `clonePath === "/home/u/ls_projects/acme/api"`, settings `{ version: 1, value: { ...DEFAULT_PROJECT_SETTINGS, connection, orchestratorModel } }`, history `{ version: 1, changed: [] }`, event `project.added` with `repo` `{ host, owner, name }` and `projectId`; root `/data/projects/` → `/data/projects/acme/api`; root `/` → `/acme/api`.
  - `project-settings.test.ts` `changeProjectSettings`: mode `premium` with expected 1 → `changed`, version 2, `changed: ["mode"]`, event payload `{ version: 2, changed: ["mode"] }`; equal values or `{}` → `unchanged`, no event; expected 0 with equal values → `settings-conflict`.
  - `app-settings.test.ts`: `defaultAppSettings("/home/u")` → `{ projectsRoot: "/home/u/ls_projects", limits: { totalSessions: 8, shapingSessions: 2 } }`; `defaultAppSettings("home/u")` → issue at `home`; `changeAppSettings` with `{ limits: { totalSessions: 12 } }` → version 2, `changed: ["limits.totalSessions"]`; stale version with equal values → `settings-conflict`.
  - `diff.test.ts`: `changedPaths(a, b)` returns sorted dotted paths of leaf differences, comparing `ModelRef` as a leaf via its fields (`orchestratorModel` when either field differs).
- [ ] **Step 6:** Run → FAIL; implement `diff.ts` (`changedPaths(before: object, after: object): string[]`, treats `orchestratorModel` as one leaf, recurses into `limits`), `project.ts` (with pure `clonePathFor(root, owner, name)`), `project-settings.ts`, `app-settings.ts`; export the domain from `src/index.ts`. Run `bun test packages/projects tests/repo/projects-guard.test.ts` → PASS.
- [ ] **Step 7:** `bun run check` → PASS; commit `feat(projects): domain model, validation and settings decisions`.

## Task 3: Persistence — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/projects/src/store/{schema.ts,migrations.ts,project-repository.ts,app-settings-repository.ts,rows.ts,index.ts}`, `packages/projects/src/server/ports.ts`, `packages/projects/src/fakes/{repositories.ts,index.ts}`, `packages/projects/src/testing/repository-contract.ts`, `packages/projects/src/store/repositories.test.ts`, `packages/projects/src/fakes/repositories.test.ts`
- Modify: `packages/projects/src/index.ts`

**Interfaces:** Consumes Task 2 types; produces `ProjectsTables`, `projectsMigrations`, `ProjectRepository`, `AppSettingsRepository`, `RepositoryFactory`, `sqliteRepositories`, `InMemoryRepositories`.

- [ ] **Step 1:** Write `testing/repository-contract.ts` exporting `describeRepositoryContract(label, setup: () => Promise<{ repos: ReturnType<RepositoryFactory>; dispose(): Promise<void> }>)` with tests: insert then `findById` returns an equal `Project` (all settings non-default: mode `budget`, frontier `true`, `planGate` `on-escalation`, `dependencyBlock` `build`, `specConcurrency` `detect`, `workflowPack` `superpowers`); second insert of same `host/owner/name` with a different id → `project-exists`; `saveSettings` with expected 1 → ok, second with expected 1 → `settings-conflict`; `history` newest first `[3,2,1]`; `list()` returns two inserted projects in `created_at` order (and `[]` when empty); unknown id → `findById` undefined; app `insertInitial` twice → `true` then `false` and the first value kept; app `save` stale → `settings-conflict`; app history newest first.
- [ ] **Step 2:** Wire the suite in `fakes/repositories.test.ts` and `store/repositories.test.ts` (the latter on `createTestStore({ modules: [projectsMigrations] })`); run → FAIL (missing modules).
- [ ] **Step 3:** Implement `schema.ts` + `migrations.ts` per design D4: `projects` (`id text primary key`, `forge`, `host`, `owner`, `name`, `integration_branch`, `clone_path`, `created_at integer`, `settings_version integer`, `settings text`, unique index `projects_repo_unique (host, owner, name)`), `project_settings_versions` (`project_id text references projects(id)`, `version integer`, `settings text`, `changed text`, `changed_at integer`, `primary key (project_id, version)`), `app_settings` (`id integer primary key check (id = 1)`, `version integer`, `settings text`), `app_settings_versions` (`version integer primary key`, `settings text`, `changed text`, `changed_at integer`).
- [ ] **Step 4:** Implement `server/ports.ts`, the in-memory repositories (deep-copy on read/write), and the SQLite repositories (`rows.ts` maps rows ↔ domain and re-validates JSON with Task 2 validators; `saveSettings` is `update … where id = ? and settings_version = ?` and checks `numUpdatedRows === 0n` (a `bigint`); `insert` maps the unique error per the Contracts note). Run `bun test packages/projects` and `bun run typecheck` → PASS.
- [ ] **Step 5:** Add SQLite-only tests in `store/repositories.test.ts`: overwrite `settings` with `{"mode":"turbo"}` → `findById` rejects with a message containing the project id; overwrite with valid JSON missing `workflowPack` → rejects the same way; a corrupt `app_settings` row → `get()` rejects with `app settings`; a new repository instance on the same db reads equal settings (round-trip); inserting a second project with an existing id but another repository rejects (not `project-exists`). Run → PASS.
- [ ] **Step 6:** `bun run check` → PASS; commit `feat(projects): sqlite and in-memory repositories`.

## Task 4: Application services — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Create: `packages/projects/src/server/{project-service.ts,app-settings-service.ts,publish.ts,traced.ts}`, `packages/projects/src/server/project-service.test.ts`, `packages/projects/src/server/app-settings-service.test.ts`, `packages/projects/src/server/test-support.ts`
- Modify: `packages/projects/src/index.ts`

**Interfaces:** Consumes `RepositoryFactory`, `projectsMigrations`, Task 2 decisions, `transact` from `@livespec/store`; produces `createProjectService(deps: ProjectServiceDeps): ProjectService`, `createAppSettingsService(deps: Omit<ProjectServiceDeps, "bus" | "ids">): AppSettingsService` (keeps `tracer`).

- [ ] **Step 1:** `test-support.ts`: `setupServices()` creates a test store with `projectsMigrations`, `ManualClock(2026-12-08T00:00:00Z)`, `SequentialIdGenerator`, `InMemoryEventBus`, a recording logger, a recording tracer (local `Tracer` that stores `{ name, attributes }` per span and supports `setAttribute`), both services, and calls `appSettings.ensure("/home/u")`.
- [ ] **Step 2: Failing tests** in `project-service.test.ts`:
  - `adds a project with defaults and a clone path` — clone path `/home/u/ls_projects/acme/api`, version 1 defaults, `history` length 1, `bus.published` = one `project.added` with that `projectId`.
  - `refuses the same repository twice` — second `add` → `project-exists`, one `project.added`.
  - `projects root change affects only later projects` — change root to `/data/projects`, second project under `/data/projects/`, first unchanged.
  - `mode change emits an event` — version 2, event `{ version: 2, changed: ["mode"] }`.
  - `only the event leaves the change` — wildcard subscriber sees exactly one `project.settings-changed`.
  - `unchanged values store nothing` — version 1, history length 1, no event.
  - `stale version is refused` — two changes with expected 1 → second `settings-conflict`, version stays 2.
  - `every invalid field is reported` — `{ planGate: "sometimes", mode: "turbo" }` → paths include both; history length unchanged; no event.
  - `unknown project is refused` → `project-not-found` for `changeSettings`, `get`, `history`.
  - `history lists every version newest first` — `[3,2,1]`, version 1 `changed: []`.
  - `invalid add is refused and stores nothing` — empty connection → `invalid-settings`, no project event.
  - `projects are listed in creation order` — add `acme/api` then (clock advanced 1 ms) `acme/web` → `list()` ids in that order; `empty list` on a fresh setup without projects → `[]`.
  - `mode change is traced` — tracer recorded exactly one span `projects.change-settings` with `project.id`.
  - `refusal is visible on the span` — stale version → span attribute `error.code` `settings-conflict`.
  - `publish failure is logged and the change still succeeds` — throwing subscriber; result ok; logger recorded one `warn` naming the event id.
- [ ] **Step 3: Failing tests** in `app-settings-service.test.ts`: `defaults on first start`; `stored settings survive a restart` (change root, `ensure("/home/u")` again → `/data/projects`); `relative home is refused` (`ensure("home/u")` on an empty db rejects with a message containing `home`, and `get()` then rejects with `app settings missing`; use a fresh store without the `ensure` from `setupServices`); `relative projects root is refused`; `shaping limit above the total is refused`; `limit change stores a new version` (`changed: ["limits.totalSessions"]`); `stale app settings version is refused`; `publishes no event` (bus empty after a change).
- [ ] **Step 4:** Run → FAIL; implement the services: each command runs `transact(db, clock, async ({ trx, recordEvent }) => …)` with `reposFor(trx)`, validates app patches inside the unit against the loaded current value; `add` reads app settings inside the same unit and throws `Error("app settings missing")` when none exist; `ensure` validates `home` before opening a transaction; returns `Result` from inside the unit (a domain refusal returns early without writes; `insert` conflicts return `project-exists` and the unit throws nothing), then `publishAfterCommit(bus, events, logger)` in `publish.ts` logs each `PublishReport` failure with `logger.warn("event handler failed", { eventId, error })`. Event ids come from `ids.next("event")`; project ids from `ids.next("project")`; `now` from `clock.now()`. Wrap each command in `tracer.span("projects.<command>", async (span) => …)` through one helper `traced(tracer, name, attrs, fn)` in `server/traced.ts` that sets `error.code` when `fn` resolves to `{ ok: false }`. Keep each command a separate small function in its file (no service closure holding all commands' logic). Run `bun test packages/projects` and `bun run typecheck` → PASS.
- [ ] **Step 5:** `bun run check` → PASS; commit `feat(projects): project and app settings services`.

## Task 5: Composition root wiring — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 4

**Files:**
- Unchanged but impacted: `apps/web/src/lib/server/daemon/daemon.ts` (`compose: (config) => Promise<Scope>` stays; `main.ts` adapts)
- Create: `tests/repo/projects-entries.test.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts}`, `apps/web/src/main.ts`, `apps/web/src/hooks.server.ts`, `apps/web/package.json`, `tests/web/composition/compose.test.ts`, `tests/web/composition/wire.test.ts`, `bun.lock`

**Interfaces:** Consumes `createEventBus`, `projectsMigrations`, `sqliteRepositories`, `createProjectService`, `createAppSettingsService`; produces the modified `composeApp`, `wireApp`, `AppAdapters`, tokens.

- [ ] **Step 1:** Add `"@livespec/projects": "workspace:*"` to `apps/web/package.json`; `bun install`.
- [ ] **Step 2: Failing tests.** `compose.test.ts`: every `composeApp(config())` call becomes `composeApp(config(), { home: "/home/u" })`; `container from AppConfig` also resolves `EventBusToken`, `ProjectsToken`, `AppSettingsToken` and selects from `projects` (empty); new `app settings default from the home directory` → `(await app.resolve(AppSettingsToken).get())` is `{ version: 1, value: { projectsRoot: "/home/u/ls_projects", limits: { totalSessions: 8, shapingSessions: 2 } } }`. `wire.test.ts` `container from fakes`: test store with `projectsMigrations`, `bus: new InMemoryEventBus()`; after `ensure("/home/u")`, `add` a project through `ProjectsToken` → `bus.published[0].type === "project.added"`; `store is closed last` passes `bus`. New compose test `failed app settings closes the store once`: `composeApp(config(), { home: "home/u" })` rejects with a message containing `home` on a fresh data dir, the `app_settings` table is empty (read with a separate `bun:sqlite` connection after the rejection), and the journal-mode probe (as in `failed build closes what was opened`) succeeds. New `tests/repo/projects-entries.test.ts` imports `@livespec/projects` (`DEFAULT_PROJECT_SETTINGS.mode === "standard"`) and `@livespec/projects/fakes` (`InMemoryRepositories` is a function).
- [ ] **Step 3:** Run `bun test tests/web/composition` → FAIL.
- [ ] **Step 4:** Implement: `AppDatabase = OutboxTables & ProjectsTables`; tokens; `AppAdapters.bus`; `wireApp` binds `EventBusToken` (value) and the two services as app singletons built from the bound adapters (store, clock, ids, bus, logger, tracer) with `sqliteRepositories`; `composeApp(config, { home, err })` migrates `[storeMigrations, projectsMigrations]`, passes `bus: createEventBus()`, and after `wireApp` sets `store = undefined` (the scope now owns it) and calls `await scope.resolve(AppSettingsToken).ensure(home)` in a nested try that disposes the scope and rethrows the original error; `main.ts` passes `compose: (config) => composeApp(config, { home: input.home })` from one `readProcessInput()` result; `hooks.server.ts` keeps one `readProcessInput()` result and passes its `home`.
- [ ] **Step 5:** Run `bun test tests/web/composition` → PASS; `bun run check` → PASS (includes `svelte-check` and the web build).
- [ ] **Step 6:** Commit `feat(web): wire projects and app settings into the composition root`.

---

## Scenario → test

project-settings:
- Entries are importable → `tests/repo/projects-entries.test.ts`
- Domain modules stay pure → `tests/repo/projects-guard.test.ts` › repository invariant
- A violation is reported → `tests/repo/projects-guard.test.ts` › kysely import / Date.now fixtures
- Repository with a path separator is refused → `validate-project.test.ts` + `project-service.test.ts` › invalid add stores nothing
- Unsafe repository segments are refused → `validate-project.test.ts`
- Control character in the name is refused → `validate-project.test.ts`
- Project is added with defaults and a clone path → `project-service.test.ts` › adds a project with defaults and a clone path
- Projects root change affects only later projects → `project-service.test.ts` › projects root change affects only later projects
- Same repository twice is refused → `project-service.test.ts` › refuses the same repository twice; `repository-contract.ts` › project-exists
- Defaults match the workflow settings table → `project.test.ts` › createProject defaults
- Missing connection is refused → `validate-project.test.ts`
- Every invalid field is reported → `project-service.test.ts` › every invalid field is reported
- Unknown setting is refused → `validate-settings.test.ts`
- Invalid settings at add time are refused → `validate-project.test.ts` + `project-service.test.ts` › invalid add
- Invalid app limit is refused → `validate-settings.test.ts`
- Mode change emits an event → `project-service.test.ts` › mode change emits an event
- Unchanged values store nothing → `project-service.test.ts` › unchanged values store nothing
- Unknown project is refused → `project-service.test.ts` › unknown project is refused
- Stale version is refused → `project-service.test.ts` › stale version is refused
- Stale app settings version is refused → `app-settings-service.test.ts` › stale app settings version is refused
- The package cannot reach sessions → `tests/repo/projects-guard.test.ts` › AgentSessionPort
- Only the event leaves the change → `project-service.test.ts` › only the event leaves the change
- Defaults on first start → `app-settings-service.test.ts` › defaults on first start
- Stored settings survive a restart → `app-settings-service.test.ts` › stored settings survive a restart
- Relative home is refused → `app-settings-service.test.ts` › relative home is refused
- Relative projects root is refused → `app-settings-service.test.ts` › relative projects root is refused
- Shaping limit above the total is refused → `app-settings-service.test.ts` › shaping limit above the total is refused
- Limit change stores a new version → `app-settings-service.test.ts` › limit change stores a new version
- Projects are listed in creation order → `project-service.test.ts` › projects are listed in creation order; `repository-contract.ts` › list
- Empty list → `project-service.test.ts` › empty list
- Mode change is traced → `project-service.test.ts` › mode change is traced
- Refusal is visible on the span → `project-service.test.ts` › refusal is visible on the span
- History lists every version newest first → `project-service.test.ts` › history lists every version newest first
- Settings round-trip through SQLite → `store/repositories.test.ts` › round-trip
- Corrupt stored settings fail the read → `store/repositories.test.ts` › corrupt settings
- Fake and SQLite repositories behave alike → `describeRepositoryContract` in both repository test files

domain-contracts:
- Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts` › 20 types
- Payloads carry their subjects → `catalog.test.ts` › payload type check
- Handlers switch exhaustively → existing `catalog.test.ts` exhaustiveness test (now covers 20 types)
- Delivery follows order / Type filter and wildcard / Unsubscribed handler receives nothing → `describeEventBusContract` on `InMemoryEventBus` and `createEventBus`
- System bus passes the contract suite → `packages/contracts/src/system/event-bus.test.ts`

composition-root:
- Container from AppConfig → `tests/web/composition/compose.test.ts` › container from AppConfig
- App settings default from the home directory → `compose.test.ts` › app settings default from the home directory
- Settings reach the adapters → `compose.test.ts` › settings reach the adapters
- Store is closed last → `wire.test.ts` › store is closed last
- Container from fakes → `wire.test.ts` › container from fakes
