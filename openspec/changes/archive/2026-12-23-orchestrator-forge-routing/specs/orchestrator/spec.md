## ADDED Requirements

### Requirement: Sources of a shaped message
A message added to a Shaping SHALL give these sources, in this order: the message as a `message` source with version `1` and its text as content; then one source for each distinct issue or pull request chip of the message, in order. The application SHALL read each chip's item from the project's forge. A chip whose id is not a positive integer SHALL give no source.

#### Scenario: Issue chip becomes a source with its body
- **WHEN** `msg-5` with a chip of issue 12, titled `Per-IP cap` with body `Limit requests per IP` on the forge, is routed `shape` with title `Rate limits`
- **THEN** the new Shaping has the source `message msg-5` with the message text as content, then issue source #12 titled `Per-IP cap` with content `Limit requests per IP`

### Requirement: Source of a forge item
An issue SHALL become an `issue` source with its number, its title, and its body as content, left out when empty. When the message's named issues are given and do not hold it, it SHALL become a `reference` source with ref `issue/<number>` instead, so approving the Shaping writes nothing on an issue named only for comparison.

#### Scenario: Issue named for comparison is a reference
- **WHEN** a message `fix #12 like #7` with chips of issues 12 and 7 is routed `shape` with a title and issues `[12]`
- **THEN** the Shaping has issue source #12 and `reference` source `issue/7`, and no `issue` source #7

### Requirement: Reference source of a forge item
A pull request SHALL become a `reference` source with ref `pull-request/<number>`. A `reference` source of an issue or pull request SHALL have as content the title and, when not empty, the body.

#### Scenario: Pull request chip becomes a reference source
- **WHEN** a message with a chip of pull request 30, titled `Add cap`, is routed `shape`
- **THEN** the Shaping has a `reference` source `pull-request/30` whose content starts with `Add cap`, and no `issue` source

### Requirement: Version of a forge source
The version of a source read from the forge SHALL be the first 16 hexadecimal characters of a SHA-256 hash of the title and body, so it changes exactly when one of them changes. Content over 20 000 characters SHALL be cut to that length, the last character being `…`.

#### Scenario: Edited issue is a new version
- **WHEN** issue 12 is a source of open Shaping `sh1`, its body is edited on the forge, and another message with its chip is routed `shape` to `sh1`
- **THEN** `sh1` lists issue #12 once, with the new body and another version

#### Scenario: Unchanged issue is not added again
- **WHEN** issue 12 is a source of `sh1` and another message with its chip is routed `shape` to `sh1` while the issue is unchanged
- **THEN** `sh1` gains the message as a source and no new version of issue #12

#### Scenario: Long body is cut
- **WHEN** a message with a chip of an issue whose body has 20 001 characters is routed `shape`
- **THEN** the source's content is the first 19 999 characters followed by `…`

### Requirement: Forge failures while shaping
Every chip SHALL be read before anything is stored. When a read fails, the routing MUST be refused with the forge's code and MUST open no Shaping, add no source and record nothing. A message without an issue or pull request chip MUST NOT read the forge.

#### Scenario: Unavailable forge creates nothing
- **WHEN** a message with chips of issues 12 and 15 is routed `shape` with a title and the forge answers `unavailable` for issue 15
- **THEN** the result is `failed` with `unavailable`, no Shaping exists and the message has no routing record

#### Scenario: Message without a chip does not need the forge
- **WHEN** the forge is unavailable and a message without an issue or pull request chip is routed `shape` with a title
- **THEN** the Shaping is opened

### Requirement: Limits of the forge read
The title, the target and the number of chips SHALL be checked before the forge is read. A message with more than 20 distinct issue and pull request chips MUST be refused with `invalid-routing`. Reading the chips of one message MUST take at most 10 seconds in total; after that the read SHALL count as `unavailable`.

#### Scenario: Too many chips
- **WHEN** a message with chips of 21 issues is routed `shape`
- **THEN** the result is `failed` with `invalid-routing` and the forge was not read

