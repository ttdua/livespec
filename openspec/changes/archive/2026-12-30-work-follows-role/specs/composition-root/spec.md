## ADDED Requirements

### Requirement: Open work wiring
The composition root SHALL bind the session pool's open work port to the stored changes, Shapings, review dispatches and surveys, read at each call.

#### Scenario: Abandoned change at a restart
- **WHEN** a test wires the container with fakes, starts a change, abandons it while closing its session fails, and builds a new container on the same data directory
- **THEN** after the recovery the main session is `closed` and its agent was not resumed

#### Scenario: Ended review at a restart
- **WHEN** a review dispatch has ended, a session of its task is still stored as `pending`, and a new container is built
- **THEN** the session is `closed` and its agent was not created

## MODIFIED Requirements

### Requirement: Timelines wiring
The composition root SHALL bind the timelines service over the module services it reads, and its live counters, which SHALL subscribe when the app starts and be released on disposal. It SHALL register the item sources of the dialog kinds `change`, `shaping` and `session` and of the timeline steps. The change dialog and its actions SHALL act on the session that holds the change's main role.

#### Scenario: Timelines resolve
- **WHEN** the container is built with fakes and a change is created through the resolved changes service
- **THEN** the `change` item source loads it, its live version changes after the change is paused, and disposing the container releases the counters' event subscriptions

#### Scenario: Dialog follows the successor
- **WHEN** the main session of a change was replaced at an app start and the successor runs a turn
- **THEN** the change item offers `Interrupt`, and running it ends that turn

### Requirement: Shaping sessions wiring
The composition root SHALL ensure a Shaping's session on `shaping.activated`, on `shaping.step-recorded` with step `sources-added`, and on `session.ended` (reason `exited` or `failed`) of a session with role `shaping` of that Shaping, and SHALL close its sessions on `shaping.approved` and `shaping.declined`. A `session.ended` published before the step of "Shaping sessions at start" has begun SHALL be left to that step. A failing handler SHALL be logged by ids and error name only; on dispose, subscriptions SHALL be released and waiting replacements cancelled.

#### Scenario: A failing handler is logged
- **WHEN** ensuring a Shaping's session throws while `shaping.activated` is handled
- **THEN** one error log holds the Shaping id and the error name, no event text, and the next event is handled

#### Scenario: Disposed container ignores Shaping events
- **WHEN** the container is disposed and `shaping.activated` is then published on its bus
- **THEN** no session is opened

#### Scenario: Activating a Shaping opens its session
- **WHEN** a test wires the container with fakes and the scripted agent session adapter, registers a pool agent and model, and opens an active Shaping
- **THEN** the session pool lists one Shaping session for it, and its first Input is the context instruction

#### Scenario: Queued Shaping gets its session on activation
- **WHEN** the Shaping limit is 1, one Shaping is active and one queued, and the active one is declined
- **THEN** the queued Shaping becomes active and the pool lists one Shaping session for it

#### Scenario: Approving or declining closes the session
- **WHEN** an active Shaping with a live Shaping session is declined, and another is approved
- **THEN** each Shaping session is `closed`

#### Scenario: A failed Shaping session is replaced
- **WHEN** the agent of an active Shaping's session exits on its own, and 10 seconds pass
- **THEN** the pool lists only the failed session for it before the 10 seconds have passed, and a second one, of generation 2, after them

#### Scenario: Added source reaches the running session
- **WHEN** a source is added to an active Shaping with a live session
- **THEN** the session gets one Input with that source's text

#### Scenario: Source added to a queued Shaping waits
- **WHEN** a source is added to a queued Shaping
- **THEN** no session is opened, and after its activation the context holds that source

#### Scenario: Declining cancels a waiting replacement
- **WHEN** the agent of an active Shaping's session exits on its own, the Shaping is declined within 10 seconds, and 10 seconds pass
- **THEN** the pool lists one Shaping session for it

#### Scenario: Disposed container opens no waiting replacement
- **WHEN** the agent of an active Shaping's session exits on its own, the container is disposed within 10 seconds, and 10 seconds pass
- **THEN** no replacement is waiting and no session is opened

### Requirement: Shaping sessions at start
Once the session pool's recovery has ended, an app start step SHALL ensure with a retry the session of every `active` Shaping of every project, once, and run the change service's main session step (`change-lifecycle` "Main session at app start"). The app start MUST NOT wait for either, and disposal SHALL end both before the store is closed.

