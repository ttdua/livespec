## Why

The workbench has services for forge connections, scope checks, projects and clones, but no screen reaches them. A new user cannot connect a forge account, see a missing scope or add a project without calling code. This change builds the first screens (project list, first run, Connections, Add project) on the merged services, so a user can go from a fresh install to a cloned project in the browser.

## What Changes

- New project list at `/` with a first-run path: environment check (`git`), then Connections, then Add project.
- New Connections screen: connect an account discovered from `gh` / the tea config, show each connection's stored scope report with the exact fix command, and **Check again**. It follows `forge.connection-changed` live.
- New Add project flow: connection → repository search (with the user's push and issue permission) → orchestrator model → add and clone with live progress and **Cancel**. A failed or cancelled clone removes the project it added. After the first clone, "Initialise specs" is offered (disabled until `spec-init` ships).
- Remote functions per `30-platform.md` §1b: `getEnvironment`, `getConnections`, `getAccounts`, `connectAccount`, `checkConnection`, `getProjects`, `searchRepositories`, `getOrchestratorModels`, the `addProject` form, `connectionsVersion` and `cloneProgress` (live) and `cancelClone`; Add project at `/projects/new`, its progress at `/projects/new/<id>`.
- User journeys for every new user scenario, with the recorded cache.

**Projects can be removed**
- From: no way to remove a project (`project-settings`).
- To: `ProjectService.remove(id)` removes a project, its settings and its history in one transaction and publishes `project.removed`.
- Reason: undo the add when its clone fails or is cancelled.
- Impact: non-breaking addition; a new domain event type.

**Repository listing carries the user's permission**
- From: `ForgeRepository` holds the repository, default branch and visibility.
- To: it also holds `permissions: { push, issues }` for the account, read from the same `/user/repos` answer on GitHub and Gitea.
- Reason: the per-repository permission check when a project is added (`10-user-and-web-ui.md` › Permission check).
- Impact: non-breaking addition to a port type; adapters, the in-memory fake and the contract suite are updated.

## Capabilities

### New Capabilities
- `ui-connections-projects`: the project list, first-run environment check, Connections screen and Add project flow, with their remote functions and journeys.

### Modified Capabilities
- `project-settings`: adds project removal (`ProjectService.remove`) and its `project.removed` event.
- `domain-contracts`: `ForgePort` repository listing returns the account's push and issue permission per repository; the event catalog gains `project.removed`.
- `forge-github`: the repository list maps `permissions` from `/user/repos`.
- `forge-gitea`: the repository list maps `permissions` and `has_issues` from `/user/repos`.

## Impact

- `apps/web`: new features `connections`, `projects` and `environment` under `src/lib/features/`, the route `/` and Add project and Connections pages, composition bindings, and dev fixture adapters for journeys (fake `gh`, forge and git).
- `packages/projects`: `remove` in the service and the repositories (SQLite and in-memory), plus contract tests.
- `packages/contracts`: `ForgeRepository.permissions`, `project.removed` in the event catalog, the fake and the forge contract suite.
- `packages/forge`: GitHub and Gitea repository mapping and recorded fixtures.
- `tests/journeys`, `.e2e/cache/`: new journeys and recorded cache.
- No new dependency and no change to the database schema beyond deleting rows.