#### Scenario: Forge that does not answer
- **WHEN** a message with a chip of issue 12 is posted in the thread of open Shaping `sh1` and the forge never answers
- **THEN** after 10 seconds the message is handed to the orchestrator as top-level and `sh1` is unchanged

#### Scenario: Closed target is refused before the forge is read
- **WHEN** the forge is unavailable and a message with a chip is routed `shape` to a declined Shaping
- **THEN** the result is `failed` with `shaping-not-found`

### Requirement: Forge read of a repeated routing
When a message without a routing record is already held by the target Shaping, the forge MUST NOT be read and only the routing is recorded; a message routed again SHALL always be read for.

#### Scenario: Replay after the sources were stored
- **WHEN** a reply with a chip of issue 12 in the thread of `sh1` was stored as a source, the process stopped before its routing was recorded, and the runtime starts while the forge is unavailable
- **THEN** the message's routing record is `shape` and `sh1` is unchanged

#### Scenario: Routed back to the same Shaping
- **WHEN** a message with a chip of issue 12, routed `shape` to `sh1` with issues `[]`, is redirected by the user to a change and then back to `sh1`
- **THEN** `sh1` has issue #12 as an `issue` source

### Requirement: Named issues of a message
`route_message` MAY name in `issues` the issues the request asks to handle. Each MUST be an issue chip of the message, else the call is refused with `invalid-routing`. The routing entry SHALL store them for every decision.

#### Scenario: Only named issues are linked
- **WHEN** a message `fix #12 like #7` with chips of issues 12 and 7 is routed `attach` to change `c1` with issues `[12]`
- **THEN** `c1` is linked to issue 12 and not to issue 7

#### Scenario: Issue outside the message is refused
- **WHEN** a message with a chip of issue 12 is routed with issues `[13]`, and another with a chip of pull request 30 with issues `[30]`
- **THEN** both results are `failed` with `invalid-routing` and nothing is recorded

### Requirement: Named issues of a message routed again
When a message is routed again without `issues`, by the tool, by a user redirect or by the application, the new entry SHALL keep the issues of the current one; a given list, also an empty one, SHALL replace them. An empty list says that no issue is to be handled and SHALL be kept apart from no list. A reply in a thread that the application routes names none.

#### Scenario: User redirect keeps the named issues
- **WHEN** a message routed `reply` with issues `[12]` is redirected by the user to change `c1`
- **THEN** `c1` is linked to issue 12

#### Scenario: Named issues survive an answer
- **WHEN** a message routed `attach` to `c1` with issues `[12]` is redirected by the user to `reply`, answered by the orchestrator without `issues`, and then redirected by the user to change `c2`
- **THEN** `c2` is linked to issue 12 and `c1` is not

### Requirement: Links of a message routed elsewhere
Routing an attached message to another change, a Shaping or an answer SHALL remove its issue links to the change it leaves, unless that change is closed. A hand-back alone MUST NOT remove a link; the next routing does.

#### Scenario: Redirect takes the link back
- **WHEN** a message attached to open change `c1` with issues `[12]` is redirected to `shape`
- **THEN** `c1` is not linked to issue 12

#### Scenario: Hand-back keeps the link until the message is routed
- **WHEN** a message attached to open change `c1` with issues `[12]` is handed back, and the orchestrator then routes it `attach` to `c2`
- **THEN** after the hand-back `c1` is linked to issue 12, and after the routing only `c2` is

#### Scenario: A closed change keeps its links
- **WHEN** a message attached to change `c1` with issues `[12]` is redirected to change `c2` after `c1` was merged
- **THEN** both `c1` and `c2` are linked to issue 12

### Requirement: Issue label of a linked change
For every link added or removed, the application SHALL bring the label `livespec:<change name>` of that issue in line with the state at that time. When a routing or an approved Shaping links the issue to the change, it SHALL create the label when missing and add it to the issue; otherwise it SHALL remove the label. It MUST NOT write a comment.

