# ui-board Specification

## Purpose

Defines the project board: the Changes list grouped by phase (Not started, the phase ids of the pinned flow, Closed with Shipped or Abandoned) and the Shapings list grouped by status, the row content and order, Start and Pause from a row, live updates through one per-project stamp, and its remote functions and request budget.

## Requirements

### Requirement: Changes list groups
The Changes view at `/projects/<id>` SHALL list every change of the project in groups, in this order:
1. `Not started`: changes that are not started.
2. One group per phase id, holding the started, open changes whose current phase has that id. The groups SHALL follow the flow order of the pinned workflow pack versions of the project's started, open changes (the pack switch guard of `workflow-packs` keeps those pins on one pack, so their version numbers are comparable):
   - the order starts as the flow of the newest readable pinned version (highest version number among the pinned versions whose flow can be read);
   - then each older readable pinned version, newest first, is walked in its own flow order, and each phase id not yet placed SHALL be placed right after the phase that precedes it in that version's flow, or before every other phase group when it has no predecessor;
   - a phase id found in no readable pinned flow SHALL come after every other phase group, ordered by id (string code-unit order).
3. `Closed`: every merged or abandoned change.

A phase group's label SHALL be its phase id with runs of `-` and `_` read as one space, empty words dropped and the first letter of each word upper-cased, the rest kept as is (`review-1` gives `Review 1`; the bundled pack's ids give `Define`, `Plan`, `Build`, `Review` and `Ship`). Two phases of the same kind SHALL be two groups. A phase group is identified by its id, so two ids with the same label, or a phase id whose label equals `Not started` or `Closed`, are still separate groups. There SHALL be no separate group for changes without a spec delta.

#### Scenario: Groups in flow order
- **WHEN** the user opens the Changes view of a project with a not-started change, a change in `build`, a change in `define` and a merged change
- **THEN** the groups shown are `Not started (1)`, `Define (1)`, `Build (1)` and `Closed (1)` in that order

#### Scenario: A change without a spec delta stays in its phase group
- **WHEN** the user opens the Changes view and a started change with no spec delta is in phase `build`
- **THEN** it is listed in the `Build` group

#### Scenario: Two phases of one kind are two groups
- **WHEN** the user opens the Changes view of a project on a pack whose flow is `define`, `build`, `review-1`, `review-2`, `ship` (both review phases of kind `review`), with one change in `review-2` and one in `review-1`
- **THEN** the groups shown are `Review 1 (1)` and `Review 2 (1)` in that order

#### Scenario: A phase only in an older pinned version keeps its place
- **WHEN** one open change is pinned to a version with phases `define`, `build`, `audit`, `ship` and is in `audit`, and another is pinned to a newer version with phases `define`, `build`, `ship` and is in `ship`
- **THEN** the groups shown are `Audit (1)` and `Ship (1)` in that order

#### Scenario: Several phases only in an older pinned version keep their order
- **WHEN** one open change is pinned to a version with phases `define`, `build`, `audit`, `sign-off`, `ship` and is in `sign-off`, another is pinned to the same version and is in `audit`, and a third is pinned to a newer version with phases `define`, `build`, `ship` and is in `build`
- **THEN** the groups shown are `Build (1)`, `Audit (1)` and `Sign Off (1)` in that order

#### Scenario: An unreadable newest version does not set the order
- **WHEN** one open change is pinned to a version that cannot be read and is in `ship`, and another is pinned to an older readable version with phases `define`, `build`, `ship` and is in `build`
- **THEN** the groups shown are `Build (1)` and `Ship (1)` in that order

#### Scenario: A phase in no readable flow is still shown
- **WHEN** an open change is in phase `legacy` and its pinned version cannot be read, and another change is in `build`
- **THEN** the groups shown are `Build (1)` and `Legacy (1)` in that order

### Requirement: Board group display
On both board views, a group with no row MUST NOT be shown, and each group header SHALL show its label and row count. `Closed`, `Approved` and `Declined` SHALL be folded by default and every other group open. The board MUST NOT offer drag and drop or any way to move a row between groups. An empty view SHALL say "No changes yet." or "No Shapings yet.".

#### Scenario: Empty groups are hidden
- **WHEN** the user opens the Changes view of a project whose only changes are in `define` and `build`
- **THEN** only the groups `Define` and `Build` are shown

#### Scenario: Closed is folded
- **WHEN** the user opens the Changes view of a project with a merged change `old-cache`
- **THEN** the `Closed (1)` group is folded and `old-cache` is not visible until the user unfolds `Closed`

### Requirement: Closed outcome
Each row in the `Closed` group SHALL show its outcome: `Shipped` for a merged change and `Abandoned` for an abandoned change. The outcome does not change the row order.

