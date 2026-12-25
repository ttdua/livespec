# ui-connections-projects Specification

## Purpose

Defines the first screens of the workbench: the project list and first-run steps at `/`, the environment check, the Connections screen (connect a GitHub or Gitea account, scope reports with fix commands, Check again), and Add project (repository search with permissions, orchestrator model, clone with live progress and Cancel), with their remote functions and the dev fixtures the journeys run on.

## Requirements

### Requirement: Project list
The page `/` SHALL list every project, in the order `ProjectService.list` returns, with its repository (`<host>/<owner>/<name>`), its connection reference, its clone path and a link to `/projects/<id>`. The page SHALL offer **Add project** and **Connections** links. With no project, the page MUST show the first-run steps instead of the list.

#### Scenario: Projects are listed
- **WHEN** the user opens `/` with projects `github.com/acme/api` and `github.com/acme/web` stored
- **THEN** the page lists both repositories in that order, each with its connection reference

#### Scenario: Opening a project
- **WHEN** the user clicks `github.com/acme/api` in the project list
- **THEN** the URL becomes `/projects/<id>` of that project and its project screen shows `acme/api`

### Requirement: First-run steps
With no project stored, `/` SHALL show three steps in this order, each with its state: **Environment** (ok when the environment check passes), **Connections** (ok when at least one connection exists) and **Add project**. Add project MUST be enabled only when the first two steps are ok, and each step that is not ok SHALL link to the place that fixes it.

#### Scenario: Fresh install
- **WHEN** the user opens `/` with no project and no connection, and `git` 2.45 is installed
- **THEN** Environment is ok, Connections is not ok with a link to the Connections screen, and Add project is disabled

#### Scenario: Ready to add
- **WHEN** the user opens `/` with no project, one connection and `git` installed
- **THEN** Environment and Connections are ok and Add project is enabled

### Requirement: Environment check
The environment check SHALL run `git --version` and report `ok` with the version, `missing` when git cannot be started, or `too-old` when the version is below 2.38 (the minimum of `@livespec/repo-git`). The check SHALL NOT probe `pi` or `pi-acp`, and SHALL run through an `EnvironmentProbe` port bound in the composition root, so tests replace it.

#### Scenario: No agent probes
- **WHEN** the environment check runs
- **THEN** the probe was asked only for `git`

#### Scenario: Git below the minimum
- **WHEN** the probe reports `git version 2.37.9`, and then `git version 2.38.0`
- **THEN** the first report is `too-old` and the second `ok`

### Requirement: Environment fix commands
A report that is not `ok` MUST show a command for the server's platform: `brew install git` (`brew upgrade git` when too old) on macOS, and `sudo apt-get install git` on Linux.

#### Scenario: Git missing
- **WHEN** the user opens `/` with no project and `git` cannot be started
- **THEN** Environment shows `git` missing with the command `brew install git` on macOS, and Add project is disabled

#### Scenario: Git too old
- **WHEN** the probe reports `git version 2.25.1`
- **THEN** the check reports `too-old` with version `2.25.1` and, on macOS, the command `brew upgrade git`

### Requirement: Connections screen
The Connections screen SHALL list every connection with its forge, host, user (or tea login), its stored scope report and the time of that check, read with one call to `ForgeConnections.list` and no `gh`, `tea`, forge or token call. A `missing` report MUST show the missing scopes and the exact fix text of the report (for GitHub, `gh auth refresh -h <host> -u <user> -s <missing scopes>`; for Gitea, the token instructions). A connection never checked SHALL show "Not checked".

#### Scenario: Missing scope shows the fix command
- **WHEN** the user opens Connections and `github:github.com:bob` holds a `missing` report for `read:org`
- **THEN** the row shows `read:org` as missing and the command `gh auth refresh -h github.com -u bob -s read:org`

#### Scenario: Gitea missing scope shows the token steps
- **WHEN** the user opens Connections and `gitea:git.example:3000:work` holds a `missing` report for `write:issue`
- **THEN** the row shows `write:issue` as missing and the instructions to create a new token and update the tea login `work`