#### Scenario: Attach labels the issue
- **WHEN** a message is routed `attach` to change `per-ip-cap` with issues `[12]` and the effects run
- **THEN** issue 12 has the label `livespec:per-ip-cap` and no new comment

#### Scenario: Redirect removes the label
- **WHEN** that message is then redirected to `reply` and the effects run
- **THEN** issue 12 does not have the label

#### Scenario: Another link keeps the label
- **WHEN** two messages are attached to `per-ip-cap` with issues `[12]`, one of them is redirected to `reply`, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Approved Shaping keeps the label
- **WHEN** a message attached to `per-ip-cap` with issues `[12]` is redirected to `reply` after an approved Shaping covered issue 12 with that change, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Late effects end in the last state
- **WHEN** the forge is unavailable while a message is attached with issues `[12]` and redirected to `reply`, and both effects run after the forge is back
- **THEN** issue 12 does not have the label

### Requirement: Limits of the issue label
The application MUST remove only a label it added itself, and MUST NOT touch the issue when the change is closed or unknown. A failing forge call SHALL be retried and MUST NOT undo the routing. Removing the label of an issue the forge does not know SHALL count as done.

#### Scenario: Closed change is left alone
- **WHEN** a message attached to `per-ip-cap` with issues `[12]` is redirected to `reply` after the change was merged, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Label that was there before stays
- **WHEN** issue 12 already has the label `livespec:per-ip-cap`, a message is attached to that change with issues `[12]` and later redirected to `reply`, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Stop after the label was written
- **WHEN** the process stops after the label was added and before the effect was marked done, the effect runs again, and the message is then redirected to `reply`
- **THEN** issue 12 does not have the label

#### Scenario: Unavailable forge does not undo the attach
- **WHEN** the forge is unavailable and a message is routed `attach` with issues `[12]`
- **THEN** the message is attached, the link is stored and the label effect is due again

### Requirement: Issue label logs
A failure of the label effect SHALL carry the forge's code only, and its logs MUST carry ids, issue numbers and codes only, never an issue title or body.

#### Scenario: Failed label names the code
- **WHEN** the forge answers `unauthorized` to the label write
- **THEN** the effect's error names `unauthorized` and no log holds the issue's title

## MODIFIED Requirements

### Requirement: Orchestrator package
The workspace SHALL contain `@livespec/orchestrator` at `packages/orchestrator` with a root entry (domain rules, service and port types), a `./server` entry (migrations of module `orchestrator`, SQLite repositories, services and tools), a `./runtime` entry (the pi-durable runtime, the orchestrator model source types and the isolated auth context) and a `./testing` entry (in-memory repositories, a fake model source over a scripted model, the repository contract suite). Importing the root or the `./server` entry MUST NOT load any `@earendil-works/*` module; only the composition root SHALL import the `./runtime` entry.

#### Scenario: Entries resolve
- **WHEN** the root, `./server`, `./runtime` and `./testing` entries of `@livespec/orchestrator` are imported
- **THEN** each import succeeds

#### Scenario: Server entry does not load pi-durable
- **WHEN** a fresh process imports only `@livespec/orchestrator/server`
- **THEN** no module of `@earendil-works/pi-durable` or any other `@earendil-works/*` package is loaded

#### Scenario: Only the composition root imports the runtime
- **WHEN** the repository guard scans `apps/` and `packages/`
- **THEN** every import of `@livespec/orchestrator/runtime` is in `apps/web/src/lib/server/composition/` or in tests

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `orchestrator` migration module
- **THEN** the chat message, chat reference, conversation, own-request and issue label tables exist and the migration is recorded under the `orchestrator` module

