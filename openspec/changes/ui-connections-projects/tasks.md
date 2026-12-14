## 1. Contracts: repository permissions and project.removed

Blocked by: none

- [x] 1.1 Add `permissions: { push: boolean; issues: boolean }` to `ForgeRepository` (`packages/contracts/src/ports/forge/port.ts`); `InMemoryForge.addRepository` accepts optional permissions defaulting to both `true` (`ports/forge/fake.ts`), with tests
- [x] 1.2 Extend `describeForgeContract` (`packages/contracts/src/testing/forge.ts`) so the fixture repository lists both permissions `true`
- [x] 1.3 Update every literal `ForgeRepository` the typecheck names with `permissions`
- [x] 1.4 Add the domain event `project.removed { repo }` to the event catalog (`packages/contracts/src/events/catalog.ts`, not the app catalog) and its tests (42 types, payload, sample); handle it in every exhaustive switch (`packages/usage/src/store/facts-projector.ts` and any other the typecheck names)

## 2. Forge adapters: permissions from /user/repos

Blocked by: 1

- [x] 2.1 GitHub: map `permissions.push` and `push || triage` into `permissions` (`packages/forge/src/github/mapping.ts`), absent object → both false; new tests and updated `repoJson` expectations in `github/forge.test.ts`
- [x] 2.2 Gitea: map `permissions.push` and `has_issues && (push || admin)` (`packages/forge/src/gitea/mapping.ts`), absent object → both false; tests in `gitea/forge-issues.test.ts`
- [x] 2.3 Contract suite replays still pass for both adapters on the existing cassettes (`bun test packages/forge`)

## 3. ProjectService.remove

Blocked by: 1

- [x] 3.1 Add `remove(id)` to `ProjectRepository` (`packages/projects/src/server/ports.ts`), the SQLite repository (`store/project-repository.ts`, history rows before the project row) and the in-memory repository (`fakes/`), with a case in the shared contract `src/testing/repository-contract.ts`
- [x] 3.2 Add `ProjectService.remove(id)` (`server/project-service.ts`): one transaction, `project.removed` recorded and published after commit, `project-not-found` for unknown ids, span `projects.remove`; tests for every `Removing a project` and `Traced commands` scenario

## 4. Server services and composition

Blocked by: 1, 3

- [x] 4.1 `environment` server: `EnvironmentProbe` port, Bun adapter, pure `environmentReport(output, platform)` (ok, missing, too-old; `brew` on darwin, `apt-get` on linux, no command elsewhere); tests in `tests/web/environment/`
- [x] 4.2 `connections` server: `ConnectionsView` (`list` with the event version, `accounts`, `connect` that keeps the connection when only the check fails, `check`); tests in `tests/web/connections/` on `@livespec/forge/testing` fakes
- [x] 4.3 `projects` server: `RepositorySearch` (forge through the factories, literal case-insensitive match, 50 max, 5-minute `Clock` cache, `invalidate(connection)`), pure `permissionState(repo)`, default-branch lookup from the cache; tests in `tests/web/projects/`
- [x] 4.4 `projects` server clone units: `CloneJobStore`, `cloneUrl`, `runCloneJob`, `subscribeCloneProgress`, `CloneJobs` facade; tests with `InMemoryGit`, a pausing git test double, fake bus, clock and logger
- [x] 4.5 `projects` server: `addProject(deps, input)` (model must be in the orchestrator pool, branch from the cached listing, issue path mapping to `connection`, `repository`, `model`, start the job); tests
- [x] 4.6 Live helper: add `watchAppEvents` next to `watchEvents` (`lib/server/live/watch-events.ts`), test in `tests/web/live/`
- [x] 4.7 Composition: tokens and app-scope bindings for the probe, `ConnectionsView`, `RepositorySearch` and `CloneJobs`; `RepoWorkspace` built with `bus`, `clock`, `ids`; `AppAdapters` gains `environment` and `forgeFactories?`; `composeApp` gains `forgeFactories?`, `git?`, `environment?`, `modelRegistry?`; wiring test `Clone publishes progress` in `tests/web/composition/`
- [x] 4.8 Integration test in `tests/web/projects/`: `runCloneJob` with a Gitea connection whose base URL is the local authenticated `http:` git server and a `RepoWorkspace` built with `schemes: ["http:"]` clones into `<root>/<owner>/<name>`; `remote.origin.url` equals the server URL without credentials; no log record or event contains the token

## 5. Switchable dev fixtures

Blocked by: 4

