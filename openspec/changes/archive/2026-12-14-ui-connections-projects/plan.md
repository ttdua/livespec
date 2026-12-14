# First Run, Connections and Projects Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions), with `brainstorm.md` for intent.

**Goal:** A user goes from a fresh install to a cloned project in the browser: project list and first-run steps at `/`, Connections at `/connections`, Add project at `/projects/new` with live clone progress and Cancel at `/projects/new/<id>`.

**Architecture:** Three web features (`environment`, `connections`, `projects`) under `apps/web/src/lib/features/`, each a thin remote layer over a server service that uses the merged packages (`@livespec/forge`, `@livespec/projects`, `@livespec/repo-git`, `@livespec/model-pools`). The clone runs as an app-scope `CloneJobs` job that adds, clones and removes on failure. Two small additions to shared packages: `ForgeRepository.permissions` and `ProjectService.remove` with `project.removed`.

**Tech Stack:** SvelteKit 3 remote functions (`query`, `query.live`, `form`, `command`), Svelte 5, Valibot, shadcn-svelte, `bun:test`, Playwright (technical checks), e2e Army (journeys).

## Global Constraints

- Bun only; exact versions; no new dependency.
- Use `#lib` imports in `apps/web`; tests live in `tests/web/<feature>/`, as the existing ones do.
- Remote rules (`30-platform.md` §1b):
  - one `<resource>.remote.ts` per resource under `features/<f>/remote/`, exporting only remote functions;
  - every argument has a Valibot schema, and preflight schemas live in `schemas/`;
  - live queries resolve from `appScope()` and yield only counters or small state;
  - every mutation declares its refresh;
  - no business rule lives in a remote file.
- A GET has no side effect, so the repository cache refresh is a `command`.
- Tokens never leave the server: not in a remote result, page, log field or event.
- Git minimum is 2.32. Environment commands: `brew install git` / `brew upgrade git` on darwin, `sudo apt-get install git` on linux, none elsewhere.
- Search: at most 50 results, a 5-minute cache per connection, 250 ms input debounce.
- Fixtures are active only with `LIVESPEC_DEV_FIXTURE=1`.
- Lint is strict in production code; a suppression needs an owner-approved `lint/exceptions.json` entry (ask first).
- Coding standards: `coding-standards`, `ddd-standards`, `svelte-coding-standards`. Write the failing test first.

## Review Focus