### Requirement: Thread replies
A user message in the thread of a change that is not closed SHALL be forwarded to that change by the application without the model and recorded as `attach` to it with reason `reply in thread`, the whole text as the only evidence and the Input when one was enqueued. A message in the thread of an open Shaping SHALL be added to it with the sources Sources of a shaped message defines, without tags, and recorded as `shape` with reason `reply in thread`. A message whose thread change is closed, or whose Shaping is approved or declined, or whose forwarding or forge read is refused, SHALL be handed to the orchestrator as top-level. A thread message routed by the application MUST NOT be submitted to the conversation. A thread message stored but not routed when the process stopped SHALL be routed when the runtime starts. Finding those messages at start MUST read the chat store in pages of at most 100 messages and check against the routing log only the messages not yet known to be routed, so the number of store queries per page is fixed and, once a start has seen a thread reply routed, later starts run no query for it.

#### Scenario: Reply under a started change is forwarded verbatim
- **WHEN** change `c1` is started with main session `s1` and the user posts `use 429 not 503` in its thread
- **THEN** `s1` has one queued `instruction` Input whose text is exactly `use 429 not 503`, the message's routing record is `attach` to `c1` with that Input, and the conversation received no input

#### Scenario: Reply under a change not started amends its context
- **WHEN** change `c2` is not started and the user posts `cover the CLI too` in its thread
- **THEN** `c2`'s context notes end with `cover the CLI too`, no Input is enqueued, and the routing record is `attach` to `c2`

#### Scenario: Reply under a closed change goes to the orchestrator
- **WHEN** change `c3` is merged and the user posts in its thread
- **THEN** no routing record is written by the application and the message is handed to the orchestrator as top-level

#### Scenario: Thread reply after a restart
- **WHEN** a thread reply to started change `c1` is stored and the process stops before it is routed, and the runtime starts again
- **THEN** `c1`'s main session holds one Input for it and it has one routing record

#### Scenario: Restart cost does not grow with routed replies
- **WHEN** a project holds 1 routed thread reply, and then 1 000 routed thread replies, and one unrouted thread reply each time, and the runtime starts
- **THEN** the unrouted reply is routed both times, and the start after the replies were routed runs the same number of store queries in both cases

#### Scenario: Crash between the routing and the restart
- **WHEN** a thread reply has its routing record and its Input, the process stopped right after the routing log stored the record and before the orchestrator stored that it was routed, and the runtime starts twice
- **THEN** neither start adds an Input or a routing for it, and the second start runs the same number of store queries as a start with no thread reply

#### Scenario: Reply with an issue in a Shaping's thread
- **WHEN** the user posts a message with a chip of issue 12 in the thread of open Shaping `sh1`
- **THEN** `sh1` lists the message and issue #12 with its body, both without tags, and the message's routing record is `shape`

#### Scenario: Reply in a Shaping's thread while the forge fails
- **WHEN** the forge is unavailable and the user posts a message with a chip of issue 12 in the thread of `sh1`
- **THEN** `sh1` is unchanged and the message is handed to the orchestrator as top-level

### Requirement: Routing tool
`route_message` SHALL take `messageId`, `decision` (`reply`, `command`, `attach` or `shape`), `reason` (1 to 500 characters), `evidence` (1 to 10 quotes of 1 to 500 characters), `target` (a reference text; required for `attach`, optional for `shape`), `title` (1 to 120 characters; required for `shape` without a target), `issues` (optional, 0 to 20 distinct issue numbers, see Named issues of a message) and `tags` (optional, distinct capability tags, used by `shape` only). It MUST refuse with `message-not-found` a message that is not a user message of the project and with `invalid-routing` a quote that does not occur in the message text. `reply` and `command` SHALL only record the routing.

#### Scenario: Evidence must quote the message
- **WHEN** `route_message` is called for `msg-1` with text `pause per-ip-cap` and evidence `["stop everything"]`
- **THEN** the result is `failed` with `invalid-routing` and nothing is recorded

#### Scenario: Orchestrator message cannot be routed
- **WHEN** `route_message` is called for a message posted by the orchestrator
- **THEN** the result is `failed` with `message-not-found`

#### Scenario: Unknown tag is refused
- **WHEN** `route_message` is called with tags `["cooking"]`, and then with tags `["backend", "backend"]`
- **THEN** both results are `invalid` and nothing is recorded

