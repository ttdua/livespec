# ui-timelines Specification

## Purpose

Defines the change, Shaping and session dialogs of the workbench: their timelines and row details, live activity, related items, the actions Pause, Resume, Interrupt, Stop and New session, and the remote functions and request budget behind them.

## Requirements

### Requirement: Change dialog
The web app SHALL register the dialog kind `change`, whose id is the change id and whose title is the change name. Its main panel SHALL show the change's derived status with its reasons, its actions and its timeline. Its related panel SHALL show the groups `Spec delta`, `Units`, `Requests`, `Review`, `Sessions`, `Origin`, `Dependencies` and the Cost group of `ui-usage`, in that order, an empty group reading "None".

#### Scenario: Change dialog opens
- **WHEN** the user opens the dialog of started change `per-ip-cap`, which is in `build`
- **THEN** the dialog shows `per-ip-cap`, its status and its timeline, and the related groups in order

#### Scenario: Cost of the change
- **WHEN** the user opens the dialog of a change whose usage is 3 USD
- **THEN** the related panel ends with the Cost group showing a total of $3.00

#### Scenario: Unknown change
- **WHEN** the user opens a URL with `d=change:<id>` for an id with no change
- **THEN** the "Not found" dialog naming `change` and that id is shown

### Requirement: Change related items
`Requests` SHALL list open requests first, then the others, newest first within each. `Dependencies` SHALL list the changes this one depends on and the changes that depend on it, told apart. `Origin` SHALL list the Shaping that created the change and the issues it covers. `Sessions` SHALL list every session of the change with its label and state, newest first.

#### Scenario: Related items are grouped
- **WHEN** the user opens the dialog of a change created by Shaping `Rate limits` covering issue 12, with an answered and a later withdrawn request, an open question, two sessions, one change it depends on and one that depends on it
- **THEN** `Requests` lists the open question first, `Origin` lists `Rate limits` and `#12`, `Sessions` lists both sessions, and `Dependencies` names both changes with their direction

### Requirement: Change timeline rows
The timeline of a change SHALL show one row per recorded timeline step in recorded order: the step, its outcome, who acted (you, agent or livespec) and the time since. A phase that was entered again SHALL be a new row with its iteration number and the reason of the return, and earlier rows MUST keep their place and content.

#### Scenario: Loop shows as new rows
- **WHEN** the user opens the dialog of a change that went `define`, `plan`, `build`, returned to `define` with reason `U3 needs a requirement change` and moved to `plan`
- **THEN** the phase rows read `Define`, `Plan`, `Build`, `Define (2)` with that reason, and `Plan (2)`, in that order, with `Build` marked `returned`

### Requirement: Phase row outcome
A phase row's outcome SHALL be `current` while the change is in it, `done` when the change moved forward from it or was merged in it, `returned` when the change went back from it, and `stopped` when the change was abandoned in it.

#### Scenario: Abandoned change
- **WHEN** a change is abandoned in `plan` and its timeline is read
- **THEN** its `Plan` row is `stopped` and the last row is `Abandoned`

### Requirement: Requests and change reviews on their phase
Each request and each whole-change review round SHALL be its own row nested under the row of the phase iteration that raised it, with its kind, its state and, when answered, the answer with your own text or the option's label. A request with no recorded phase SHALL nest under the current phase row, or under the last row when there is none. A cancelled review round, of the change or of a unit, SHALL read as cancelled and MUST NOT read as a result.

#### Scenario: Cancelled review round
- **WHEN** a whole-change review round and a review round of a unit were cancelled without findings, and the timeline is read
- **THEN** both read as cancelled, and neither as clean

#### Scenario: Gate answer on its phase
- **WHEN** the user opens the dialog of a change whose Define gate they approved
- **THEN** a row under `Define` shows the gate as approved by you

#### Scenario: Own answer is shown
- **WHEN** a question raised in `build` was answered with the text `use the socket address` and the timeline is read
- **THEN** the question's row under `Build` shows that text as the answer

### Requirement: Unit steps
Under a phase row the timeline SHALL show one line per unit with steps recorded in that phase iteration, with its steps in order and its latest outcome, and each line SHALL expand to one row per step.

#### Scenario: Unit line expands to its steps
- **WHEN** the user expands unit `client-ip` under `Build`, which was implemented, finished red, was retried, finished green, was reviewed with a finding, fixed and reviewed again
- **THEN** its rows read `implement`, `retry`, `review`, `fix` and `re-review` in that order, each with its outcome