#### Scenario: Listing makes no forge call
- **WHEN** the Connections screen is rendered with one and with five connections
- **THEN** both renders make the same number of remote requests, one `ForgeConnections.list` call, and no `gh`, tea, forge or token call

### Requirement: Connect an account
**Connect** SHALL offer every account discovered from `gh` and the tea config that is not connected yet, grouped by forge, and report each discovery failure (for example `gh` unavailable) without hiding the other forge's accounts. Connecting SHALL record the connection, run its scope check at once, and show the new connection with its report in the list in the same request. A connect that fails MUST show its failure code and record nothing.

#### Scenario: Connect a GitHub account
- **WHEN** the user opens Connect, `gh` lists `bob` on `github.com`, and the user connects `bob`
- **THEN** the Connections list shows `github:github.com:bob` with its scope report

#### Scenario: gh unavailable
- **WHEN** the user opens Connect, `gh` cannot be started and the tea config holds login `work`
- **THEN** Connect offers `work` and states that GitHub accounts could not be read

#### Scenario: Connected accounts are not offered
- **WHEN** `github:github.com:bob` is connected and Connect is opened
- **THEN** `bob` on `github.com` is not offered

#### Scenario: Connect fails
- **WHEN** the user connects `bob` and connecting fails with `not-found` because `gh` no longer lists `bob`
- **THEN** Connect shows `not-found` and the Connections list is unchanged

### Requirement: Check again
Each connection SHALL offer **Check again**, which runs the scope check for that connection and shows the new report in the same request. A check that fails MUST show the failure (`unavailable` or `unauthorized`) next to the connection and keep the previous report.

#### Scenario: Scope fixed and checked again
- **WHEN** the user presses Check again on `github:github.com:bob` after its token gained `read:org`
- **THEN** the row shows the report `ok` with the new check time and no fix command

#### Scenario: Check fails
- **WHEN** the user presses Check again and the scope check fails with `unavailable`
- **THEN** the row shows that the check failed and still shows the previous report

### Requirement: Connections follow changes live
The Connections screen and the first-run steps SHALL refresh their connections when a `forge.connection-changed` app event is published, without reloading or polling.

#### Scenario: Another tab checks again
- **WHEN** the Connections screen is open in two tabs and Check again runs in one
- **THEN** the other tab shows the new report without a reload

### Requirement: Repository search
Add project SHALL search the repositories that the chosen connection can reach: the search lists the connection's repositories through its forge port and keeps those whose `<owner>/<name>` contains the search text, case-insensitive, returning at most 50 in the forge's order. A search SHALL NOT list the forge again for the same connection within 5 minutes; **Refresh** next to the search box SHALL list it again at once. A forge failure MUST be shown with its code.

#### Scenario: Search narrows the list
- **WHEN** the user chooses `github:github.com:bob` in Add project, the account reaches `acme/api`, `acme/web` and `bob/notes`, and the user types `acme`
- **THEN** the results are `acme/api` and `acme/web`

#### Scenario: Typing does not list again
- **WHEN** five searches run for the same connection within a minute
- **THEN** the forge listed the repositories once

#### Scenario: Refresh lists again
- **WHEN** the user presses Refresh after a new repository `acme/new` was created on the forge, and searches `new`
- **THEN** the forge was listed a second time and `acme/new` is a result

### Requirement: Repository permission in search results
Each search result MUST show whether the user can push and write issues. A result missing either permission MUST NOT be selectable and SHALL name the missing permission.

#### Scenario: Read-only repository cannot be picked
- **WHEN** the user searches and `acme/site` is listed with push `false`
- **THEN** `acme/site` is shown as not selectable with the reason that push access is missing

### Requirement: Add a project
Add project SHALL be a form with the connection, the repository and the orchestrator model (from the orchestrator pool), checked in the browser with the server's schema. On submit it SHALL add the project with the repository's default branch as integration branch, start its clone in the background and open the clone progress page. A refused add MUST show the issue on its field: `project-exists` on the repository, invalid settings on their field paths.