### Requirement: Routing once
A call of `route_message` for a message marked handed back SHALL be handled as in Hand-back, even when the decision and target equal its current routing. For any other message that already has a routing record, it SHALL answer `ok` with the stored record when the requested decision and target equal its current routing and `issues` is left out or holds the same numbers, so a replayed call succeeds, and MUST otherwise be refused with `already-routed`, except for a handed-back message (see Hand-back).

#### Scenario: Different second routing is refused
- **WHEN** `msg-1` is routed `reply` and then `route_message` is called for it with `shape`
- **THEN** the second call is `failed` with `already-routed`

#### Scenario: Replay after a crash
- **WHEN** an `attach` of `msg-4` to `c1` stored its Input and its routing, the process stopped before the tool result was stored, and the call runs again
- **THEN** the result is `ok` with the stored record, the session holds one Input for `msg-4`, and the message has one routing record

#### Scenario: Replay after the Input but before the routing
- **WHEN** an `attach` of `msg-4` to `c1` stored its Input, the process stopped before the routing was recorded, and the call runs again
- **THEN** the session holds one Input for `msg-4` and the message has one routing record with that Input

#### Scenario: Different issues are refused
- **WHEN** a message routed `attach` to `c1` without issues is routed `attach` to `c1` again with issues `[12]`
- **THEN** the second call is `failed` with `already-routed` and `c1` is not linked to issue 12

### Requirement: User redirect effects
`attach` SHALL forward the message as Forwarding a message to a change defines; `shape` SHALL add it as Shape routing defines, a new Shaping with key `redirect:<projectId>:<messageId>:<n>` (`n` the routing attempt number), without tags. For a redirect to `shape`, an empty list of named issues SHALL count as no list, so the issues of the message become `issue` sources that a brief can cover. A refusal SHALL be returned with its code and store nothing. A redirect clears a hand-back mark and does not withdraw an earlier Input.

#### Scenario: Redirect a reply to a started change
- **WHEN** `msg-3`, routed `reply`, is redirected by the user to started change `c1` with main session `s1`
- **THEN** `s1` has one `instruction` Input with the message text and key `chat:p1:msg-3:2`, and the current routing of `msg-3` is `attach` to `c1`

#### Scenario: Redirect to a change not started
- **WHEN** `msg-4`, routed `reply`, is redirected to not-started change `c2`
- **THEN** `c2`'s context notes end with the message text and the current routing is `attach` to `c2`

#### Scenario: Redirect to a new Shaping
- **WHEN** `msg-5`, routed `attach` to `c1`, is redirected to a new Shaping titled `Per-user limits`
- **THEN** one Shaping `Per-user limits` exists with source `message msg-5`, the current routing of `msg-5` is `shape`, and the Input enqueued to `c1` is unchanged

#### Scenario: Redirect to an open Shaping
- **WHEN** `msg-9`, routed `reply`, is redirected to open Shaping `sh1`
- **THEN** `sh1` lists source `message msg-9` and the current routing is `shape`

#### Scenario: Closed change is refused
- **WHEN** a routed message is redirected to a merged change
- **THEN** the result is `change-closed` and the routing is unchanged

#### Scenario: Unknown targets are refused
- **WHEN** a routed message is redirected to a change of another project, and then to a declined Shaping
- **THEN** the results are `change-not-found` and `shaping-not-found` and the routing is unchanged

#### Scenario: Redirect to a Shaping carries the issue
- **WHEN** a message with a chip of issue 12, routed `reply`, is redirected by the user to a new Shaping
- **THEN** the Shaping has the message and issue #12 with its body as sources, without tags

#### Scenario: User shapes an issue the orchestrator set aside
- **WHEN** a message with a chip of issue 12, routed `reply` with issues `[]`, is redirected by the user to a new Shaping
- **THEN** the Shaping has issue #12 as an `issue` source

#### Scenario: Redirect to a Shaping while the forge fails
- **WHEN** the forge is unavailable and that message is redirected to a new Shaping
- **THEN** the result is `unavailable`, no Shaping exists and the routing is unchanged