- **Double submit of Add project.** Expected: the second add gets `project-exists` and starts no second job. Test in Task 4 (`add-project.test.ts`: "second add while cloning is refused").
- **Cancel racing completion.** Expected: a finished job keeps `succeeded`. Test in Task 4 (`clone-job-store.test.ts`: "cancel after finish changes nothing").
- **Search text with regex metacharacters** (`a.b`, `(`). Expected: a literal match with no throw. Test in Task 4 (`repository-search.test.ts`: "text is matched literally").
- **Token read failure during search or clone.** Expected: the failure code is shown, and a clone removes its project. Tests in Task 4 (`repository-search.test.ts`: "token failure is reported"; `run-clone-job.test.ts`: "token failure removes the project").
- **Reload after an app restart.** Expected: "No clone in progress". Test in Task 7 (`projects.e2e.ts`: "no-job page").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ForgeRepository` (`@livespec/contracts`) | modified | `{ repo: RepoRef; defaultBranch: string; private: boolean; permissions: { push: boolean; issues: boolean } }` | yes |
| `InMemoryForge.addRepository` (`@livespec/contracts/fakes`) | modified | `addRepository(r: Omit<ForgeRepository, "permissions"> & { permissions?: Partial<ForgeRepository["permissions"]> }): void`; a missing permission is `true` | yes |
| `project.removed` (domain event) | new | payload `{ readonly repo: RepoRef }`; `EVENT_TYPES` length 42; not in the app catalog | yes |
| `ProjectRepository.remove` (`@livespec/projects`) | new | `remove(id: ProjectId): Promise<boolean>`, false when absent; runs in the unit of work | yes |
| `ProjectService.remove` (`@livespec/projects`) | new | `remove(id: ProjectId): Async<Project, "project-not-found">` (the removed project); span `projects.remove` | yes |
| `watchAppEvents` (`lib/server/live/watch-events.ts`) | new | `watchAppEvents<T extends AppEventType>(bus: EventBus, types: readonly T[], concerns: (e: AppEventOf<T>) => boolean): (onSignal: () => void) => () => void`, next to the unchanged `watchEvents`, using the app-event `subscribe` overload | no |
| `EnvironmentProbe` (`features/environment/server/probe.ts`) | new | `interface EnvironmentProbe { gitVersion(): Promise<string \| null> }` | no |
| `EnvironmentReport` / `environmentReport` | new | `environmentReport(output: string \| null, platform: NodeJS.Platform): { git: { status: "ok"; version: string } \| { status: "missing"; command?: string } \| { status: "too-old"; version: string; command?: string } }` | no |
| `ConnectionsView` (`features/connections/server/connections-view.ts`) | new | `{ list(): Promise<{ version: number; connections: readonly ListedConnection[] }> /* reads version first, then the store */; accounts(): Promise<AccountList>; connect(ref: AccountRef): Async<{ connection: ListedConnection; checkFailure?: ForgeErrorCode }, ForgeErrorCode>; check(ref: AccountRef): Promise<{ list: { version: number; connections: readonly ListedConnection[] }; failure?: ForgeErrorCode }>; version(): number }`; `version` counts the `forge.connection-changed` events seen | no |
| `RepositorySearch` (`features/projects/server/repository-search.ts`) | new | `{ search(q: { connection: AccountRef; text: string }): Async<readonly ForgeRepository[], ForgeErrorCode>; invalidate(connection: AccountRef): void; invalidateAll(): void; find(connection: AccountRef, repo: { owner: string; name: string }): Async<ForgeRepository \| undefined, ForgeErrorCode> /* lists again on a cache miss */ }`; `SEARCH_LIMIT = 50`, `CACHE_MS = 300_000` | no |
| `permissionState` (`features/projects/server/permission-state.ts`) | new | `(r: ForgeRepository) => { selectable: boolean; missing: readonly ("push" \| "issues")[] }` | no |
| `CloneJobState` | new | `{ outcome: "running" \| "succeeded" \| "cancelled" \| { failed: string }; phase?: "counting" \| "receiving" \| "resolving"; percent?: number }` | no |
| `CloneJobStore` (`features/projects/server/clone-job-store.ts`) | new | `{ begin(id: ProjectId, done: Promise<void>): AbortSignal; update(id, p: { phase; percent }): void /* ignored after finish */; finish(id, outcome): void; cancel(id): void; state(id): CloneJobState \| undefined; watch(id, onChange: () => void): () => void; abortAll(): Promise<void> /* aborts running jobs and awaits them */; clear(): void }` | no |
| `cloneUrl` (`features/projects/server/clone-url.ts`) | new | `(c: Connection, repo: { owner: string; name: string }) => string` | no |
| `runCloneJob` (`features/projects/server/run-clone-job.ts`) | new | `(deps: { tokens: TokenSource; workspace: Pick<RepoWorkspace, "openProject">; projects: Pick<ProjectService, "remove">; store: CloneJobStore; logger: Logger }, project: Project, connection: Connection) => Promise<void>` | no |
| `subscribeCloneProgress` | new | `(bus: EventBus, store: CloneJobStore) => () => void` | no |
| `CloneJobs` (`features/projects/server/clone-jobs.ts`) | new | `{ start(p: Project, c: Connection): void; state(id: ProjectId): CloneJobState \| undefined; cancel(id: ProjectId): void; watch(id: ProjectId, onChange: () => void): () => void; reset(): Promise<void> /* abortAll + clear, dev fixture only */ }` | no |
| `AddProjectFailure` / `addProject` (`features/projects/server/add-project.ts`) | new | `type AddProjectFailure = { readonly issues: readonly { path: "connection" \| "repository" \| "model"; message: string }[] }`; `addProject(deps, input: AddProjectInput): Promise<Result<Project, AddProjectFailure>>`. `project-exists` → issue at `repository`; `invalid-settings` issues map `repo.*` → `repository`, `orchestratorModel` → `model`, `connection` → `connection`; any other code → issue at `repository` with its message | no |
| `addProjectSchema` | new | `object({ connection: string min 1, repository: string matching /^[^/]+\/[^/]+$/, model: string min 1 })` | no |
| `searchSchema` | new | `object({ connection: string min 1, text: string max 100 })` | no |
| `connectSchema` / `accountRefSchema` | new | `object({ account: string min 1 })` / `string min 1` | no |
| Remote functions | new | `environment.remote.ts`: `getEnvironment`; `connections.remote.ts`: `getConnections`, `getAccounts`, `connectAccount` (form), `checkConnection` (command), `connectionsVersion` (live); `projects.remote.ts`: `getProjects`, `getOrchestratorModels`, `searchRepositories`, `refreshRepositories` (command), `addProject` (form), `cloneProgress` (live), `cancelClone` (command) | no |
| Routes | new | `/` (replaces the greeting), `/connections`, `/projects/new`, `/projects/new/[id]` | yes |
| `AppAdapters` (`wire.ts`) | modified | adds `environment: EnvironmentProbe` and `forgeFactories?: { github: GithubForgeFactory; gitea: GiteaForgeFactory }` | no |
| `composeApp` deps (`compose.ts`) | modified | adds `forgeFactories?`, `git?: GitPort`, `environment?: EnvironmentProbe`, `modelRegistry?: ModelRegistry`, `wrapProjects?: (s: ProjectService) => ProjectService` (applied where `ProjectsToken` is bound in `wire.ts`) | no |
| `DevAdapters.adapters(env)` (`src/dev/dev-extensions.ts`) | modified | takes the process environment from the config loader (the repo invariant forbids `process.env` reads in app code) and returns also `forge?: (config, knownTokens) => ForgeAdapters`, `forgeFactories?`, `git?`, `environment?`, `modelRegistry?`, `wrapProjects?`; empty unless `LIVESPEC_DEV_FIXTURE=1` | no |
| Dev fixture commands (`fixture.remote.ts`) | new | `seedAccounts({ github: string[]; gitea: string[]; ghFails?: string })`, `seedConnection({ ref; scopes: string[]; checkFails?: ForgeErrorCode })`, `seedRepositories({ connection; repos: { name; push?; issues? }[] })`, `seedClone({ behaviour: "succeed" \| "fail:<code>" \| "pause-at:<n>" \| "existing" })`, `releaseClone()`, `seedOrchestratorModel({ modelId })`, `seedEnvironment({ gitVersion: string \| null })`, `seedProjects({ count })` (stores `acme/bulk-<n>` projects without cloning; Task 7), `fixtureCounters()` → `{ ghCalls, scopeChecks, tokenReads, projectLists }` (`projectLists` counts `ProjectService.list` calls through the `wrapProjects` override). After reset: no accounts, connections, repositories, projects or models; clone behaviour `succeed`; git `git version 2.45.1`; projects root `/home/u/ls_projects` | no |
| Dev fixture options for journeys (internal deviation, Task 8 review) | modified | Journeys seed only in `beforeEach`, so what changes "during" a scenario is scripted up front: `seedAccounts.dropAfterListings` (`gh` lists the accounts n times, then none: Connect fails); `seedRepositories.afterListing` (caches the listing, then creates these repositories behind the cache: Refresh); `seedClone.later` (behaviour of every clone after the first: Retry after a failure) and `hold-at:<percent>:<ms>` (reports, holds, then releases itself: Progress is shown without a mid-test `releaseClone`); `seedProjects({ count?, repositories?: { name; connection }[] })` (named projects without cloning, replacing setup through the UI). Scope fixed / Check fails reuse `seedConnection` twice (stored report, then new scopes or `checkFails`). `seedClone`'s `later` replaces the name `then`, which lint forbids on objects | no |
| Journey seed helpers (`tests/journeys/support/seed.ts`) | new | one helper per seed command above, each passing one argument | no |

---

## Task 1: Contracts — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

**Files:** `packages/contracts/src/ports/forge/{port.ts,fake.ts,fake.test.ts}`, `packages/contracts/src/testing/forge.ts`, `packages/contracts/src/events/{catalog.ts,catalog.test.ts}`, `packages/usage/src/store/facts-projector.ts`, plus any exhaustive switch the typecheck names.

**Interfaces:** Produces `ForgeRepository.permissions`, `project.removed` and `addRepository` (Contracts).

- [ ] **Step 1:** Failing tests:
  - `fake.test.ts` "Fake reports a read-only repository": `addRepository` with `permissions: { push: false, issues: false }` lists both false; without it, both true.
  - `catalog.test.ts`: there are 42 types, and the sample `"project.removed": { repo: { host: "h", owner: "o", name: "n" } }` is accepted.
- [ ] **Step 2:** Run `bun test packages/contracts`. Expected: FAIL.
- [ ] **Step 3:** Add the type, the fake default and the domain catalog entry. In `describeForgeContract`'s reachable-repositories test, add `expect(found.permissions).toEqual({ push: true, issues: true })`.
- [ ] **Step 4:** Run `bun run typecheck && bun test`. Expected: PASS. Add `case "project.removed":` beside `project.added` wherever the typecheck asks, and add `permissions` to every literal `ForgeRepository` it names (adapters' tests, fakes, fixtures).
- [ ] **Step 5:** Commit `feat(contracts): repository permissions and project.removed event`.

## Task 2: Forge adapters — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** `packages/forge/src/github/mapping.ts`, `packages/forge/src/gitea/mapping.ts`, `packages/forge/src/github/forge.test.ts`, `packages/forge/src/gitea/forge-issues.test.ts`.

**Interfaces:** Consumes `ForgeRepository.permissions`.

- [ ] **Step 1:** Failing tests named after the scenarios.
  - GitHub "Permissions are mapped":
    - `acme/api {push:true,triage:true}` → `{push:true,issues:true}`;
    - `acme/docs {push:false,triage:true}` → `{push:false,issues:true}`;
    - `acme/site {push:false,triage:false,pull:true}` → both false.
  - GitHub "Missing permissions object" → both false.
  - Gitea "Permissions are mapped":
    - `acme/api has_issues:true {push:true}` → both true;
    - `acme/wiki has_issues:false {push:true}` → `{push:true,issues:false}`;
    - `acme/site has_issues:true {push:false,admin:false}` → both false.
  - Gitea "Missing permissions object" → both false.
  - Update the existing `repoJson` expectations to include `permissions`.
- [ ] **Step 2:** Run `bun test packages/forge`. Expected: FAIL.
- [ ] **Step 3:** Add the optional `permissions` (and `has_issues` for Gitea) to `GhRepoSchema` and `GtRepoSchema`, and map them in `toRepository`. The cassettes already carry these fields and are not edited.
- [ ] **Step 4:** Run `bun test packages/forge`. Expected: PASS, including both contract replays.
- [ ] **Step 5:** Commit `feat(forge): map repository permissions from /user/repos`.

## Task 3: ProjectService.remove — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** `packages/projects/src/server/{ports.ts,project-service.ts}`, `packages/projects/src/store/project-repository.ts`, the in-memory repository in `packages/projects/src/fakes/`, `packages/projects/src/testing/repository-contract.ts`, `packages/projects/src/domain/project.ts`, and the service test file.

**Interfaces:** Produces `ProjectRepository.remove` and `ProjectService.remove`.

- [ ] **Step 1:** Failing contract case in `repository-contract.ts`, run against both repositories: "remove deletes the project and its history". After removal, `get` is undefined and `history` is `[]`; `remove` returns true the first time and false the second.
- [ ] **Step 2:** Failing service tests:
  - "Removed project is gone": the list is empty, `get` returns `project-not-found`, history is empty, and one `project.removed` with repo `github.com/acme/api` is published;
  - "Repository can be added again after removal": the new add gets a new id;
  - "Unknown project": `project-not-found` and no event;
  - "Removal is traced": span `projects.remove` with `project.id`;
  - "Removal leaves the clone folder alone": a temp dir with a file stays.
- [ ] **Step 3:** Run `bun test packages/projects`. Expected: FAIL.
- [ ] **Step 4:** Implement in both repositories (SQLite deletes the history first, then the project). The service runs in `transact` with `uow.recordEvent`, `publishAfterCommit` and `traced`, as `add` does.
- [ ] **Step 5:** Run `bun test packages/projects`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(projects): remove a project`.