#### Scenario: Project is added and cloned
- **WHEN** the user adds `github.com/acme/api` with connection `github:github.com:bob` and model `anthropic/claude-opus-5` while the projects root is `/home/u/ls_projects`
- **THEN** the progress page opens, and when the clone finishes the project is listed with clone path `/home/u/ls_projects/acme/api`, a clone of `https://github.com/acme/api.git`

#### Scenario: Repository already added
- **WHEN** the user adds `github.com/acme/api` a second time
- **THEN** the form shows on the repository field that a project for it already exists, and no clone starts

### Requirement: Add project routes
Add project SHALL be at `/projects/new` and the clone progress page at `/projects/new/<id>`. These routes MUST NOT be taken as a project id by the project screen.

#### Scenario: New is not a project id
- **WHEN** the user opens `/projects/new`
- **THEN** the Add project form is shown, not "Project not found"

### Requirement: Empty orchestrator pool
With an empty orchestrator pool, the Add project model field SHALL say that no orchestrator model exists and link to Settings → Pools, and the submit MUST be refused with an issue on that field.

#### Scenario: No orchestrator model
- **WHEN** the user opens Add project with an empty orchestrator pool
- **THEN** the model field says no orchestrator model exists with a link to Settings → Pools, and submitting shows an issue on that field

### Requirement: Clone credentials
The clone SHALL use the URL `https://<host>/<owner>/<name>.git` for GitHub and `<base URL>/<owner>/<name>.git` for Gitea, with the connection's user and its token read through `TokenSource` passed for that call only, and the events of the added project (`projectId`, host). A URL whose scheme `repo-workspace` refuses fails the clone with `invalid-name`, and a token read failure fails it with its code. The token MUST NOT appear in any remote function result, page, log field or event.

#### Scenario: Token stays on the server
- **WHEN** a project is added and cloned with token `tok-123`
- **THEN** no remote response, live stream value, log record or event contains `tok-123`, and the clone's `remote.origin.url` is `https://github.com/acme/api.git`

### Requirement: Clone events are published
The composition root SHALL build `RepoWorkspace` with the event bus, clock and id generator, so the clone of an added project publishes its progress events.

#### Scenario: Clone publishes progress
- **WHEN** a project is added and its in-memory remote reports progress
- **THEN** the bus received `project.clone-progress` and `project.clone-finished` events with the project's id

### Requirement: Clone jobs
The application SHALL keep one clone job per added project, in memory for the app's lifetime, holding its last phase, percent and outcome (`running`, `succeeded`, `failed` with a code, or `cancelled`). Clone events SHALL update it, and the clone's own result SHALL set the outcome when no event comes (a reused clone, a refusal, a token failure).

#### Scenario: Reuse ends without events
- **WHEN** a clone job reuses an existing clone and no clone event is published
- **THEN** the job's outcome is `succeeded`

### Requirement: Clone progress and Cancel
The progress page SHALL show that state live from one `query.live` per project that yields only it, and a reload SHALL show the current state. The page SHALL offer **Cancel** while the job runs; Cancel on a finished job, or for a project with no job, changes nothing. When the clone succeeds the page SHALL show the project as ready with a link to it. An unknown job SHALL show "No clone in progress" with a link to the project list.

#### Scenario: Progress is shown
- **WHEN** the user follows the progress page of a clone whose remote reports receiving 40 and then 100
- **THEN** the page shows `receiving` at 40 then completes with the project ready and a link to `/projects/<id>`

#### Scenario: Cancel a running clone
- **WHEN** the user presses Cancel during a clone
- **THEN** the page states that the clone was cancelled, the project is not in the project list, and no clone folder remains

#### Scenario: Reload during a clone
- **WHEN** the user reloads the progress page while the clone is at receiving 60
- **THEN** the page shows `receiving` at 60 or later, not an empty state