#### Scenario: Shipped and abandoned are told apart
- **WHEN** the user unfolds `Closed` in a project with merged change `old-cache` and abandoned change `dead-end`
- **THEN** the row of `old-cache` shows `Shipped` and the row of `dead-end` shows `Abandoned`

### Requirement: Shapings list groups
The Shapings view at `/projects/<id>/shapings` SHALL list every Shaping of the project in groups by derived status, in this order: `Waiting for you` (`waiting-for-you`), `Investigating`, `Discussing`, `Queued`, `Approved`, `Declined`.

#### Scenario: Shapings grouped by status
- **WHEN** the user opens the Shapings view of a project with an investigating Shaping, a Shaping in review and a declined Shaping
- **THEN** the groups shown are `Waiting for you (1)`, `Investigating (1)` and `Declined (1)` in that order, and `Declined` is folded

### Requirement: Board row content
Every row SHALL show, in one row: a dot labelled "Waiting for you" when its status is `waiting-for-you` (no dot otherwise), its name, its references, one status line, and the time since its last update. A Shaping row SHALL show the Shaping title, its sources as references (`#<n>` for an issue, `chat` for a message, the reference text otherwise) and its status as the status line.

#### Scenario: Shaping row
- **WHEN** the user opens the Shapings view and investigating Shaping `Rate limits` has issue source #12 and a chat message source
- **THEN** its row shows no dot, `Rate limits`, `#12`, `chat` and the status `investigating`

### Requirement: Change row details
A change row SHALL show the change name, the issue numbers linked to the change, by the Shapings that created or amended it or by a chat message attached to it, each once in ascending order (none when nothing links one), and a status line that lists every status reason of the change with its detail.

#### Scenario: Row shows every reason
- **WHEN** the user opens the Changes view and a started, paused change `auth-refresh` covering issue #15 has an open request "Define gate to review" and an external wait "CI running"
- **THEN** its row shows the waiting dot, `auth-refresh`, `#15` and a status line with the open request, `paused` and the external wait

#### Scenario: Issue attached from the chat
- **WHEN** the user opens the Changes view and a chat message was attached to change `per-ip-cap` naming issue #12
- **THEN** the row of `per-ip-cap` shows `#12`

### Requirement: Time since the last update
A row SHALL show the time since its last update: `just now` under 1 minute, else whole minutes rounded down as `<n>m` under 60 minutes, else whole hours rounded down as `<n>h` under 24 hours, else whole days rounded down as `<n>d`. The shown time SHALL advance while the view stays open, without a request to the server.

#### Scenario: Time advances without a request
- **WHEN** a change's latest timeline row is 59 minutes old when the Changes view opens, and the view stays open for 1 more minute
- **THEN** its row first shows `59m`, then `1h`, and no remote request is made for the clock

### Requirement: Board row order
Within every group, rows whose status is `waiting-for-you` SHALL come first, then rows by most recent update first, then by name.

#### Scenario: Waiting rows come first
- **WHEN** the user opens the Changes view of a project with started changes in `Define`: `alpha` updated first, `beta` updated second and waiting for the user, `gamma` updated last
- **THEN** the `Define` group lists `beta`, `gamma`, `alpha` in that order

### Requirement: Start from the board
A row whose change has status `ready` SHALL offer `Start`. Clicking it SHALL start the change as the user and show the row as `Starting…` until the board refreshes. A refusal SHALL show its message on the row and keep the row as it was. Rows that are not `ready` MUST NOT offer `Start`.

#### Scenario: User starts a ready change
- **WHEN** the user clicks `Start` on not-started change `per-ip-cap` with no dependency, in a project on the bundled pack
- **THEN** `per-ip-cap` leaves `Not started` and appears in `Define`, without a page reload

#### Scenario: Blocked change offers no Start
- **WHEN** the user opens the Changes view and not-started change `audit-log` depends on an unmerged change in a project with `dependencyBlock` `start`
- **THEN** the row of `audit-log` shows `blocked` with the dependency reason and offers no `Start`

#### Scenario: Refused start keeps the row
- **WHEN** a Start from the board is refused with `pack-not-installed`
- **THEN** the row shows the refusal message and stays in `Not started`

### Requirement: Pause from the board
A row whose change is started, open and not paused SHALL offer `Pause`, whatever its status. Clicking it SHALL pause the change as the user and show the row as `Pausing…` until the board refreshes. Paused, not-started and closed rows MUST NOT offer `Pause`. The board MUST NOT offer Resume or any other lifecycle action.

#### Scenario: User pauses a running change
- **WHEN** the user clicks `Pause` on started change `search-index`
- **THEN** the status line of `search-index` lists `paused`, and the row no longer offers `Pause`

#### Scenario: A waiting change can be paused
- **WHEN** the user opens the Changes view and started change `auth-refresh` waits for the user
- **THEN** its row offers `Pause` and no `Start`