- [ ] 5.1 Fixture adapters under `features/dev-fixture/server/`: delegating wrappers for `GhCli`, `TeaLogins`, `GithubScopes`, `GiteaProbe`, the forge factories (`InMemoryForge` per connection), `GitPort` (behaviours `succeed`, `fail:<code>`, `pause-at:<n>` with release or abort, `existing`), `EnvironmentProbe` and `ModelRegistry`; unit tests in `tests/web/dev-fixture/`
- [ ] 5.2 `#dev-adapters` returns them only when `LIVESPEC_DEV_FIXTURE=1`, else nothing (real adapters); `hooks.server.ts` passes them to `composeApp`; set the flag in `e2e.config.ts` (app env) and the Playwright `webServer.env`; test both modes
- [ ] 5.3 Fixture commands in `features/dev-fixture/remote/fixture.remote.ts`: `seedAccounts`, `seedConnection`, `seedRepositories`, `seedClone`, `seedOrchestratorModel`, `seedEnvironment`, `releaseClone`, call counters for `gh`, scope checks, token reads and project lists; `resetFixture` first releases paused clones, aborts and awaits clone jobs and drops cached repository listings, then swaps the inner fakes, removes projects, connections and orchestrator models, and sets the projects root to `/home/u/ls_projects`; `seedConnection` can make the scope check fail; the `wrapProjects` override counts `ProjectService.list` calls for `projectLists`
- [ ] 5.4 Playwright support helpers for the new commands (`tests/e2e/support/fixture.ts`); journey seed helpers with one argument in `tests/journeys/support/seed.ts`, allowed in `tests/repo/journeys-check.ts` (`SEED_ALLOWED`)
- [ ] 5.5 Production build check `Production build has no fixtures`: no fixture command name in the build output and the real adapters bound

## 6. Connections and environment UI

Blocked by: 4, 5

- [ ] 6.1 Remote functions `features/environment/remote/environment.remote.ts` (`getEnvironment`) and `features/connections/remote/connections.remote.ts` (`getConnections` with version, `getAccounts`, `connectAccount` form, `checkConnection` command with `.set`, `connectionsVersion` live); schemas in `schemas/`
- [ ] 6.2 Hooks and components: connections list (report, missing scopes, fix command or token steps, "Not checked", Check again with inline failure), Connect dialog grouped by forge with discovery failures, `use-connections` refreshing only on a newer version
- [ ] 6.3 Route `/connections`; Playwright `tests/e2e/connections.e2e.ts`: `Listing makes no forge call` (1 vs 5), `Another tab checks again`, `Check again sets the list`, and no response body containing the seeded token

## 7. Project list, first run and Add project UI

Blocked by: 4, 5, 6

- [ ] 7.1 Remote functions `features/projects/remote/projects.remote.ts` (`getProjects`, `getOrchestratorModels`, `searchRepositories`, `refreshRepositories`, `addProject` form with preflight schema, `cloneProgress` live, `cancelClone`); schemas in `schemas/`
- [ ] 7.2 Route `/`: project list or first-run steps (live connections, environment); replace the greeting placeholder, drop its re-export from `lib/index.ts`, and repoint `tests/web/executable.test.ts`, `tests/repo/remote-call-hash.test.ts` and `tests/web/telemetry/remote-trace.test.ts` to `projects.remote.ts` before deleting `routes/greeting.remote.ts` and `lib/greeting.ts`
- [ ] 7.3 Route `/projects/new`: connection select, debounced search with Refresh, permission state per result, model select with the empty-pool notice, field issues
- [ ] 7.4 Route `/projects/new/[id]`: live progress, Cancel, outcomes (ready, failed code, cancelled, no job), disabled Initialise specs with its note
- [ ] 7.5 Playwright `tests/e2e/projects.e2e.ts`: `Project list requests stay constant` (1 vs 20), the no-job page, and no response or stream body containing the seeded token during an add

## 8. User journeys

Blocked by: 5, 6, 7

- [ ] 8.1 Widen the journey checker to every living spec under `openspec/specs/` with pairs keyed per spec and a duplicate check (`tests/repo/journeys.test.ts`, `journeys-check.ts`); run `/opsx-sync ui-connections-projects` so the living spec exists
- [ ] 8.2 One journey per scenario of the matrix below in `tests/journeys/connections-projects.journey.ts`, each starting with `resetFixture` and its seeds; record with `bun run test:journeys`; commit `.e2e/cache/`
- [ ] 8.3 `bun run test:journeys:replay` and `bun run check` pass

### Scenario ↔ journey matrix

Journeys (`tests/journeys/connections-projects.journey.ts`, titled `<Requirement> / <Scenario>`), 26 in total:

| Requirement | Scenario |
|---|---|
| Project list | Projects are listed; Opening a project |
| First-run steps | Fresh install; Ready to add |
| Environment fix commands | Git missing |
| Connections screen | Missing scope shows the fix command; Gitea missing scope shows the token steps |
| Connect an account | Connect a GitHub account; gh unavailable; Connect fails |
| Check again | Scope fixed and checked again; Check fails |
| Repository search | Search narrows the list; Refresh lists again |
| Repository permission in search results | Read-only repository cannot be picked |
| Add a project | Project is added and cloned; Repository already added |
| Add project routes | New is not a project id |
| Empty orchestrator pool | No orchestrator model |
| Clone progress and Cancel | Progress is shown; Cancel a running clone; Reload during a clone |
| Failed or cancelled clone removes the project | Wrong token; Retry after a failure; Existing clone is reused |
| Initialise specs offer | Offer after the first clone |

The remaining scenarios have no user actor and are covered by `bun test` or Playwright, as `plan.md` lists.