#### Scenario: Cancel after the end
- **WHEN** `cancelClone` is called for a job that already succeeded
- **THEN** the outcome stays `succeeded` and the project stays listed

### Requirement: Failed or cancelled clone removes the project
When the clone of a project added by Add project fails or is cancelled, the application SHALL remove that project with `ProjectService.discard`, without a holder check, before the job's outcome becomes `failed` or `cancelled`, so the repository can be added again (a failing removal is logged and does not change the outcome), and the progress page SHALL show the failure code, or the cancel, with a link back to Add project.

#### Scenario: Wrong token
- **WHEN** the user adds a project whose clone fails with `unauthorized`
- **THEN** the progress page shows `unauthorized` with a link back to Add project, and the project list does not contain the project

#### Scenario: Retry after a failure
- **WHEN** a clone of `github.com/acme/api` failed and the user adds `github.com/acme/api` again
- **THEN** the add is accepted and a new clone starts

#### Scenario: Removal failure is logged
- **WHEN** a clone fails and removing the project throws
- **THEN** the job outcome is the clone's failure code and the removal failure is logged at `error`

#### Scenario: Existing clone is reused
- **WHEN** `/home/u/ls_projects/acme/api` already holds a clone of `https://github.com/acme/api` and the user adds the project
- **THEN** the progress page shows the project ready without cloning

#### Scenario: Held project is still removed after a failed clone
- **WHEN** a clone fails while the project already has a holder
- **THEN** the project is removed and the progress page shows the failure code

### Requirement: Initialise specs offer
After the first successful clone of a project, the progress page SHALL offer **Initialise specs**, on that page only; it is not offered again after the clone job is gone (an app restart). Until the spec-init flow exists, the offer MUST be shown disabled with a note that it becomes available with spec init. It SHALL NOT be shown on the project list or the project board.

#### Scenario: Offer after the first clone
- **WHEN** the user follows a project's clone to the end
- **THEN** the page shows Initialise specs, disabled, with the note

### Requirement: Remote functions for connections and projects
The screens SHALL read and write only through remote functions under `src/lib/features/{environment,connections,projects}/remote/`. `getEnvironment()`, `getConnections()`, `getAccounts()`, `getProjects()` and `getOrchestratorModels()` SHALL each be one `query`, and `searchRepositories({ connection, text })` a `query` per argument. Every argument MUST have a Valibot schema, and every call MUST be traced as `remote:<file>/<name>`.

#### Scenario: Project list requests stay constant
- **WHEN** `/` is rendered with 1 and with 20 projects
- **THEN** both renders make the same number of remote requests and one `ProjectService.list` call

### Requirement: Mutations and live queries
`connectAccount` and `addProject` SHALL be `form`s with preflight schemas from the feature's `schemas/`; `checkConnection`, `refreshRepositories` (drops the cached listing of a connection) and `cancelClone` SHALL be `command`s that `.set` or `.refresh` what they changed in the same request. `connectionsVersion()` and `cloneProgress(projectId)` SHALL be `query.live`s resolved from the app scope that yield only a counter or the current clone phase, percent and outcome.

#### Scenario: Check again sets the list
- **WHEN** `checkConnection` runs from the Connections screen
- **THEN** the same request returns the updated `getConnections()` value and the client makes no further request for it, although the check published `forge.connection-changed`

### Requirement: Journeys run on fakes
The dev server used by journeys SHALL bind fake `gh` and tea sources, a fake scope check, an in-memory forge per connection, an in-memory git remote with scripted progress and a fixed environment probe through `#dev-adapters`, and SHALL offer seed commands for accounts, repositories and clone behaviour (succeed, fail with a code, or hold until cancelled), used only from `tests/journeys/support/seed.ts`. The production build MUST NOT include them.

#### Scenario: Production build has no fixtures
- **WHEN** the production build is inspected
- **THEN** it contains no dev fixture remote function and binds the real `gh`, tea, forge, git and environment adapters