### Requirement: Attach routing
`route_message` with `attach` SHALL resolve `target` to a change of the project (otherwise `change-not-found`), forward the message to it, and record the routing with the change, the named issues and, when one was enqueued, the Input. The issue links SHALL be stored with the routing in one transaction. The forwarded text MUST NOT gain text read from the forge. A refused forward SHALL be returned with its code and nothing recorded.

#### Scenario: Attach records the Input
- **WHEN** `msg-4` is routed `attach` to change `c1`, started with main session `s1`
- **THEN** `s1` has one `instruction` Input with the message text and the routing record of `msg-4` is `attach` to `c1` with that Input

#### Scenario: Closed change is refused
- **WHEN** a message is routed `attach` to a merged change
- **THEN** the result is `failed` with `change-closed`, no Input is enqueued and no routing is recorded

#### Scenario: Attach to a change not started links its issues
- **WHEN** a message is routed `attach` to not-started change `c2` with issues `[12]`
- **THEN** `c2`'s context holds the message text once and `c2` is linked to issue 12

#### Scenario: Refused attach links nothing
- **WHEN** a message is routed `attach` to a merged change with issues `[12]`
- **THEN** the result is `failed` with `change-closed` and no link is stored

### Requirement: Shape routing
`route_message` with `shape` SHALL, when `target` names an open Shaping of the project, add the message's sources to it (see Sources of a shaped message); otherwise it SHALL open a Shaping with `title`, those sources and idempotency key `route:<projectId>:<messageId>`. Every source the call adds SHALL carry the given `tags`, or none when they are left out. A target that is not an open Shaping of the project MUST be refused with `shaping-not-found`; Shapings refusals SHALL be returned with their code and nothing recorded. A replayed call SHALL add no duplicate source, since the Shapings service skips a source equal in kind, reference and version.

#### Scenario: New Shaping from a message
- **WHEN** `msg-5` is routed `shape` with title `Rate limits for the API`
- **THEN** one Shaping titled `Rate limits for the API` exists with source `message msg-5` version `1`, and the routing record of `msg-5` is `shape`

#### Scenario: Add to an open Shaping
- **WHEN** `msg-6` is routed `shape` with target the open Shaping `sh1`
- **THEN** `sh1` lists source `message msg-6` and no new Shaping is opened

#### Scenario: Tags reach every source
- **WHEN** a message with a chip of issue 12 is routed `shape` with a title and tags `backend` and `security-review`
- **THEN** the message source and the issue source both carry `backend` and `security-review`

### Requirement: Project status for the orchestrator
The package SHALL provide a status reader for a project subject that returns the project (kind `project`, its id and `owner/name` as title), its open requests, and as units its changes that are not closed and its open Shapings, each with its derived status and, when it has any, its issue numbers in ascending order: for a change the issues linked to it by a routing or an approved Shaping, for a Shaping its issue sources; phase and status are empty and allowed actions are none. The composition root SHALL answer `get_status` of orchestrator bindings with it, reading the changes through the changes service's open change read, so it MUST run a fixed number of store queries whatever the number of closed changes.

#### Scenario: Status of the project
- **WHEN** project `p1` has a started change, a merged change, an open Shaping and one open question, and the orchestrator calls `get_status`
- **THEN** the result holds the project, the started change and the open Shaping with their statuses, the question, and not the merged change

#### Scenario: Closed changes add no query
- **WHEN** a project has 2 open changes and 1 closed change, and then the same open changes and 50 closed changes, and the orchestrator calls `get_status` each time
- **THEN** both results hold the same units and both calls run the same number of store queries

#### Scenario: Status names the issues being handled
- **WHEN** an open Shaping has issue sources #15 and #12, change `c1` is linked to issue 7 by an attached message, change `c2` has no issue, and the orchestrator calls `get_status`
- **THEN** the Shaping's unit has issues `[12, 15]`, `c1`'s has `[7]` and `c2`'s has none