### Requirement: Board updates live
While a board view is open, its rows SHALL update without a reload or polling after any event of the project of these types: `change.*`, `shaping.*`, `request.*`, `session.created`, `session.ended`, `pull-request.checks-changed`, `shipment.changed`, `verify.finished`, `unit.attempt-finished` and `message.routed`.

#### Scenario: New waiting reason appears live
- **WHEN** the Changes view is open and a request for change `auth-refresh` is opened on the server
- **THEN** the row of `auth-refresh` gains the waiting dot and moves to the top of its group without a reload

#### Scenario: Created change appears live
- **WHEN** the Changes view is open and a change is created in the project on the server
- **THEN** it appears in `Not started` without a reload

#### Scenario: Linked issue appears live
- **WHEN** the Changes view is open and a message is attached to change `per-ip-cap` naming issue #12 on the server
- **THEN** the row of `per-ip-cap` gains `#12` without a reload

#### Scenario: Shipping problem appears live
- **WHEN** the Changes view is open and the main clone of a merged change cannot be fast-forwarded on the server
- **THEN** the row of the change shows the problem without a reload

### Requirement: Board read
The board SHALL read through one `query` `getBoard(projectId)`. It returns every change row and every Shaping row of the project, already grouped and ordered, with their reasons, references, outcome, update times and allowed actions, and the versions it was read at. It SHALL be built from a fixed number of service reads, with no read per row. The flows of the pinned workflow pack versions SHALL come from one packs read given only the distinct pinned version ids of the project's started, open changes, so its cost MUST NOT depend on other installed packs or versions; with no started, open change it is still one call, given no id. An unknown or malformed project id SHALL give a 404 "Project not found".

#### Scenario: One and twenty rows
- **WHEN** the Changes view and then the Shapings view are rendered for a project with 1 change and 1 Shaping, and again for a project with 20 changes and 20 Shapings
- **THEN** each view makes the same number of remote requests for both projects

#### Scenario: Unknown project
- **WHEN** `getBoard` is called with an id that is not a project
- **THEN** it fails with 404 "Project not found"

#### Scenario: Packs read names only the pinned versions
- **WHEN** the board is read for a project with three started, open changes, two pinned to version `v2` and one to `v1`, one closed change pinned to `v0`, and other installed versions `v3` and `v4`
- **THEN** the board makes one packs service read, given exactly `v1` and `v2` in any order, and the phase groups follow the flow of `v2` with the phases only in `v1` merged as "Changes list groups" specifies

### Requirement: Board actions
`Start` and `Pause` SHALL be `command`s taking a project id and a change id, validated by a Valibot schema. A change that is not in that project MUST be refused with 404. A refusal of the lifecycle service SHALL fail with status 409 and its message. Each command SHALL refresh `getBoard(projectId)` and reconnect `watchBoard(projectId)` in the same request, and the client SHALL apply an optimistic override to the clicked row only.

#### Scenario: Change of another project
- **WHEN** `Start` is called with a project id and the id of a change of another project
- **THEN** it fails with 404 and the change is not started

#### Scenario: Single-flight refresh
- **WHEN** `Pause` is called from the board on a started change
- **THEN** the board shows the paused row after the command's response, with no separate `getBoard` request

### Requirement: Board live stream
The board SHALL hold one `query.live` per project, `watchBoard(projectId)`, which yields a short token and yields a new token after every event listed in "Board updates live". The view SHALL refresh `getBoard` when the token shows the board is stale. The stream MUST NOT stream rows, MUST ignore other projects' events, MUST resolve its services from the app scope, MUST stay open while idle and MUST stop listening when the client disconnects.

#### Scenario: Other project ignored
- **WHEN** a change event of another project is published while the board is open
- **THEN** the open board is not read again

#### Scenario: Disconnect releases the subscription
- **WHEN** the client of a `watchBoard` stream disconnects
- **THEN** the stream's event subscriptions are removed

### Requirement: Chat from the board
The project board SHALL offer a `Chat` action that opens the project chat as the `ui-chat` capability defines.

#### Scenario: Board offers Chat
- **WHEN** the user opens the project board
- **THEN** a `Chat` action is shown, and activating it opens the chat dialog over the board

### Requirement: Board rows open dialogs
A row SHALL open its item's dialog over the board: `change:<change id>` over the Changes view and `shaping:<shaping id>` over the Shapings view. It SHALL be a link to that view with the dialog in the URL, so it can be opened in a new tab.

#### Scenario: Row opens the change dialog
- **WHEN** the user clicks the row of change `auth-refresh`
- **THEN** its dialog opens over the board and the URL has `d=change:<id of auth-refresh>`

#### Scenario: Row opens the Shaping dialog
- **WHEN** the user clicks the row of Shaping `Rate limits` in the Shapings view
- **THEN** its dialog opens over the Shapings view and the URL has `d=shaping:<id of Rate limits>`