#### Scenario: Start opens the missing session
- **WHEN** the container is built on a data directory holding an active Shaping with no Shaping session
- **THEN** after the MCP origin is set and the recovery has ended, the pool lists one Shaping session for it

#### Scenario: A restart opens no second session
- **WHEN** the container is disposed and built again on the same data directory with the same Shaping still active, and its session is resumed
- **THEN** the pool still lists one Shaping session for it

#### Scenario: Failed resume is replaced at once
- **WHEN** the session of an active Shaping cannot be resumed after a restart, with its replacement budget spent and its failure cap reached
- **THEN** the next generation is opened without a delay

#### Scenario: Limits apply to the replacement
- **WHEN** the session opened by the start step ends too
- **THEN** the failure cap, the delay and the budget decide about the next one

#### Scenario: Container without an origin
- **WHEN** the container is built, the MCP origin is never set, and it is disposed
- **THEN** the build and the disposal finish and no session was opened

### Requirement: Shaping session request
The composition root's Shaping session source SHALL answer only for an `active` Shaping whose project can be read, with a request holding the project, the Shaping as subject, role `shaping` (read-only by its role), the project's main clone as working directory, no pack, no priority and task id `shaping:<shaping id>`.

#### Scenario: Request from an active Shaping
- **WHEN** the source is read for an active Shaping whose sources are issue #12 tagged `backend` and a message tagged `backend` and `data`
- **THEN** the request works in the project's main clone with role `shaping`, no pack, and work source tags `backend` and `data`

#### Scenario: No request for a closed Shaping
- **WHEN** the source is read for a declined Shaping
- **THEN** it answers nothing