## Task 4: Server services and composition — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8
**Difficulty:** Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Create:
  - `apps/web/src/lib/features/environment/server/{probe.ts,bun-probe.ts,environment.ts}`
  - `apps/web/src/lib/features/connections/server/connections-view.ts`
  - `apps/web/src/lib/features/projects/server/{repository-search.ts,permission-state.ts,clone-job-store.ts,clone-url.ts,run-clone-job.ts,clone-progress.ts,clone-jobs.ts,add-project.ts}`
  - `tests/web/environment/environment.test.ts`
  - `tests/web/connections/connections-view.test.ts`
  - `tests/web/projects/{repository-search.test.ts,permission-state.test.ts,clone-job-store.test.ts,clone-url.test.ts,run-clone-job.test.ts,add-project.test.ts,clone-http.test.ts}`
  - `tests/web/live/watch-events.test.ts` (or extend the existing one)
- Modify: `apps/web/src/lib/server/live/watch-events.ts`, `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts}`, `tests/web/composition/compose.test.ts` (or a new wiring test).

**Interfaces:** Produces every server contract in the table above, plus the tokens `EnvironmentProbeToken`, `ConnectionsViewToken`, `RepositorySearchToken` and `CloneJobsToken`.

- [ ] **Step 1:** Environment. Write the tests first:
  - `environmentReport("git version 2.45.1", "darwin")` → ok `2.45.1`;
  - `(null, "darwin")` → missing with `brew install git`;
  - `(null, "linux")` → `sudo apt-get install git`;
  - `(null, "win32")` → missing with no command;
  - `("git version 2.25.1", "darwin")` → too-old `2.25.1` with `brew upgrade git`;
  - "No agent probes": a recording probe saw only `gitVersion`.
  Then implement it, and the Bun probe (`Bun.spawn(["git","--version"])`, `null` on spawn error).
