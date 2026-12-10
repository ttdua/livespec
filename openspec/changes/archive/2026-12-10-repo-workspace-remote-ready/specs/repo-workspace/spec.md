## MODIFIED Requirements

### Requirement: Repo workspace package
The repository SHALL contain the package `@livespec/repo-git` with a `RepoWorkspace` service and a git CLI adapter of `GitPort`. The service MUST depend only on `GitPort`, `Logger`, `Tracer`, and, for clone events, the optional `EventBus`, `Clock`, `IdGenerator` and a timer function from `@livespec/contracts` and MUST NOT import the git CLI adapter.

#### Scenario: Service is built from ports
- **WHEN** a `RepoWorkspace` is constructed with an `InMemoryGit`, a no-op logger and a no-op tracer
- **THEN** opening a project, a change and a unit, merging the unit, removing both worktrees, fast-forwarding the main clone, pushing a change branch and excluding skill links all succeed against it

Scenarios that name the system git, the authenticated test server, a plain directory or the clone's files run with the git CLI adapter against real repositories; the others run against `InMemoryGit`.

#### Scenario: Service without an event bus still clones
- **WHEN** a `RepoWorkspace` is constructed without an event bus, clock or id generator and a project is opened with `events: { projectId, host }`
- **THEN** the project is cloned and no event is published

#### Scenario: Service does not import the adapter
- **WHEN** the import graph of the service sources is inspected
- **THEN** no module of the service imports a module of the git CLI adapter

---

## ADDED Requirements

### Requirement: Clone progress events
When the caller of `openProject` passes `events: { projectId, host }` and the service, built with an event bus, clock and id generator, performs a clone, the service SHALL publish `project.clone-progress` (`repo`, `phase`, `percent`) events for that clone and finally `project.clone-finished` (`repo`, `outcome`) with the `projectId` of the caller; `repo` is `{ host, owner, name }` from the given `host` and the opened `owner` and repository name. Progress events of one clone MUST be published at most once per 250 ms (a window opened by a timer that the service takes from its dependencies, so tests control it), and a newer pending value MUST be published before `project.clone-finished` so no progress event follows it. A clone that succeeds MUST end its progress at `resolving` with `percent` 100, even when git reported no such line, and `project.clone-finished` MUST then have outcome `succeeded`. A failed clone MUST publish `project.clone-finished` with outcome `failed`. A call that reuses an existing clone, is refused before cloning, passes no `events`, or belongs to a service built without an event bus MUST publish nothing. A failing event bus MUST be logged and MUST NOT change the result of the call. Events and their log entries MUST NOT contain a token.

#### Scenario: Progress ends at 100 on success
- **WHEN** a project is opened with `events` against an `InMemoryGit` remote that reports progress 10, 50 and 100
- **THEN** the bus received `project.clone-progress` events whose last has phase `resolving` and percent 100, followed by `project.clone-finished` with outcome `succeeded`, all with the caller's project id

#### Scenario: Progress is throttled
- **WHEN** a clone reports twenty progress values within 100 ms with a controlled clock
- **THEN** the first value is published at once, nothing else is published inside the 250 ms window, and the pending last value is published when the window ends or, at the latest, by the flush before `project.clone-finished` (the only publish exempt from the window)

#### Scenario: Success without a final git line still ends at 100
- **WHEN** a clone succeeds and git reported no progress at all
- **THEN** the last `project.clone-progress` has phase `resolving` and percent 100 and is followed by `project.clone-finished` with outcome `succeeded`

#### Scenario: Failed clone is reported
- **WHEN** a project is opened with `events` and a wrong token
- **THEN** the result is an error with code `unauthorized` and the last event is `project.clone-finished` with outcome `failed`

#### Scenario: Payload names the repository
- **WHEN** project `acme/app` is opened with `events: { projectId, host: "github.com" }`
- **THEN** every progress and finish event has `repo` equal to `{ host: "github.com", owner: "acme", name: "app" }`

#### Scenario: Reuse and refusal publish nothing
- **WHEN** an existing clone is reused with `events`, and a URL with credentials is refused with `events`
- **THEN** no `project.clone-progress` or `project.clone-finished` event is published