### Requirement: App container composition
The web application SHALL build its app container from an `AppConfig`, the user's home directory and the process environment in one composition root under `apps/web/src/lib/server/composition/`; the callers take the home directory and the environment from `@livespec/config`'s process input. It SHALL open the store at `storage.databasePath` with `storage.busyTimeoutMs`, migrate it with the store's own migrations, the `forge` migrations, the `projects` migrations, the `docs` migrations, the `references` migrations, the `inputs` migrations, the `pools` migrations, the `mcp` migrations, the `usage` migrations, the `skills` migrations, the `packs` migrations, the `mcplibrary` migrations, the `dialogs` migrations, the `changes` migrations, the `sessions` migrations, the `requests` migrations, the `shapings` migrations, the `units` migrations, the `reviews` migrations and the `scouts` migrations, attach the references projector with the `request`, `unit`, `finding`, `change`, `shaping`, survey and durable docs item sources followed by the configured item sources and the usage facts projector to the store, ensure the app settings with that home directory, and bind the store, the system `Clock`, `IdGenerator` and `EventBus`, a `Logger`, a `Tracer`, the web telemetry and the trace propagator, the forge account services (account directory, connections, token source and scope check) built from the real `gh`, tea config, GitHub and Gitea adapters with `forge.teaConfigPaths`, the project and app settings services, the durable docs service built from the SQLite docs repository with `specConcurrency` fixed to `lock`, the reference search service, the Input queue and routing log services, and the model pools service built from the store, the ACP agent probe, pi's built-in model registry, the orchestrator credential file `<data dir>/orchestrator-credentials.json`, the HTTP provider model catalog, an orchestrator model usage adapter that lists the projects whose orchestrator model is a given model through the project service, an in-memory slot ledger whose session limits are read from the app settings service, the `Clock`, the `Logger` and the `Tracer`, the orchestrator model guard over the model pools service passed to the project service, each adapter resolving the other service at call time so the two services form no resolution cycle, and the orchestrator runtime opened with the model pools package's orchestrator model source over the model pools service, that credential file and the orchestrator's isolated auth context, and the MCP services: the tool registry with the shared read tools registered, the session token service, the tool call dispatcher writing to the SQLite audit log, and the MCP HTTP handler, and the usage services (the SQLite `UsagePort`, usage reports, prices, usage settings and the retention sweep, with the price catalog read from pi's model registry), and the skill library service built from the store, the real source fetchers, the materialiser rooted at `<data dir>/skills`, the file-system agent skill scanner with that home directory, link excludes over the `GitPort`, the pack skills adapter over the stored pack versions, the `Clock`, the `Logger` and the `Tracer`, and the workflow packs service built from the store, the real source fetcher, the bundled `agent-skills` pack (installed when absent), the change holder source built from the changes repository on the store and the Shaping holder source built from the Shapings repository on the store, followed by the holder sources passed to the wiring as adapters, the pack switch guard passed to the project service, the `Clock`, the `Logger` and the `Tracer`, and the changes service built from the store, the packs service and repository for pins and flows, the project service for `dependencyBlock` and `planGate`, the durable docs service for spec deltas, the Input queue for the context package, and the main sessions, gate status, phase exit checks, status signal sources and Stuck request adapters passed to the wiring (main sessions absent → the session pool's main sessions adapter; gate status absent → the requests service's gate adapter; the units exit check passed to the wiring (absent → the units service's exit check, which the development fixtures replace with one that reports no issue, as they approve gates), the reviews exit check passed to the wiring (absent → the reviews service's exit check), followed by the exit checks passed; the requests service's `open-request` signal source followed by the signal sources passed; Stuck requests absent → the requests service's Stuck adapter), with the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, and the requests service built from the store, an evidence resolver that resolves `change` references through the changes repository on the store and every other reference through the reference search service, the review findings adapter passed to the wiring (absent → the reviews service's review findings adapter), the Input queue, the current phase of a change read from the changes repository on the store and its current main session asked through the bound `MainSessions` port (the requests service never resolves the changes service, so the two services form no cycle), the current session of a Shaping read from the session repository on the store, the dialog drafts repository, the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, with its change-event subscriptions attached to the `EventBus` when the app starts (with the session pool) and removed on disposal, and the MCP library service built from the store, the secret source that reads the process environment then the OS keychain, the MCP SDK probe, a project directory over the project service, the `Logger` and the `Tracer`, and the session pool built from the store, the ACP agent sessions adapter (the real one spawns the pool's agent commands with the telemetry environment for pi-acp; tests pass an agent session adapter to the wiring), the model pools service and its slot ledger, the decider list with the rules fallback, the Input queue and delivery, the MCP library, the skill library, the session tokens, the `UsagePort`, the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, and an MCP origin holder that the daemon sets once it listens, which starts the pool's recovery, and the units service built from the store, the changes repository on the store for change facts, the stored pack versions for `loops.fix_rounds` and `limits`, the durable docs service for the change's spec, the repo workspace and `GitPort` for unit worktrees, merges and commits, the Verify runner for unit, change and base runs with a 600 000 ms timeout, the decider list with the build-mode rules fallback, the requests module's in-transaction operations for amendment and Stuck requests, the requests service for Plan gate approvals, and the unit reviews adapter passed to the wiring (absent → the reviews service's unit reviews adapter), with the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, and its change and request event subscriptions attached to the `EventBus` when the app starts and removed on disposal, and the shapings service built from the store, the packs service for pins, a change creator over the changes module's in-transaction operations, the Shaping limit read from the app settings service's `limits.shapingSessions`, and the Shaping review and signal adapters passed to the wiring (absent → the review adapter of "Shaping review wiring", and the signal source that reports the Shapings with a waiting request), with the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, and the reviews service built from the store, the changes repository on the store for change facts and branch heads, the stored pack versions for `loops.review_rounds`, the units repository on the store for unit files, the Verify runner and `GitPort` for fix evidence, the requests module's in-transaction operations for opening finding decision and Stuck requests and withdrawing finding decision requests, the requests service for the answers of both, the changes service's `create` and the shapings service's `open` for follow-up work, idempotent by key, the Shapings repository on the store for Shaping facts and the Input queue for handoff Inputs, with the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`, and its request event subscriptions attached to the `EventBus` when the app starts and removed on disposal, every adapter between reviews and the changes, requests and units services resolved lazily so no resolution cycle forms, and one effects outbox dispatcher over the store, bound in its own effects composition module, whose handlers are merged from one contribution per module (the Shaping forge effect handlers over the bound project forge, the reviews follow-up effect handlers, the scouts effect handlers, the orchestrator's issue link effect handler over the bound project forge, then the effect handler contributions passed to the wiring), each contribution named by its module (a contribution passed to the wiring carries its own name), where a kind contributed twice MUST make resolving the dispatcher, and so the app start, fail with an error naming the kind and both contributions, and whose failures (an effect reaching `failed`, an infrastructure error of a run, a commit listener error) are logged through the `Logger` at `error`; the dispatcher SHALL be woken through a commit listener attached to the store after every committed unit that newly enqueued at least one effect, whatever module ran it, and no event subscription SHALL wake it; the failed effects service over the store and the dispatcher, whose `list` returns the store's failed effects listing and whose `retry` retries one effect on request, then, when it was retried, wakes the dispatcher and resolves after that run finishes; the outbox retention over the store whose retention is read from the app settings service's `outboxRetentionDays` at each run; at start, the composition root SHALL list the effects in state `failed` through the failed effects service and retry each on request before starting the dispatcher, so an approval made while the forge was unreachable still reaches it, and the dialog drafts repository on the store, the item sources map of the dialog kinds (empty in the built binary; the `fixture` source on the development server) and the attention source that counts the waiting requests of a project through the requests service's `listWaiting`, and the waiting requests adapter over the requests service; after composition it SHALL start the retention sweep, start the outbox retention, start the effects dispatcher, run the shapings service's `activateQueued` and subscribe it to `app.settings-changed`, run the reviews service's `resumeDecisions` before starting the effects dispatcher, and disposal SHALL first detach the commit listener, then stop the sweep, the outbox retention and the dispatcher, all before the store is closed. Disposal SHALL close every live agent process of the session pool without marking its sessions closed, so they are resumed at the next start, and SHALL clear the session tokens. The status reader used by the shared read tools is an adapter passed to the wiring; when none is passed, the wiring MUST bind one that answers every read with `failed` and code `unavailable`. The wiring SHALL bind one project forge, used by the shared read tools, by the orchestrator and by the Shaping forge effect handlers: the project forge passed to the wiring, or when none is passed, the production project forge of the `project-forge` capability built from the bound project service, forge connections and GitHub and Gitea forge factories. When `telemetry.dsn` is not set it MUST bind the local file `Logger`, the no-op `Tracer` and the no-op web telemetry and propagator. When `telemetry.dsn` is set it MUST bind the Sentry `Tracer`, a `Logger` that writes the local file and forwards to Sentry, and the Sentry web telemetry and propagator, as the observability capability defines. The store MUST be created first, so that it is disposed last, and the telemetry client MUST be disposed after every other adapter except the store. Tests SHALL run the same wiring with fakes.

#### Scenario: Container from AppConfig
- **WHEN** the composition root builds the container from an `AppConfig` whose data directory is a new temporary directory
- **THEN** `<data dir>/livespec.db` exists with the outbox, `forge`, `projects`, `docs`, `references`, `inputs`, `pools`, `mcp`, `usage`, `skills`, `packs`, `mcplibrary`, `dialogs`, `changes`, `sessions`, `requests`, `shapings`, `units`, `reviews` and `scouts` migrations applied, and the store, `Clock`, `IdGenerator`, `EventBus`, `Logger`, `Tracer`, the four forge service tokens, the project service, the app settings service, the durable docs, the reference search service, the Input queue, the routing log, the model pools service, the tool registry, the session tokens, the tool call dispatcher, the MCP handler and the usage tokens (`UsagePort`, reports, prices, settings, retention sweep), the skill library service, the workflow packs service, the changes service, the shapings service, the reviews service, the effects dispatcher, the failed effects service, the outbox retention, the MCP library service, the dialog drafts, the item sources, the attention source, the session pool tokens, the requests service, the waiting requests adapter and the units service resolve

#### Scenario: Default attention source reports nothing
- **WHEN** the container is built from an `AppConfig` on a new data directory and the resolved attention source is asked for any project's count
- **THEN** it returns 0, because no request is waiting

#### Scenario: Attention source counts waiting requests
- **WHEN** a test wires the container with fakes, opens two questions about a started change of project `p` and asks the resolved attention source for the counts of `p` and of another project
- **THEN** it returns 2 for `p` and 0 for the other project

#### Scenario: App settings default from the home directory
- **WHEN** the container is built for the first time on a new data directory with home `/home/u`
- **THEN** the app settings service returns version 1 with `projectsRoot` `/home/u/ls_projects`

#### Scenario: Settings reach the adapters
- **WHEN** the container is built from an `AppConfig` with `storage.busyTimeoutMs` 7000 and `log.level` `warn`
- **THEN** the store connection reports a `busy_timeout` of 7000, and an `info` entry logged through the resolved `Logger` is not written while a `warn` entry is

#### Scenario: Store is closed last
- **WHEN** the built container is disposed
- **THEN** the store is closed after every other disposable app instance and further queries through it fail

#### Scenario: Container from fakes
- **WHEN** a test wires the container with a test store, `ManualClock`, `SequentialIdGenerator`, `InMemoryEventBus`, the no-op logger, the no-op tracer and the forge fakes
- **THEN** resolving `Clock` returns the `ManualClock`, resolving `IdGenerator` yields `change-1` for the first change id, and adding a project through the resolved project service records a `project.added` event on the `InMemoryEventBus`

#### Scenario: Wired item sources feed the index
- **WHEN** a test wires the container with fakes, a test store migrated with the `references` migrations and the fake item source mapping `change.created` to an upsert, and a unit on the resolved store records a `change.created` event
- **THEN** the resolved reference search service finds the item after commit

#### Scenario: Input queue from fakes
- **WHEN** a test wires the container with a test store, `ManualClock`, `SequentialIdGenerator`, `InMemoryEventBus`, the no-op logger, the no-op tracer and the forge fakes, and enqueues an Input through the resolved Input queue
- **THEN** an `input.queued` event with that input id is recorded on the `InMemoryEventBus`

#### Scenario: Tea config path reaches the forge services
- **WHEN** the container is built from an `AppConfig` whose `forge.teaConfigPaths` names a temporary tea config with login `work`
- **THEN** listing accounts through the resolved account directory includes `work`

#### Scenario: No DSN binds the no-op tracer
- **WHEN** the container is built from an `AppConfig` without `telemetry.dsn`
- **THEN** resolving `Tracer` returns the no-op tracer and no Sentry SDK module was evaluated

#### Scenario: DSN binds the Sentry adapters
- **WHEN** the container is built from an `AppConfig` with `telemetry.dsn` set and a recording SDK fake in place of the Sentry SDK
- **THEN** resolving `Tracer` returns the Sentry tracer, and disposing the container flushes the telemetry client before the store is closed

#### Scenario: Durable docs service uses the app store
- **WHEN** through the resolved durable docs service of a container built from an `AppConfig`, change A adds the product doc, change B then adds the product doc, and A's delta is applied on merge
- **THEN** B's write is refused with `spec-locked` (the default `lock` mode) and version 1 of the product is stored in `<data dir>/livespec.db`

#### Scenario: Model pools service uses the app store and limits
- **WHEN** through the resolved model pools service of a container built from an `AppConfig`, built-in provider `anthropic` is registered, `anthropic/claude-opus-5` is added to the orchestrator pool, and app settings are changed to `totalSessions` 1
- **THEN** the orchestrator pool lists the model from `<data dir>/livespec.db`, and after one `work` slot is acquired a second `work` acquire is refused naming `total`

#### Scenario: Orchestrator keys live in the data directory
- **WHEN** through the resolved model pools service of a container built from an `AppConfig`, built-in provider `anthropic` is registered and a key is set for it
- **THEN** `<data dir>/orchestrator-credentials.json` exists with mode `0600`

#### Scenario: Project and pool guard each other
- **WHEN** in a container built from an `AppConfig`, a project is added with orchestrator model `pi-ai`/`acme/none` that the pool does not list; then built-in provider `anthropic` is registered, `anthropic/claude-opus-5` is added to the pool, a project is added with `pi-ai`/`anthropic/claude-opus-5`, and that model is removed from the pool
- **THEN** the add is refused with `model-not-in-pool`, and the removal is refused with `model-in-use` naming the project

#### Scenario: Data directory from before the orchestrator providers migration
- **WHEN** the container is built on a data directory whose database ran every migration except `202612300000_pools_orchestrator_providers`, with orchestrator model `anthropic/claude-opus-5` in the pool
- **THEN** the build succeeds, `pool_orchestrator_providers` exists, and the resolved orchestrator model source answers `unknown-provider` for that model

#### Scenario: Dev fixture projects use a pool model
- **WHEN** the development fixtures seed their projects
- **THEN** the pool lists `fixture/m-1` of custom provider `fixture` (auth `api-key`, no stored key), every seeded project's orchestrator model is `pi-ai`/`fixture/m-1`, and the model source answers `no-credential` for it

#### Scenario: Data directory from before the mcp migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations, `pools` included, but not the `mcp` migrations
- **THEN** the build succeeds and `mcp_tool_calls` exists

#### Scenario: Data directory from before the dialogs migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations, `mcp`, `usage` and `skills` included, but not the `dialogs` migrations
- **THEN** the build succeeds and `dialog_drafts` exists

#### Scenario: Data directory from before the mcplibrary migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `mcplibrary` migrations
- **THEN** the build succeeds and `mcp_servers` exists

#### Scenario: Shared read tools are registered
- **WHEN** a test wires the container with fakes and lists the resolved tool registry's tools for a `verifier` binding
- **THEN** the list is `get_status`, `read_forge`, `read_item` and `search_project`

#### Scenario: Unwired status reader answers unavailable
- **WHEN** a container is wired without a status reader and a `main` session calls `get_status` through the resolved dispatcher
- **THEN** the result is `failed` with code `unavailable` and an audit row is written to `mcp_tool_calls`

#### Scenario: Default project forge reads the connected project's issue
- **WHEN** a container is wired with fakes and fake GitHub and Gitea forge factories over the forge fake and no project forge, a connection `github:github.com:octo` is connected, a project on `github.com` with that connection holds issue #1 on the forge fake, and a `main` session of that project calls `read_forge` with `{ item: "issue", number: 1 }` through the resolved dispatcher
- **THEN** the result is `ok` with issue #1

#### Scenario: Unwired project forge answers unavailable
- **WHEN** a container is wired with fakes and no project forge, a project's `connection` names an account that is not connected, and a `main` session of that project calls `read_forge` with `{ item: "issue", number: 1 }` through the resolved dispatcher
- **THEN** the result is `failed` with code `unavailable` and a message naming the connection, and the call is audited

#### Scenario: Default project forge carries the Shaping effects
- **WHEN** a container is wired with fakes and fake forge factories over the forge fake and no project forge, a connected project opens a Shaping from issue #1, submits a brief proposing one change covering #1, has its review request answered with `approve` as the user, and the effects dispatcher runs
- **THEN** issue #1 on the forge fake has the change's label and one comment

#### Scenario: Usage from fakes
- **WHEN** a test wires the container with a test store migrated with the `usage` migrations and the other fakes, records a usage record through the resolved `UsagePort`, and a unit on the resolved store records a `change.merged` event
- **THEN** the resolved usage reports list the record's cost and count the change as merged

#### Scenario: Retention sweep stops on dispose
- **WHEN** the container built with a fake scheduler is disposed
- **THEN** the retention sweep's scheduled run is cancelled before the store is closed

#### Scenario: Skill library service uses the app store and data dir
- **WHEN** through the resolved skill library service of a container built from an `AppConfig`, a folder holding skill `a` is imported and a session of a project with delivery method `flag` is prepared without a pack
- **THEN** skill `a` is stored in `<data dir>/livespec.db`, and the session's skill path is under `<data dir>/skills/`

#### Scenario: MCP library service reads variables from the process environment
- **WHEN** a container is built from an `AppConfig` with environment `{ DOCS_TOKEN: "s3cret" }`, a stdio server `docs` with command `/usr/local/bin/docs-mcp` declaring variable `DOCS_TOKEN` is added through the resolved MCP library service, an added project opts in, and a session of that project is planned
- **THEN** the plan's `docs` server carries `DOCS_TOKEN=s3cret` in its environment, and no column of `<data dir>/livespec.db` contains `s3cret`

#### Scenario: Bundled pack is installed and resolvable
- **WHEN** the container is built on a new data directory and a project with the default settings is resolved for a pin
- **THEN** the packs service returns the current version of `agent-skills`, and the skill library's pack skills port returns that pack's skills for its phases

#### Scenario: Pack switch guard is wired
- **WHEN** the container is built with a holder source that reports a holder and the project's `workflowPack` is changed to another installed pack
- **THEN** the project service refuses with `pack-switch-refused`

#### Scenario: Data directory from before the packs migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `packs` migrations
- **THEN** the build succeeds, `workflow_pack_version` exists and the bundled pack is installed

#### Scenario: Started change holds the project's pack
- **WHEN** the container is built from fakes, a change of a project is created and started, and the project's `workflowPack` is changed to another installed pack
- **THEN** the project service refuses with `pack-switch-refused` naming that change, and the packs list for the project names it as a holder

#### Scenario: Data directory from before the changes migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `changes` migrations
- **THEN** the build succeeds and the `change` table exists

#### Scenario: Data directory from before the sessions migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `sessions` migrations
- **THEN** the build succeeds and the `sessions` table exists

#### Scenario: Started change gets a main session
- **WHEN** a test wires the container with fakes and the scripted agent session adapter, registers a pool agent and model, and starts a change
- **THEN** the change records its main session as opened and the session pool lists one main session for the change

#### Scenario: Recovery waits for the origin
- **WHEN** the container is built on a data directory with a stored idle session and the MCP origin is set afterwards
- **THEN** the agent session adapter receives no resume before the origin is set and one resume after it

#### Scenario: Data directory from before the requests migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `requests` migrations
- **THEN** the build succeeds and the `request` table exists

#### Scenario: Approved Define gate lets a change leave define
- **WHEN** a test wires the container with fakes, starts a change with a spec delta in `define`, opens its Define gate through the requests service citing the change and a requirement indexed by a fake item source, and the user approves it
- **THEN** `nextPhase` moves the change to `plan`

#### Scenario: Open request shows waiting for you
- **WHEN** a test wires the container with fakes and opens a blocking question about a started change
- **THEN** the change's status is `waiting-for-you` with reason `open-request`

#### Scenario: Answer reaches the asker and clears the draft
- **WHEN** a test wires the container with fakes, opens a question asked by session `s-1`, saves a draft for it, the user answers it and the effects dispatcher runs
- **THEN** the Input queue holds one `answer` Input for `s-1` and the draft of `request:<id>` is gone

#### Scenario: Abandoning a change withdraws its requests
- **WHEN** a test wires the container with fakes, opens a question about a change and abandons the change
- **THEN** the question is withdrawn

#### Scenario: Iteration cap raises a stored Stuck request
- **WHEN** a test wires the container with fakes and a change returns past its change-iterations cap
- **THEN** the result's request id is a Stuck request listed by the requests service as waiting

#### Scenario: Disposal keeps sessions resumable
- **WHEN** a container with a live idle session is disposed
- **THEN** the session's agent process is closed, the stored session is still `idle`, and its session token resolves to nothing

#### Scenario: Data directory from before the shapings migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `shapings` migrations
- **THEN** the build succeeds and the `shaping` table exists

#### Scenario: Open Shaping holds the project's pack
- **WHEN** the container is built from fakes and a Shaping of a project is opened, and the project's `workflowPack` is changed to another installed pack
- **THEN** the project service refuses with `pack-switch-refused` naming that Shaping

#### Scenario: Approved Shaping reaches the forge through the outbox
- **WHEN** a test wires the container with fakes and a project forge over the forge fake, opens a Shaping from issue #1 of the project, submits a brief proposing one change covering #1 and answers its review request with `approve` as the user
- **THEN** the changes service lists the created change with the Shaping's id, and after the effects dispatcher runs, issue #1 has the change's label and one comment

#### Scenario: Failed forge effects are retried at the next start
- **WHEN** a Shaping is approved while the project forge answers `unavailable`, its effects reach `failed`, and the container is built again with a working project forge
- **THEN** after the dispatcher runs, the issue has its label and comment

#### Scenario: Effects dispatcher stops on dispose
- **WHEN** the built container is disposed
- **THEN** the effects dispatcher and the outbox retention are stopped before the store is closed, and a unit committed on the same store handle after disposal started calls no effect handler

#### Scenario: Any command's effect runs without the timer
- **WHEN** a test wires the container with fakes, a fake scheduler that never fires and an effect handler contribution for kind `test.ping`, starts the effects, and commits a unit through the store that enqueues one `test.ping` effect and records no event
- **THEN** the `test.ping` handler is called once and the effect is done, without the scheduler firing

#### Scenario: A duplicate effect kind fails composition
- **WHEN** a test wires the container with fakes and an effect handler contribution for a kind the Shaping forge handlers already contribute, and resolves the effects dispatcher
- **THEN** resolving fails with an error naming the kind and both contributions

#### Scenario: Failed effect is logged at error
- **WHEN** a test wires the container with a recording logger and an effect handler contribution for kind `test.fail` that always throws, a `ManualClock` and a fake scheduler, and a `test.fail` effect is committed and attempted three times with the clock advanced past each next attempt time
- **THEN** one `error` line names kind `test.fail` and its key

#### Scenario: Retry through the failed effects service runs the effect
- **WHEN** a test wires the container with fakes, a fake scheduler that never fires and an effect handler contribution for kind `test.ping`, starts the effects, a `test.ping` effect is `failed`, and the failed effects service retries it
- **THEN** `retry` resolves `true` after the handler was called, the effect is `done`, and `list` no longer returns it

#### Scenario: Retry of an effect that is not failed
- **WHEN** a test wires the container with fakes and an effect handler contribution for kind `test.ping`, a `test.ping` effect is pending and not yet due, and the failed effects service retries it and an unknown id
- **THEN** both resolve `false` and the `test.ping` handler is not called

#### Scenario: Dev fixture effect can be seeded failed
- **WHEN** the development server's container is built and the dev fixture seeds a failed effect of kind `fixture.effect`
- **THEN** the failed effects service lists it, retrying it makes it `done`, and after the fixture reset no `fixture.effect` effect remains

#### Scenario: Effects are not woken by events
- **WHEN** a test wires the container with fakes and a fake scheduler that never fires, starts the effects, inserts a pending effect directly into the outbox table outside any unit, and publishes `shaping.approved`, `reviews.changed` and `scouts.changed`
- **THEN** the effect's handler is not called

#### Scenario: Outbox retention reads the app setting
- **WHEN** a test wires the container with fakes, sets `outboxRetentionDays` to 7, holds a `done` effect last updated 8 days ago and one 6 days ago, and the outbox retention runs
- **THEN** the effect of 8 days ago has payload `null` and no last error, and the effect of 6 days ago keeps its payload

#### Scenario: Data directory from before the units migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `units` migrations
- **THEN** the build succeeds and the `unit` table exists

#### Scenario: Unit exit check is bound
- **WHEN** a test wires the container with fakes, a change in `build` has a locked plan with one unit that is not done, and the change calls `nextPhase`
- **THEN** the result is `phase-incomplete` listing `unit-not-done` for that unit

#### Scenario: Units exit check can be replaced
- **WHEN** a test wires the container with fakes and a units exit check that reports no issue, and a change in `plan` whose only unit is green on base calls `nextPhase`
- **THEN** it moves to the next phase, and without that adapter the same call is refused with `phase-incomplete`

#### Scenario: Unit item source feeds the index
- **WHEN** a test wires the container with fakes and a change in `plan` writes unit `form`
- **THEN** the resolved reference search service finds a `unit` item named `form` after commit

#### Scenario: Leaving plan locks the plan
- **WHEN** a test wires the container with fakes and a change with a written plan moves from `plan` to `build` after the app started
- **THEN** the units service reports the plan locked

#### Scenario: Data directory from before the reviews migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `reviews` migrations
- **THEN** the build succeeds and the review round table exists

#### Scenario: Review exit check is bound
- **WHEN** a test wires the container with fakes, a change in `review` has a completed whole-change round with one open finding, and the change calls `nextPhase`
- **THEN** the result is `phase-incomplete` listing `open-finding` for that finding

#### Scenario: Gates and units read the reviews
- **WHEN** a test wires the container with fakes, a change in `define` has a spec-review round with one open finding, and a Define gate is opened; and a unit of a change in `build` has an open routed finding
- **THEN** the gate is refused with `open-findings`, and the unit is `reopened` with reason `open-findings`

#### Scenario: Finding decisions resume at start
- **WHEN** a test wires the container with fakes, a finding decision was answered `new-change` before the app stopped and the answer was not recorded, and the app starts and the effects dispatcher runs
- **THEN** the finding is closed `new-change` with the created change

#### Scenario: Follow-up effect handler is registered
- **WHEN** a test wires the container with fakes and the user answers `shaping` on a finding decision
- **THEN** after the effects dispatcher runs, one Shaping with the finding as a `reference` source exists and the finding is closed `needs-shaping`

#### Scenario: Change item source feeds the index
- **WHEN** a test wires the container with fakes and creates change `per-ip-cap` through the changes service
- **THEN** the resolved reference search service finds a `change` item titled `per-ip-cap` after commit

#### Scenario: Durable docs item source feeds the index
- **WHEN** a test wires the container with fakes and a delta that adds capability `rate-limit` and requirement `Per-IP cap` is applied on merge through the durable docs service
- **THEN** the resolved reference search service finds a `requirement` item titled `Per-IP cap` after commit

#### Scenario: Living requirement is evidence
- **WHEN** a test wires the container with fakes and a question about a started change cites the merged requirement `Per-IP cap` at its version
- **THEN** the question is opened, and the same question citing a requirement id that is not living is refused