- [ ] **Step 2:** `watchAppEvents`. Write the test first: it signals on `forge.connection-changed`, stops after unsubscribe, and `watchEvents` is unchanged. Then implement it next to `watchEvents`.
- [ ] **Step 3:** `ConnectionsView`, tested on `fakeForgeAdapters()`, `InMemoryConnectionRepository` and a fake bus:
  - "Connected accounts are not offered";
  - `gh` failure kept in `accounts()`;
  - `connect` returns a report;
  - `connect` with a check failure returns the connection plus `checkFailure`;
  - `connect` with an unknown ref returns `not-found` and stores nothing;
  - `check` failure keeps the previous report;
  - `version` increments per `forge.connection-changed`, and `list().version` equals it;
  - an event published while the store read is pending leaves `list().version` at the older value (version read first).
  Then implement.
- [ ] **Step 4:** `RepositorySearch` and `permissionState`, tested with `InMemoryForge` behind a factory double and a fake clock:
  - "Search narrows the list";
  - "Typing does not list again" (a spy counts one listing);
  - `invalidate` followed by a search lists again ("Refresh lists again" at the service level);
  - 51 matches return 50;
  - "text is matched literally";
  - "token failure is reported";
  - `find` returns the cached repository with its default branch, and lists again on a cache miss (expired TTL);
  - `invalidateAll` drops every connection's listing;
  - `permissionState` for push or issues missing.
  Then implement.