#### Scenario: Failing bus does not fail the clone
- **WHEN** the event bus rejects every publish during a clone
- **THEN** the clone succeeds and every failed publish is logged at `warn` without a token and the returned project clone is unchanged

### Requirement: Clone cancellation
The caller of `openProject` MAY pass `signal` (an `AbortSignal`) among its options, with or without `events`. When the signal aborts before or during the clone, the service SHALL stop the git process, remove the directory the call created, return an error with code `failed` whose `details.cancelled` is `true`, and, when `events` and an event bus are present, publish `project.clone-finished` with outcome `cancelled` as the last event of that clone. A cancel without `events` MUST work the same and publish nothing. A path that existed before the call MUST NOT be removed. A signal that aborts after the clone finished MUST change nothing. Cancelling MUST release the per-clone queue, so a later open of the same project runs.

#### Scenario: Cancelled clone leaves no directory
- **WHEN** a clone with the git CLI adapter is aborted while git is receiving objects
- **THEN** the result is an error with code `failed` and `details.cancelled` true, the clone path does not exist, no git process of that clone is left running, and the last event is `project.clone-finished` with outcome `cancelled`

#### Scenario: Abort before the call
- **WHEN** a project is opened with an already aborted signal and no existing clone
- **THEN** no clone call is made, no directory is created and the last event is `project.clone-finished` with outcome `cancelled`

#### Scenario: Cancelled clone can be retried
- **WHEN** a clone is cancelled and the same project is opened again without a signal
- **THEN** the second call succeeds and returns a clone of the URL

#### Scenario: Late abort changes nothing
- **WHEN** the signal aborts after the clone finished
- **THEN** the returned clone is unchanged, the directory exists and no further event is published

#### Scenario: Cancel works without events
- **WHEN** a project is opened with only a `signal` and the signal aborts during the clone
- **THEN** the result is an error with code `failed` and `details.cancelled` true, no directory remains and nothing is published

#### Scenario: Existing directory survives a cancel
- **WHEN** a clone into an existing empty directory is aborted
- **THEN** the directory still exists and holds no repository files

### Requirement: Git CLI clone progress and cancel
The git CLI adapter SHALL run `git clone --progress` when the caller passes `onProgress`, parse the progress lines git writes to standard error (`Counting objects` and `Compressing objects`, with or without a `remote: ` prefix, as phase `counting`, `Receiving objects` as `receiving`, `Resolving deltas` as `resolving`; each with its percent; lines without a percent and other lines, such as `Enumerating objects` and `Updating files`, are ignored) and report each change to `onProgress` as it arrives. A report that would lower the percent inside its phase MUST be suppressed. The adapter MUST NOT report `resolving` at 100 twice. An aborted `signal` MUST kill the git process (graceful signal first, then a forced kill after a grace period) and remove the target directory when the call created it. A successful clone with `onProgress` MUST end with a report of `resolving` at 100, which the adapter reports itself when git printed no such line. Standard error text MUST NOT reach `onProgress` or the logs unparsed, and a token MUST NOT appear in any argument or reported value.

#### Scenario: Real clone reports ordered progress
- **WHEN** the adapter clones a local repository over the authenticated test server with `onProgress`
- **THEN** every report has a known phase and an integer percent from 0 to 100, percents never decrease within a phase and the adapter reports nothing after the clone ends

#### Scenario: Progress lines are parsed from carriage-return output
- **WHEN** a recording command runner emits `Receiving objects:  45% (9/20)\rReceiving objects: 100% (20/20)` in two chunks that split a line
- **THEN** `onProgress` receives `receiving` 45 and `receiving` 100 once each and nothing for the split fragment

#### Scenario: Abort kills the process
- **WHEN** the signal aborts while a never-ending fake process runs
- **THEN** the process receives the graceful kill, then the forced kill after the grace period, and the result is `failed` with `details.cancelled` true

#### Scenario: Token stays out of progress
- **WHEN** the adapter clones with a token and `onProgress` through a recording command runner
- **THEN** no recorded argument and no reported progress value contains the token