#### Scenario: Steps stay with their build iteration
- **WHEN** a unit finished in `build` iteration 1, the change returned to `plan` and the unit was started again in `build` iteration 2
- **THEN** the first build row holds its first steps and the second build row its later ones

### Requirement: Unit step names
A unit step SHALL be named `implement` (the unit's first start), `retry` (a start after a red finish), `fix` (a start after a green finish), `review` (the first review round of a reviewer persona) or `re-review` (a later round of the same persona), with the persona when there is one. A step whose agent session is recorded, by its receipt, its review round or the fix loop's attempt, SHALL offer to open that session's dialog.

#### Scenario: Two personas review a unit
- **WHEN** a unit got one review round by the `security` persona and two by the `ui` persona, and the timeline is read
- **THEN** its steps are `review` (security), `review` (ui) and `re-review` (ui), in the order they were opened

#### Scenario: Step opens its session
- **WHEN** the user expands unit `client-ip` and activates the session of its `implement` step
- **THEN** that session's dialog opens on top

### Requirement: Units without steps
The current build row SHALL also list the units that have no step yet, with their status and, when blocked, the units they wait for. Units dropped from the plan SHALL be marked `dropped`.

#### Scenario: Blocked unit is listed
- **WHEN** a change in `build` has unit `api` running and unit `form` that depends on it, and its timeline is read
- **THEN** the `Build` row lists `form` as `blocked`, waiting for `api`

### Requirement: Expected steps
Below the last recorded row of a started, open change, the timeline SHALL show, muted and marked `expected`, each phase of the change's pinned flow after its current phase. A change that is not started or is closed SHALL show none, and so SHALL a change whose pinned flow cannot be read.

#### Scenario: Remaining phases are muted
- **WHEN** the user opens the dialog of a change in `build` on the bundled pack
- **THEN** `Review` and `Ship` are shown below the last row, marked `expected`

#### Scenario: No expected steps outside a running flow
- **WHEN** the timelines of a not-started change and of a merged change are read
- **THEN** neither has an expected row

### Requirement: Row details
Every recorded row and unit step SHALL expand in place to its brief (what the actor was given), its report (what it returned) and its documents, loaded when it is expanded. A part with no recorded data SHALL read "None". Expected rows MUST NOT expand.

#### Scenario: Row without data
- **WHEN** the user expands the `Paused` row of a change
- **THEN** its brief, report and documents each read "None"

#### Scenario: Expanded rows stay expanded
- **WHEN** the user expands `Define` in the dialog of a running change and clicks `Pause`
- **THEN** a `Paused` row appears and `Define` stays expanded

### Requirement: Row detail content
A phase row SHALL give its phase entry text as brief; a unit step its unit contract as brief, or that the contract was replaced when it was amended since, and its receipt or review findings as report. A red step's report SHALL show the part that failed: the unit's run, the merge conflict with its paths, or the run on the change branch.

#### Scenario: Red unit step shows its output
- **WHEN** the user expands a unit's `implement` step whose Verify finished red
- **THEN** it shows the unit's Verify command and files as brief, and the exit code and output of the red run as report

#### Scenario: Merge conflict is the reason
- **WHEN** a unit's own Verify was green, its merge conflicted on `x.ts`, and the details of that step are read
- **THEN** the report names the merge conflict and `x.ts`

### Requirement: Review and request row details
A review row SHALL give the reviewed commit as brief and its summary and findings as report. A request row SHALL give its ask and why now as brief and its answer with notes as report; a Shaping review closed by a changes request SHALL give the notes of that request as report.

#### Scenario: Review row shows its findings
- **WHEN** a whole-change review round recorded a `major` finding later closed as `fixed`, and the details of its row are read
- **THEN** its brief names the reviewed commit and its report lists the finding as `major` and `fixed`

#### Scenario: Notes of a changes request
- **WHEN** the user requested changes on a Shaping review with notes `split the cap`, and the details of that review's row are read
- **THEN** its report shows `split the cap`

### Requirement: Replaced documents
The spec delta, the plan and the Shaping brief are stored in their latest version only. They SHALL be shown on the latest row of the phase kind or Shaping round that produced them; an earlier such row SHALL say that its document was replaced by a later iteration and MUST NOT show the current document as its own.

#### Scenario: Earlier define row
- **WHEN** the user expands `Define` of a change that was defined again in iteration 2
- **THEN** its documents say they were replaced by a later iteration, and those of `Define (2)` list the spec delta

### Requirement: Waiting requests on rows
A request that waits for the user SHALL mark its own row and the row it is nested under as waiting for you, and SHALL be shown as a reference chip with its ask.

#### Scenario: Open question marks its row
- **WHEN** the user opens the dialog of a change in `build` with an open question raised in `build`
- **THEN** the `Build` row is marked "Waiting for you" and shows the question's chip

### Requirement: Timelines update live
While a change, Shaping or session dialog is open, its content SHALL follow the recorded state without a reload, without polling and without the "Content changed" banner, over the dialog stack's live stream. The server SHALL yield only a short version, and MUST ignore events of other projects. The Cost group is exempt: it is read when the dialog opens.

#### Scenario: New step appears live
- **WHEN** a change dialog is open and the change moves from `plan` to `build` on the server
- **THEN** a `Build` row appears and no "Content changed" banner is shown

#### Scenario: Session state follows live
- **WHEN** a change dialog is open and its main session's turn starts on the server
- **THEN** the session's state reads `running` and `Interrupt` is offered, without a reload

#### Scenario: Dependency merged while the dialog is open
- **WHEN** the dialog of a change blocked by another change is open and that change is merged on the server
- **THEN** the dialog no longer shows it as blocked and `Dependencies` shows the other change as merged

#### Scenario: Shaping progress appears live
- **WHEN** a Shaping dialog is open and its agent records progress `surveyed the rate limiter`
- **THEN** a row with that text appears

#### Scenario: No stream per dialog
- **WHEN** a change dialog, a session dialog and a Shaping dialog are open in one stack
- **THEN** the page holds the same number of live streams as with one dialog open

### Requirement: Shaping dialog
The web app SHALL register the dialog kind `shaping`, whose id is the Shaping id and whose title is the Shaping title. Its main panel SHALL show the derived status, its actions, its timeline, its findings, its thread and, once closed, its outcome. Its related panel SHALL show the groups `Sources`, `Related issues`, `Findings`, `Sessions` and `Changes`, in that order.

#### Scenario: Shaping dialog opens
- **WHEN** the user opens the dialog of Shaping `Rate limits`, which has issue source 12, one confirmed finding with evidence `src/limits/check.ts:12` and a running session
- **THEN** it shows its status, the finding as `confirmed` with that evidence, the source `#12` and the session

#### Scenario: Outcome links the changes
- **WHEN** the user opens the dialog of an approved Shaping that created `login-hardening`
- **THEN** its outcome and its `Changes` group show `login-hardening` as a reference that opens the change dialog

### Requirement: Shaping timeline
The timeline of a Shaping SHALL show one row per recorded Shaping step in recorded order, with who acted and when. Each brief and each request-changes round SHALL be its own row, a round above 1 carrying its number, and a changes request or a decline its note or reason. A Shaping shows no expected rows.

#### Scenario: Request-changes round is a new row
- **WHEN** the user opens the dialog of a Shaping whose brief got a changes request `split the cap` and a second brief
- **THEN** the rows show the first brief, the changes request with `split the cap`, and the second brief marked round 2, in that order

### Requirement: Shaping thread
The Shaping dialog SHALL show the messages of the Shaping's chat thread, oldest first, with author and time, loading older ones on request, and SHALL offer `Open chat`, which opens the project chat. It MUST NOT offer a message box.

#### Scenario: Thread is read in the dialog
- **WHEN** the user opens the dialog of a Shaping with two thread messages, in a project with other messages
- **THEN** only the two thread messages are shown, with `Open chat` and no message box

### Requirement: Session dialog
The web app SHALL register the dialog kind `session`, whose id is the session id, titled by its label. It SHALL show the session's role, state, agent, model, effort and run time, its activity and its Inputs, and in its related panel the change or Shaping it works for. A session that waits after an interrupt SHALL say that it waits for your message. A `session` reference chip SHALL open it.

#### Scenario: Session opens from the change
- **WHEN** the user clicks the main session in the `Sessions` group of a change dialog
- **THEN** the session dialog opens on top with its role `main`, state, model and effort

### Requirement: Session labels
A session's label SHALL be its role, followed by the unit name when a unit step or an attempt of the fix loop names the session, or by the first line of its task for a scout. An internal task id MUST NOT be shown. The session dialog's label SHALL be read when the dialog's item is read.

#### Scenario: Labels of sessions
- **WHEN** a change has its main session, an implementer session recorded on the receipts of unit `client-ip` and a scout asked `Survey the rate limiter`, and its related items are read
- **THEN** their labels are `main`, `implementer · client-ip` and `scout · Survey the rate limiter`

### Requirement: Session activity
The session dialog SHALL show the session's activity in order: agent messages, tool calls with their status, edited files with their diffs, output, warnings, permission answers and effort changes. Diffs and output SHALL be folded by default, showing each file's path with its added and removed line counts, and SHALL load when unfolded. Content that was cut SHALL say so. All agent content SHALL be plain text, never HTML.

#### Scenario: Diff of an edited file
- **WHEN** the user unfolds a completed edit of `src/net/client-ip.ts` in a session's activity
- **THEN** the removed and added lines of that file are shown

#### Scenario: Activity arrives live
- **WHEN** a session dialog is open and the agent sends a message and completes a tool call
- **THEN** both appear at the end of the activity without a reload

#### Scenario: Markup in agent output
- **WHEN** an agent message holds `<img src=x onerror=alert(1)>`
- **THEN** the characters are shown and no element is created

### Requirement: Activity pages
The session dialog SHALL load the newest 50 activity rows and older ones, 50 at a time, on request. New activity SHALL read only the newest page. When the newest page does not overlap the rows already shown, the dialog SHALL show the newest page and offer the older ones, and MUST NOT show rows as adjacent that are not.

#### Scenario: Older activity loads on request
- **WHEN** the user opens a session with 120 activity rows and activates `Load older`
- **THEN** the newest 100 rows are shown in order

#### Scenario: Burst larger than a page
- **WHEN** rows 71 to 120 are shown and 80 rows arrive before the next read
- **THEN** rows 151 to 200 are shown, older rows are offered, and no shown list skips a row

### Requirement: Session Inputs
The session dialog SHALL list the session's Inputs in order with their class, the first line of their text, their state (`queued`, `delivered`, `read` or `acknowledged`) and, when acknowledged, the agent's line. An Input SHALL expand to its full text.

#### Scenario: Input states
- **WHEN** the user opens a session with one read, one acknowledged and one queued Input
- **THEN** the three are listed in order with those states, the acknowledged one with its line

### Requirement: Pause and resume a change
The change dialog SHALL offer `Pause` for a started, open change that is not paused and `Resume` for a paused one, and neither for a change that is not started or is closed.

#### Scenario: Pause from the dialog
- **WHEN** the user clicks `Pause` in the dialog of a running change
- **THEN** the change shows `paused`, a `Paused` row by you is added, and `Resume` is offered instead of `Pause`

#### Scenario: Resume from the dialog
- **WHEN** the user clicks `Resume` in the dialog of a paused change
- **THEN** a `Resumed` row is added and `Pause` is offered again

### Requirement: Interrupt a change
The change dialog SHALL offer `Interrupt` only while the change's main session runs a turn. It SHALL cancel that turn at once and stop the change's running subagents, and the dialog's action MUST be refused when the main session runs no turn.

#### Scenario: Interrupt stops the turn
- **WHEN** the user clicks `Interrupt` while the main session and an implementer session run
- **THEN** the main session is `idle` and waits for your message, the implementer session is `closed`, an `Interrupted` row is added, and `Interrupt` is no longer offered

#### Scenario: Interrupt without a running turn
- **WHEN** `Interrupt` is sent from the dialog of a change whose main session is `idle`
- **THEN** it is refused with status 409 and no `Interrupted` row is recorded

### Requirement: New session of a change
The change dialog SHALL offer `New session` for a started, open change, after a confirmation. It SHALL replace the main session, or open one when the change has none. For a paused change the confirmation SHALL say that the new session starts after `Resume`.

#### Scenario: Main session is replaced
- **WHEN** the user clicks `New session` in the dialog of a started change and confirms
- **THEN** `Sessions` lists a new `main` session, the previous one is `closed`, and a row for the new session is added

#### Scenario: Missing main session is opened
- **WHEN** `New session` is sent for a started change with no main session
- **THEN** its main session is opened and the change no longer shows the reason that it is missing

### Requirement: New session of a Shaping
The Shaping dialog SHALL offer `New session` only for an active Shaping without a pending or live Shaping session. It SHALL open the next session, also after repeated failures stopped the automatic ones, and MUST be refused, with the reason, while one is pending or live or when none could be opened. The dialog SHALL offer neither `Pause` nor `Interrupt`.

#### Scenario: Shaping session after repeated failures
- **WHEN** the user clicks `New session` in the dialog of an active Shaping whose last three sessions failed
- **THEN** `Sessions` lists a new session and `New session` is no longer offered

#### Scenario: Shaping with a live session
- **WHEN** a new session is requested for an active Shaping whose session is `idle`
- **THEN** it is refused with status 409 and no session is opened

### Requirement: Stop a subagent
The dialog of a `scout`, `implementer`, `reviewer` or `verifier` session that is pending or live SHALL offer `Stop`, after a confirmation, which closes that session only and does not count as a failed attempt. Stopping a session that already ended SHALL change nothing and succeed. A `main` or `shaping` session MUST NOT offer it, and the server MUST refuse it for them.

#### Scenario: Stop closes the subagent
- **WHEN** the user clicks `Stop` in the dialog of a running scout session and confirms
- **THEN** the session is `closed` and the main session keeps running

#### Scenario: Main session cannot be stopped
- **WHEN** a stop is sent for a `main` session
- **THEN** it is refused with status 409 and the session keeps its state

### Requirement: Refused actions
A refused action SHALL show its reason in the dialog, keep the dialog's state and offer the actions that apply now. A second click while an action runs MUST NOT send it again.

#### Scenario: Change closed meanwhile
- **WHEN** a change is merged while its dialog still offers `Pause`, and `Pause` is sent
- **THEN** the dialog shows why it was refused and offers no action

### Requirement: Timeline page links
`/projects/<id>/changes/<change id>` and `/projects/<id>/shapings/<shaping id>` SHALL lead to the project's Changes or Shapings view with that item's dialog open. An item that is not in that project SHALL give a 404 page.

#### Scenario: Old change link opens the dialog
- **WHEN** the user opens `/projects/<id>/changes/<change id>` of an existing change
- **THEN** the board is shown with the change's dialog open

#### Scenario: Item of another project
- **WHEN** `/projects/<id>/changes/<change id>` is opened with the id of a change of another project
- **THEN** the response status is 404

### Requirement: Timeline remote functions
The feature SHALL read a timeline through one `query` `getTimeline(ref)`, row details through the shell's `getItem`, activity through a paged `query` `getActivity` and one row's detail through `getActivityDetail`, Inputs through `getSessionInputs` and a thread through `getThread`. It MUST NOT add a `query.live`, and every argument MUST have a Valibot schema.

#### Scenario: Malformed argument
- **WHEN** `getActivity` is called with an argument it does not take, such as a limit, or with a malformed session id
- **THEN** the call is refused and no session is read

### Requirement: Timeline action functions
The actions SHALL be `command`s that take ids only, act as the user, answer 404 for an unknown item and 409 with the service's message for a refusal, and in the same request set the timeline and the dialog's item and reconnect the dialog stack's stream.

#### Scenario: Action updates in the same request
- **WHEN** `Pause` is sent from an open change dialog
- **THEN** the response carries the new timeline and dialog item, and no separate `getTimeline` or `getItem` request follows

#### Scenario: Unknown item
- **WHEN** `Pause` is sent with an id that is no change
- **THEN** it fails with status 404

### Requirement: Timeline request budget
Opening a change, Shaping or session dialog SHALL make the same number of remote requests and of module service reads whatever its number of rows, units, reviews, requests and sessions, plus at most one reference batch and one forge batch and, when it shows forge items without a copy or with an old one, one refresh request per 100 items. Expanding a row SHALL make one further request, plus at most those batches and that refresh.

#### Scenario: Small and large timeline
- **WHEN** the dialog of a change with 3 steps and 1 unit is opened, and the dialog of a change with 60 steps, 20 units, 40 reviews and 10 sessions
- **THEN** both make the same number of remote requests and of service reads

### Requirement: Agent progress rows
A `progress` step of a change SHALL read `Progress`, `Ready` or `Blocked` by its mark, with the agent's text as its note, and a `document-written` step SHALL read `Change document written`.

#### Scenario: Progress of the main agent
- **WHEN** the user opens the dialog of a change whose agent reported `spec drafted` as progress and then `waiting for the approval` as ready
- **THEN** the timeline ends with a row `Progress` noting `spec drafted` and a row `Ready` noting `waiting for the approval`