- [ ] **Step 5:** Clone units:
  - **`clone-job-store.test.ts`**: begin, update, finish, watch notify; "cancel after finish changes nothing"; cancel for an unknown id is a no-op; cancel while running aborts the signal; `update` after `finish` is ignored; `abortAll` aborts running jobs and resolves after their `done` promises; `clear` empties the store.
  - **`clone-url.test.ts`**: GitHub gives `https://github.com/acme/api.git`; Gitea with base URL `https://git.example:3000` gives `https://git.example:3000/acme/api.git`.
  - **`run-clone-job.test.ts`**, with a `RepoWorkspace` over `InMemoryGit`, a fake bus, clock and ids, and a recording logger:
    - success ends `succeeded`;
    - "Reuse ends without events";
    - `unauthorized`: the project is removed before `finish` (asserted inside `watch`), and the outcome is `{failed:"unauthorized"}`;
    - "token failure removes the project";
    - cancel during a paused clone (test double: a `GitPort` wrapper that waits on abort) gives `cancelled`, the project removed and no directory;
    - "Removal failure is logged" (`remove` throws: the outcome is still the clone's, with one `error` record).
  - **`subscribeCloneProgress`**: a `project.clone-progress` for the project updates the store, and one for another project does not.
  Then implement the units and the `CloneJobs` facade.
- [ ] **Step 6:** `addProject`, tests first:
  - valid input adds the project with the branch from `find` and starts a job;
  - "second add while cloning is refused": `project-exists` at `repository`, no second job;
  - a model not in the pool gives an issue at `model`;
  - an invalid repository gives an issue at `repository`;
  - an `invalid-settings` issue at `orchestratorModel` maps to `model`;
  - a repository not reachable by the connection gives an issue at `repository`.
  Then implement.
- [ ] **Step 7:** Composition:
  - In `tokens.ts`, add the four tokens.
  - In `wire.ts`, bind the app-scope singletons, use `a.forgeFactories ?? real` for the two factory tokens, and pass `bus`, `clock` and `ids` to `new RepoWorkspace`.
  - In `compose.ts`, accept the new overrides, defaulting `environment` to the Bun probe.
  - Wiring test "Clone publishes progress": compose with an `InMemoryGit` remote and a fixture factory, start `CloneJobs`, and expect `project.clone-progress` and `project.clone-finished` with the project id.
- [ ] **Step 8:** `clone-http.test.ts` ("Token stays on the server", server side):
  - Start the server with `startGitServer` from `packages/repo-git/test/support/http-git-server.ts` (relative import, as tests across packages do), token `tok-123`.
  - Use a Gitea connection with base URL `http://127.0.0.1:<port>` and `new RepoWorkspace({ git: new GitCli(), schemes: ["http:"], bus, clock, ids, logger })`.
  - Expect the clone under `<root>/acme/app`, `remote.origin.url` equal to the server URL, and no log record or event containing `tok-123`.
- [ ] **Step 9:** Run `bun test tests/web packages && bun run typecheck`. Expected: PASS.
- [ ] **Step 10:** Commit `feat(web): environment, connections, repository search and clone job services`.

## Task 5: Switchable dev fixtures — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create:
  - `apps/web/src/lib/features/dev-fixture/server/{forge-fixture.ts,git-fixture.ts,environment-fixture.ts,models-fixture.ts,fixture-reset.ts}`
  - `tests/web/dev-fixture/{git-fixture.test.ts,forge-fixture.test.ts}`
- Modify:
  - `apps/web/src/lib/features/dev-fixture/{server/handles.ts,remote/fixture.remote.ts}`
  - `apps/web/src/dev/{dev-extensions.ts,adapters.server.ts,adapters-none.server.ts}`
  - `apps/web/src/hooks.server.ts`
  - `e2e.config.ts`, `playwright.config.ts`
  - `tests/e2e/support/fixture.ts`, `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`
  - `tests/repo/journeys.test.ts` (the CI flag assertion, if affected)
  - the existing build or binary check

**Interfaces:** Consumes the `composeApp` overrides. Produces the fixture commands and seed helpers (Contracts).

- [ ] **Step 1:** Tests first for the git fixture:
  - `pause-at:40` reports up to 40 and waits; `release` completes at 100;
  - abort while paused ends `failed` with `details.cancelled`;
  - `fail:unauthorized`;
  - `existing` pre-creates a clone with the same origin.
  For the forge fixture:
  - the wrappers delegate to the inner fake;
  - reset swaps it;
  - the factories return the seeded `InMemoryForge` per connection ref.
  Then implement.
- [ ] **Step 2:** `adapters.server.ts` returns the fixture adapters only when `process.env.LIVESPEC_DEV_FIXTURE === "1"`, and `{ dialogItemSources, attention }` as today otherwise. `hooks.server.ts` passes `forge`, `forgeFactories`, `git`, `environment` and `modelRegistry` to `composeApp`. Set `env: { LIVESPEC_DEV_FIXTURE: "1" }` on the `e2e.config.ts` target's `app.command` (the e2e runner supports `app.command.env`) and in the Playwright `webServer.env`. With `reuseExisting: true`, a dev server already on port 4410 without the flag would be used, so `seedAccounts` fails with a clear "fixtures off" error when the flag is missing. Test both modes in `tests/web/dev-fixture/`.
- [ ] **Step 3:** Fixture commands, each with a Valibot schema, per Contracts. `resetFixture` also:
  - swaps the inner fakes;
  - removes all projects through `ProjectService.remove`;
  - removes orchestrator models through `removeOrchestratorModel`;
  - deletes the stored connections through `StoreToken` (dev-only, in `fixture-reset.ts`);
  - sets the app settings `projectsRoot` to `/home/u/ls_projects` (the in-memory git needs no real folder);
  - before swapping the fakes: releases any paused clone, runs `CloneJobs.reset()` (aborts and awaits running jobs, clears the store) and `RepositorySearch.invalidateAll()`.
  `seedRepositories` also calls `invalidate(ref)`. `seedConnection` with `checkFails` makes the scope check of that connection fail with the code. The fixture's `wrapProjects` override counts `ProjectService.list` calls for `projectLists`. The defaults after reset are those of the Contracts table.
  `fixtureCounters` returns `{ ghCalls, scopeChecks, tokenReads, projectLists }` from the wrappers.
- [ ] **Step 4:** Helpers:
  - In `tests/e2e/support/fixture.ts`, add one helper per command.
  - In `tests/journeys/support/seed.ts`, make `callFixture(browser, fn, arg)` pass one argument and accept JSON results, add one helper per seed command, and add the names to `SEED_ALLOWED`.
  Run `bun test tests/repo`. Expected: PASS.
- [ ] **Step 5:** "Production build has no fixtures": in the existing build check, assert that `build/` contains no `seedAccounts`, and that the composed app without the flag binds the real factories.
- [ ] **Step 6:** Run `bun test tests/web tests/repo && bun run typecheck`. Expected: PASS.
- [ ] **Step 7:** Commit `test(web): switchable dev fixtures for forge, git and environment`.

## Task 6: Connections and environment UI — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5

**Files:**
- Create:
  - `apps/web/src/lib/features/environment/{remote/environment.remote.ts,components/EnvironmentStatus.svelte,index.ts}`
  - `apps/web/src/lib/features/connections/{remote/connections.remote.ts,schemas/connect.schema.ts,schemas/account-ref.schema.ts,hooks/use-connections.svelte.ts,components/ConnectionsList.svelte,components/ConnectionRow.svelte,components/ScopeFix.svelte,components/ConnectDialog.svelte,index.ts}`
  - `apps/web/src/routes/connections/+page.svelte`
  - `tests/e2e/connections.e2e.ts`

**Interfaces:** Consumes `ConnectionsView`, `environmentReport` and `watchEvents`.

- [ ] **Step 1:** Remote functions:
  - `getConnections = query(() => view.list())`;
  - `getAccounts = query(() => view.accounts())`;
  - `connectAccount = form(connectSchema, …)`: an error becomes `invalid(issue.account(code))`; success runs `void getConnections().refresh(); void getAccounts().refresh()`;
  - `checkConnection = command(accountRefSchema, …)`: `getConnections().set(r.list)` and return `{ failure }`;
  - `connectionsVersion = query.live(...)`, built like `waitingForYou`, yielding `view.version()` on each `watchAppEvents(bus, ["forge.connection-changed"], () => true)` signal;
  - `getEnvironment = query(...)`.
- [ ] **Step 2:** Components:
  - `ConnectionRow` shows forge, host, user or login, status, check time and "Not checked".
  - `ScopeFix` renders the `command` fix as a copyable `<code>`. It renders the `new-token` fix as the settings link, the scopes and the `tea login delete <login>` / `tea login add --token …` steps.
  - Check again shows a failure inline.
  - `ConnectDialog` lists accounts grouped by forge with the source failures.
  - `use-connections` refreshes only when the live version is greater than `getConnections().current.version`.
- [ ] **Step 3:** Playwright tests:
  - "Listing makes no forge call": 1 vs 5 seeded connections; equal remote request counts and `fixtureCounters()` unchanged for gh, scope and token;
  - "Another tab checks again";
  - "Check again sets the list": one `checkConnection` request and no `getConnections` request in the following 2 s;
  - no response body contains the seeded token.
- [ ] **Step 4:** Run `bun run test:e2e -- connections && bun run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): connections screen`.

## Task 7: Project list, first run and Add project UI — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 4, Task 5, Task 6

**Files:**
- Create:
  - `apps/web/src/lib/features/projects/{remote/projects.remote.ts,schemas/add-project.schema.ts,schemas/search.schema.ts,schemas/project-id.schema.ts,hooks/use-repository-search.svelte.ts,hooks/use-clone-progress.svelte.ts,components/ProjectList.svelte,components/FirstRunSteps.svelte,components/AddProjectForm.svelte,components/RepositoryResults.svelte,components/CloneProgress.svelte,index.ts}`
  - `apps/web/src/routes/projects/new/+page.svelte`, `apps/web/src/routes/projects/new/[id]/+page.svelte`
  - `tests/e2e/projects.e2e.ts`
- Modify:
  - `apps/web/src/routes/+page.svelte`, `apps/web/src/lib/index.ts` (drop the `greeting` re-export)
  - `tests/web/executable.test.ts`, `tests/repo/remote-call-hash.test.ts` (recompute the kit hash for `features/projects/remote/projects.remote.ts` with its `kitHash` helper), `tests/web/telemetry/remote-trace.test.ts`
- Delete: `apps/web/src/routes/greeting.remote.ts`, `apps/web/src/lib/greeting.ts`

**Interfaces:** Consumes `CloneJobs`, `RepositorySearch`, `permissionState`, `addProject`, and `getConnections`, `use-connections` and `getEnvironment` from Task 6.

- [ ] **Step 1:** Remote functions:
  - `getProjects = query(() => projects.list())`, mapped to `{ id, repo, connection, clonePath }`;
  - `getOrchestratorModels = query(...)`;
  - `searchRepositories = query(searchSchema, …)`, mapping each result with `permissionState`;
  - `refreshRepositories = command(accountRefSchema, …)`, calling `search.invalidate(ref)` (the hook then calls `.refresh()` on its search query);
  - `addProject = form(addProjectSchema, …)`: issues become `invalid(issue[path](message))`; success runs `void getProjects().refresh()` and `redirect(303, \`/projects/new/${id}\`)`;
  - `cloneProgress = query.live(projectIdSchema, …)` from `appScope()`, yielding `jobs.state(id) ?? null` on each `watch` signal;
  - `cancelClone = command(projectIdSchema, …)`.
- [ ] **Step 2:** In `/`:
  - With projects, show `ProjectList` (repository, connection, clone path, link). Otherwise show `FirstRunSteps`: Environment (with its command), Connections (live, with a link to `/connections`) and an Add project link disabled unless both are ok.
  - The header links to Add project and Connections.
  - Repoint the three greeting tests to `projects.remote.ts` / `getProjects`, and make `executable.test.ts` expect the first-run text. Then delete the greeting files.
- [ ] **Step 3:** In `/projects/new`:
  - A connection select and a search input with 250 ms debounce and a Refresh button.
  - Results: rows that cannot be selected show "Missing push access" or "Missing issue access".
  - A model select, or the notice "No orchestrator model" with a link to `/settings/pools`.
  - Field issues from the form.
- [ ] **Step 4:** In `/projects/new/[id]`:
  - Phase and percent, with Cancel while running.
  - Ready, with a link to `/projects/<id>`, and "Initialise specs", disabled, with the note "Available once spec init ships".
  - A failed outcome shows its code and a link to `/projects/new`; a cancelled outcome is shown too.
  - `null` shows "No clone in progress" with a link to `/`.
- [ ] **Step 5:** Playwright tests:
  - "Project list requests stay constant": 1 vs 20 seeded projects; equal remote requests and a `projectLists` counter of 1 per render;
  - the no-job page;
  - during an add with a seeded token, no response or stream body contains it.
- [ ] **Step 6:** Run `bun run test:e2e -- projects && bun test tests/web tests/repo && bun run typecheck`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(web): project list, first run and add project`.

## Task 8: User journeys — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6, Task 7

**Files:** `tests/repo/journeys.test.ts`, `tests/repo/journeys-check.ts`, `tests/journeys/connections-projects.journey.ts`, `.e2e/cache/*.json`, `openspec/specs/*` (through `/opsx-sync`).

**Interfaces:** Consumes the seed helpers.

- [ ] **Step 1:** Write a failing checker test with two specs that share a `Requirement / Scenario` pair: the checker reports it. Then read every `openspec/specs/*/spec.md`, key the pairs per spec, and report duplicates across specs. Run `/opsx-sync ui-connections-projects`, then `bun test tests/repo`. Expected: PASS.
- [ ] **Step 2:** Write one journey per matrix row (26). Each `beforeEach` runs `app.open("/")` and `resetFixture`, then the seeds that scenario needs. Each test uses only `agent.act` for actions and `expect` for checks. Titles are exactly `<Requirement> / <Scenario>`. For "Project is added and cloned", seed the projects root through app settings as `/home/u/ls_projects` (the fixture reset sets it) and expect that clone path in the list.
- [ ] **Step 3:** Record with `bun run test:journeys` (`E2E_MODEL_*` set in the shell). Expected: 26 new journeys pass and write cache entries; the existing journeys still pass.
- [ ] **Step 4:** Run `bun run test:journeys:replay && bun run check`. Expected: PASS.
- [ ] **Step 5:** Commit `test(journeys): connections and projects journeys with recorded cache`.

---

## Scenario → test

**domain-contracts**
- Domain event catalog / the nine existing scenarios → `packages/contracts/src/events/catalog.test.ts` (the count becomes 42)
- Domain event catalog / Project removed event → `catalog.test.ts` "project.removed sample"
- ForgePort repository permissions / Fixture repository is writable → `describeForgeContract` (fake and both adapter replays)
- ForgePort repository permissions / Fake reports a read-only repository → `ports/forge/fake.test.ts`

**forge-github, forge-gitea**
- Repositories span pages; Repository list is capped → existing adapter tests
- Permissions are mapped; Missing permissions object → `github/forge.test.ts`, `gitea/forge-issues.test.ts` (Task 2)

**project-settings**
- Removing a project / Removed project is gone, Repository can be added again after removal, Unknown project, Removal is traced, Removal leaves the clone folder alone → projects service and repository contract tests (Task 3)
- Traced commands / Mode change is traced, Refusal is visible on the span → existing service tests

**ui-connections-projects** (J = journey in `tests/journeys/connections-projects.journey.ts`)
- Project list / Projects are listed, Opening a project → J
- First-run steps / Fresh install, Ready to add → J
- Environment check / No agent probes → `tests/web/environment/environment.test.ts`
- Environment fix commands / Git missing → J; Git too old → `environment.test.ts`
- Connections screen / Missing scope shows the fix command, Gitea missing scope shows the token steps → J
- Connections screen / Listing makes no forge call → `tests/e2e/connections.e2e.ts`
- Connect an account / Connect a GitHub account, gh unavailable, Connect fails → J
- Connect an account / Connected accounts are not offered → `tests/web/connections/connections-view.test.ts`
- Check again / Scope fixed and checked again, Check fails → J
- Connections follow changes live / Another tab checks again → `tests/e2e/connections.e2e.ts`
- Repository search / Search narrows the list, Refresh lists again → J
- Repository search / Typing does not list again → `tests/web/projects/repository-search.test.ts`
- Repository permission in search results / Read-only repository cannot be picked → J
- Add a project / Project is added and cloned, Repository already added → J
- Add project routes / New is not a project id → J
- Empty orchestrator pool / No orchestrator model → J
- Clone credentials / Token stays on the server → `tests/web/projects/clone-http.test.ts`, plus the body assertions in `connections.e2e.ts` and `projects.e2e.ts`
- Clone events are published / Clone publishes progress → wiring test in `tests/web/composition/`
- Clone jobs / Reuse ends without events → `run-clone-job.test.ts`
- Clone progress and Cancel / Progress is shown, Cancel a running clone, Reload during a clone → J
- Clone progress and Cancel / Cancel after the end → `clone-job-store.test.ts`
- Failed or cancelled clone removes the project / Wrong token, Retry after a failure, Existing clone is reused → J
- Failed or cancelled clone removes the project / Removal failure is logged → `run-clone-job.test.ts`
- Initialise specs offer / Offer after the first clone → J
- Remote functions for connections and projects / Project list requests stay constant → `tests/e2e/projects.e2e.ts`
- Mutations and live queries / Check again sets the list → `tests/e2e/connections.e2e.ts`
- Journeys run on fakes / Production build has no fixtures → build check (Task 5)
