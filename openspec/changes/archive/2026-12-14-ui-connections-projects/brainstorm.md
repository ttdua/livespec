## Design Summary

The first screens of the workbench: the user opens `livespec`, lands on the project list, and on a first run is led through three steps: environment check, Connections, Add project. Source: issue #50 and `10-user-and-web-ui.md` (Opening the app, Connections, Projects). Scope, remote-function shapes and acceptance criteria are settled there; this brainstorm confirmed the design and settled the points below with the user.

**What the user sees and does**

- **Project list** (`/`): every project with its repository and connection. With no project, the first-run path is shown instead: environment check → Connections → Add project.
- **Environment check**: `git` only, each line ok or missing/too old with the install command. Add project needs `git` to clone. `pi` and `pi-acp` are not checked here (decision 1).
- **Connections**: the connected accounts with their stored scope report, read without any forge call (`forge-accounts` › "Listing connections with scope state"). **Connect** offers the accounts discovered from `gh` / the tea config (`forge-accounts` › "Discovery across forges", "Connect only a discovered account"). A missing scope shows the exact fix command (`forge-accounts` › "GitHub missing scope command", "Gitea missing scope instructions"). **Check again** re-runs the scope check for one connection and shows the new report. The list follows `forge.connection-changed` (`forge-accounts` › "Connection change event").
- **Add project**: choose a connection → search the repositories that account reaches → pick one → choose the orchestrator model from the orchestrator pool (`model-pools` › "Orchestrator pool") → add. The project is stored with clone path `<projects root>/<owner>/<repo>` (`project-settings` › "Adding a project", "One project per repository"), then cloned with live progress and a **Cancel** button (`repo-workspace` › "Clone progress events", "Clone cancellation", "Reuse of an existing clone").
- **Repository permission**: search results show whether the user can push and write issues on each repository. A repository without both cannot be picked, and the reason is shown (decision 3).
- **Clone failure or Cancel**: the project the attempt added is removed, so no orphan project remains and the user can retry (decision 2).
- **Initialise specs**: offered once, right after the first successful clone of a project. Until `spec-init` (#48) ships the offer is shown disabled with a short note (decision 4).

## Alternatives Considered

### Alternative A: Clone first, store the project after the clone succeeds
- **Approach**: clone into `<projects root>/<owner>/<repo>`, then call `ProjectService.add`.
- **Pros**: no orphan project on failure; no `remove` needed.
- **Cons**: clone progress events need a `projectId` (`repo-workspace` › "Clone progress events"), which does not exist yet; the projects root would be read outside the add transaction, so the clone path could differ from the stored one; `project-exists` would be found only after a full clone.
- **Why not chosen**: breaks the progress and Cancel contract that `repo-workspace-remote-ready` shipped for this screen.

### Alternative B: Store first and leave failed projects in place with a "Retry clone" action
- **Approach**: keep the project after a failed or cancelled clone; the list shows it as "not cloned" with Retry.
- **Pros**: no new delete API.
- **Cons**: a project state ("not cloned") that no spec defines and every other screen must handle; a cancelled add still occupies the repository (`project-exists`).
- **Why not chosen**: Cancel should leave nothing behind; adding a state to the Project aggregate is a larger change than a removal used only for compensation.

### Alternative C: Environment check also probes `pi` / `pi-acp` (as the issue first said)
- **Pros**: one place for every prerequisite.
- **Cons**: nothing in this change needs `pi`/`pi-acp`; the orchestrator runs in process through pi-ai; `pi-acp` is a worker agent registered and start-checked in the worker pool (`model-pools` › "Worker agents", "Agent start check and model discovery").
- **Why not chosen**: the user moved the check to the agents settings (`ui-settings-pools`).

## Agreed Approach

Store the project first, then clone it with progress and Cancel, and remove the project when the clone fails or is cancelled. This follows `project-settings` and `repo-workspace` as specified. The only additions to other capabilities are a compensating project removal and repository permissions on the forge listing.

## Key Decisions

1. **Environment check is `git` only** (user). `pi` and `pi-acp` are checked in the agents settings (`ui-settings-pools` #58). Issue #50, the #58 brief and `10-user-and-web-ui.md` › Opening the app were updated. This narrows the issue's original scope.
2. **`ProjectService.remove(id)` is added to `project-settings`** (user approved). It is used here only to undo a failed or cancelled add. It is a public API addition to another capability, specified as a delta on `project-settings`.
3. **Repository permissions** (user approved): `ForgeRepository` gains the user's push and issue-write permission, which the GitHub and Gitea adapters read from the same `/user/repos` listing. This adds no forge call and changes `domain-contracts` and the forge adapters. It implements the per-repository check from `10-user-and-web-ui.md` › Permission check.
4. **Initialise specs placement** (user): it is offered once after the first clone of a new project. For a project already in use, "Init specs" lives in the project settings next to the project maintenance actions (`ui-settings-library` #64), not on the board (#51 updated). `spec-init` #48 owns the action. Its brief now says there is no change kind and lists how the open spec-init change is identified as its open question.
5. **Delete project is its own change** (user): `project-delete` #169 (wave 9), blocked by #19, #21, #28, #50, #64 and #120. It is out of scope here; this change exposes no delete UI.
6. **Repository search filters the account's repository list on the server** (proposal): `ForgePort` has `listRepositories()` and no search. The query takes the search text and returns the matching repositories.

## Open Questions

- None.
