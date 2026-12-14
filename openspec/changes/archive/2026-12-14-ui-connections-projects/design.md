## Context

All the services exist and are bound in the composition root (`apps/web/src/lib/server/composition/wire.ts`): `AccountDirectory`, `ForgeConnections`, `ScopeCheck`, `TokenSource`, the GitHub and Gitea forge factories, `ProjectService`, `AppSettingsService`, `ModelPools` and `RepoWorkspace`. The web app has the shell and dialog features, the live helpers (`lib/server/live/watch-events.ts`, `signal-stream.ts`, `live-value.ts`) and the dev fixture used by journeys (`features/dev-fixture`, `#dev-adapters`).

Gaps found on `main`:
- `RepoWorkspace` is built without `bus`, `clock` and `ids` (`wire.ts`), so it publishes no clone event today.
- `ProjectService` has no removal; `ForgeRepository` has no permissions; `ForgePort` has no repository search.
- `/` renders the greeting placeholder (`routes/+page.svelte`).

## Goals / Non-Goals

**Goals:**
- The screens and remote functions listed in the proposal, following `30-platform.md` §1b.
- Journeys that run without a real `gh`, forge or network.

**Non-Goals:**
- Delete project UI (#169), Init specs action (#48), agent checks (`ui-settings-pools`), project settings page (`ui-settings-library`).
- A forge-side repository search API.

## Decisions

**Feature layout.** Three features under `apps/web/src/lib/features/`, each with `remote/`, `schemas/`, `server/`, `hooks/` and `components/`. Tests live in `tests/web/<feature>/`, as for the existing features.
- `environment`: the `getEnvironment` query. `server/environment.ts` is a pure `environmentReport(output, platform)`. `EnvironmentProbe` runs `git --version` (Bun adapter; fake for tests). The minimum is git 2.32, the minimum of `@livespec/repo-git`.
- `connections`: `getConnections`, `getAccounts`, `connectAccount` (form), `checkConnection` (command) and `connectionsVersion` (`query.live`).
- `projects`: `getProjects`, `getOrchestratorModels`, `searchRepositories`, `refreshRepositories` (command), `addProject` (form), `cloneProgress` (`query.live`) and `cancelClone` (command).
Alternative: one `first-run` feature. Rejected because connections and projects are reused by later settings screens.

**Add, then clone in an app-lifetime job.** `addProject` validates the form, calls `ProjectService.add`, starts a clone job, and redirects to `/projects/new/<projectId>`. Add project itself is at `/projects/new`; the static `new` segment wins over `[project]`. The job is split into small units:
- **`CloneJobStore`**: per project, the state (`running` | `succeeded` | `cancelled` | `{ failed: code }`, plus phase and percent), an `AbortController` and watchers. It offers `begin`, `update` (ignored after `finish`, since bus delivery can lag), `finish`, `cancel` (a no-op when finished or unknown), `state`, `watch`, and for the dev fixture `abortAll` and `clear`.
- **`cloneUrl(connection, repo)`**: `https://<host>/<owner>/<name>.git` for GitHub and `<baseUrl>/<owner>/<name>.git` for Gitea.
- **`runCloneJob(deps, project, connection)`**: reads the token (`TokenSource.token`), then calls `workspace.openProject(ref, { url, auth: { username: user, token }, signal, events: { projectId, host } })`. On an error it calls `projects.remove` first (a failure there is logged at `error`), then `finish` with the clone's outcome. The call result sets the outcome, so a reused clone (no event) ends `succeeded`. `deps` = `{ tokens, workspace, projects, store, logger }`; `workspace` is injected, so an integration test can build one with `schemes: ["http:"]`.
- **`subscribeCloneProgress(bus, store)`**: one bus subscription for the app, mapping `project.clone-progress` to `store.update` by `projectId`.
- **`CloneJobs`**: the app-scope facade over the four units: `start`, `state`, `cancel`, `watch`, and `reset` (abort and await all, then clear) for the dev fixture.

Other points:
- `RepoWorkspace` gets `bus`, `clock` and `ids` in `wire.ts`, which turns clone events on.
- The clone root is the projects root the stored project was built with: `project.clonePath` minus `/<owner>/<name>`.
- Why a job: the clone can outlast the form request, and a closed tab must not abort it. Alternative: clone inside the form request. Rejected because there is no progress until it ends.

**Progress through one live query.** `cloneProgress(projectId)` is a `query.live` on the app scope that yields `CloneJobState | null` whenever the store signals the job. A reload shows the current state. `null` (unknown job, for example after a restart) shows "No clone in progress".

**Repository search.**
- `searchRepositories({ connection, text })` resolves the forge port through the GitHub or Gitea factory and calls `listRepositories()`.
- It keeps the repositories whose `owner/name` contains `text`. The match is a literal, case-insensitive substring, and at most 50 are returned.
- The listing is cached per connection for 5 minutes (`Clock`). Refresh is the `refreshRepositories(connection)` command: it drops that cache entry, then the client calls `.refresh()` on the search query. A GET therefore never mutates the cache.
- The hook debounces input by 250 ms.
- The permission state of each result (`selectable`, `missing: ("push" | "issues")[]`) comes from a pure `permissionState(repo)` in `server/`, not from the remote file.
Alternative: a forge search endpoint. Rejected because GitHub and Gitea search differently and the port has none.

**Add project form.** Fields: `connection`, `repository` (`owner/name`) and `model` (the orchestrator model id).
- The server checks that the model is in the orchestrator pool and builds `{ agentId: "pi-ai", modelId }`.
- The server reads the default branch from the listing of that connection (cached, or listed again on a miss); the client never sends it.
- Issues from `validateNewProject` map to form fields: `repo.*` → `repository`, `orchestratorModel` → `model`, `connection` → `connection`.
- `project-exists` → `repository`.

**Permissions on `ForgeRepository`.** `permissions: { push: boolean; issues: boolean }`.
- GitHub: `push` from `permissions.push`; `issues` is `permissions.triage || permissions.push`, because writing issues needs triage or higher.
- Gitea: `push` from `permissions.push`; `issues` is `has_issues && (permissions.push || permissions.admin)`.
- A repository missing either permission is listed but cannot be picked.

**`ProjectService.remove`.** It deletes the settings history rows, then the project row (foreign key order), and records `project.removed { repo }`, all in one transaction. The event is published after commit. Removing an unknown id returns `project-not-found`. It touches no file on disk.

**Connect and Check again.**
- `ConnectionsView.connect(ref)` connects the account, then checks its scopes. A check failure does not fail the connect: it returns the connection without a report, plus the check failure.
- `connectAccount` (form, field `account`) refreshes `getConnections()` and `getAccounts()` in the same request.
- `checkConnection(ref)` (command) runs the scope check and `getConnections().set(list)`. A check failure comes back in the command result and is shown inline.

**Live connections without double fetching.** `connectionsVersion()` is a `query.live` that yields the count of `forge.connection-changed` events seen by the app.
- `getConnections()` returns `{ version, connections }`, where `version` is the same counter read when the list was built.
- The hook calls `getConnections().refresh()` only when the live version is greater than the list's version.
- After `checkConnection` sets the list with the new version, its own event does not trigger a second request.
- A new `watchAppEvents` helper, next to `watchEvents`, subscribes to app event types through the bus's app-event overload.
- `ConnectionsView.list()` reads the version before the store, so an event landing between the two reads makes the list look older, never newer.

**First-run path.** `/` loads `getProjects()`. With no project, it shows the three steps through `use-connections` (live) and `getEnvironment()`. With projects, it shows the list. Add project and Connections are linked from the header.

**Orchestrator model.** `getOrchestratorModels()` returns `ModelPools.listOrchestrator()`. With an empty pool, the field says so and links to `/settings/pools`, and the form refuses the submit.

**Journeys and technical checks run on switchable fixtures.**
- **Flag:** the dev server uses fixture adapters only when `LIVESPEC_DEV_FIXTURE=1`. `e2e.config.ts` sets it with `app.command.env`, and the Playwright `webServer.env` sets it too. Without it, `bun run dev` keeps the real `gh`, tea, forge, git and environment adapters.
- **Wrappers:** the fixture owns delegating wrappers for `GhCli`, `TeaLogins`, `GithubScopes`, `GiteaProbe`, `GitPort`, the two forge factories (one `InMemoryForge` per connection) and the `EnvironmentProbe`. `resetFixture` swaps their inner fakes for fresh ones, because the composed app keeps the wrapper instances.
- **`resetFixture` first stops work:** it releases a paused clone, aborts and awaits running clone jobs and clears their store, and drops every cached repository listing, so a journey never waits behind the previous one's clone or reads its listing.
- **`resetFixture` also clears stored data:** it removes every project (`ProjectService.remove`), every orchestrator model (`removeOrchestratorModel`) and every connection (a dev-only delete of the forge connections table through `StoreToken`, so the forge public API does not change).
- **Git fixture:** a `GitPort` wrapper over `InMemoryGit` with the behaviours `succeed`, `fail:<code>`, `pause-at:<percent>` (reports up to that percent, then waits for `release` or abort) and `existing`. An aborted signal ends the clone with `cancelled`.
- **Orchestrator model seed:** it injects a fixture `ModelRegistry` that knows the seeded id.
- **`composeApp`:** it gains `forgeFactories?`, `git?`, `environment?`, `modelRegistry?` and `wrapProjects?: (s: ProjectService) => ProjectService` overrides next to `forge?`; the fixture's `wrapProjects` counts `list` calls for `projectLists`. `AppAdapters` gains `forgeFactories?` and `environment`. `DevAdapters.adapters()` returns them.
- **Seeding:** journeys seed only through `tests/journeys/support/seed.ts`, whose `callFixture` passes one argument.

## Risks / Trade-offs

- [The app process dies mid-clone and leaves a project without a clone] → Accepted as a known limit: nothing re-runs the clone on start, and `project-delete` (#169) will offer removal.
- [The `/user/repos` listing is capped at 10 pages] → Search covers at most 1000 repositories per account, the same cap as the adapters.
- [The cached repository list is stale after a new repository is created] → The 5-minute TTL and the Refresh button.
- [Journeys share one dev server and one database] → Every journey resets through `resetFixture` first; journeys run serially as today.
- [Gitea base URL is `http:`] → `repo-workspace` allows only `https:` and refuses it with `invalid-name`; shown on the progress page. Not widened here.
- [Environment command per platform] → macOS (`brew`) and Linux (`apt-get`); another platform gets the report without a command.
- [Wiring the bus into `RepoWorkspace` makes Verify clones publish too] → Only `openProject` with `events` publishes (`repo-workspace` › "Clone progress events"); other callers pass no `events`.
