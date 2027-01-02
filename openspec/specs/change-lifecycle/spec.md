# change-lifecycle Specification

## Purpose

TBD

## Requirements

### Requirement: Changes package
The repository SHALL contain the workspace package `@livespec/changes` at `packages/changes`, following the workspace package conventions, with a root entry (domain types and rules, service, ports, migrations, SQLite repository), `@livespec/changes/fakes` (in-memory repository and fakes of every port) and `@livespec/changes/testing` (contract suites). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (the item source type, from its server entry), `@livespec/store`, `kysely` and `valibot`; `@livespec/packs` MAY be a development dependency used only by tests; it MUST NOT import `@livespec/di`.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `fakes` and `testing` entries
- **THEN** each import succeeds, the package declares no runtime dependency outside the five allowed, and no non-test module imports `@livespec/packs`

### Requirement: Pure domain modules
Modules under `packages/changes/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, or call Bun or process APIs; time and ids reach them as values. A repository test MUST enforce this.

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/changes/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: One change type
A change SHALL have no kind. Every change SHALL follow the phases of the workflow pack version it pinned at Start, and which steps apply in a phase SHALL be decided only by recorded facts (for example whether the change has a spec delta), never by a label set at creation.

#### Scenario: A change without a spec delta and one with a delta share the flow
- **WHEN** two changes are started in the same project, one writes a spec delta in define and one does not
- **THEN** both are in the same first phase, and only the change with the delta needs a Define gate approval to leave it

### Requirement: Change names
A change name SHALL match `^[a-z0-9]+(-[a-z0-9]+)*$` and be at most 41 characters, and SHALL be unique within its project forever, closed and abandoned changes included. Creating a change SHALL take a base name and the application SHALL assign the final name: the base when it is free, otherwise the first free name among `<base>-2`, `<base>-3`, … in that order, where for each n the base is first cut from its end, without a trailing `-`, so that `<base>-<n>` has at most 41 characters. A base name that breaks the pattern or exceeds 41 characters MUST be refused with `invalid-change`.

#### Scenario: A taken name gets the next suffix
- **WHEN** a project has changes `add-login` and `add-login-2` (the latter abandoned) and a change is created with base `add-login`
- **THEN** the new change is named `add-login-3`

#### Scenario: Names of another project do not count
- **WHEN** project `p1` has `add-login` and a change with base `add-login` is created in project `p2`
- **THEN** it is named `add-login`

#### Scenario: A long base is cut to fit the suffix
- **WHEN** a 41-character base name is taken and a change is created with it
- **THEN** the new name ends with `-2`, is at most 41 characters and does not contain `--`

#### Scenario: An invalid base is refused
- **WHEN** a change is created with base `Add_Login`
- **THEN** the result is `invalid-change` with an issue at path `name` and nothing is stored

### Requirement: Creating a change
Creating a change SHALL take a project id, a base name, a priority (default `normal`), `dependsOn` (default empty), an optional `followUpOf`, a context package (a non-empty markdown `summary`, a list of reference strings and an optional list of notes), an optional `shapingId` and an optional idempotency key, validate the whole input, and store the change not started with its creation time. Every problem MUST be reported in one `invalid-change` error whose `details.issues` lists dotted field paths and messages. Each `dependsOn` entry MUST be an existing change of the same project (`dependency-not-found` otherwise), and `followUpOf` MUST name a change of the same project (`follow-up-not-found`) that is closed (`follow-up-not-closed`). A repeated idempotency key in the same project MUST return the change created with it and create nothing. The change, its timeline row and the board version bump MUST be written in one transaction, and `change.created` (with `shapingId` when given) SHALL be published after commit.

#### Scenario: New change is not started
- **WHEN** a change is created with base `rate-limit` and no priority
- **THEN** it is stored not started with priority `normal`, its timeline has one `created` row, and one `change.created` event with its id and name is published

#### Scenario: Repeated idempotency key
- **WHEN** a change is created twice with key `shaping:s-1:0`
- **THEN** both calls return the same change and only one change and one event exist

#### Scenario: Unknown dependency
- **WHEN** a change is created with `dependsOn` naming a change id that does not exist in the project
- **THEN** the result is `dependency-not-found` and nothing is stored

#### Scenario: Notes given at creation
- **WHEN** a change is created with the note `Keep the X header` in its context package and is started
- **THEN** the context Input delivered to the main session contains that note

### Requirement: Context package before Start
The context package of a change that is not started SHALL be amendable by appending a note; the note is part of the package delivered at Start. Amending a started or closed change MUST be refused with `change-started` or `change-closed`.

#### Scenario: Note added before Start is delivered
- **WHEN** a note is appended to a not-started change and the change is started
- **THEN** the context Input delivered to the main session contains the summary, the references and the note

#### Scenario: Amending a started change is refused
- **WHEN** a note is appended to a started change
- **THEN** the result is `change-started` and the package is unchanged

### Requirement: Start pins the workflow pack
Start SHALL be an action of the user: a Start whose actor is not `user` MUST be refused with `actor-not-allowed`. Starting a change SHALL be refused with `change-started` or `change-closed` unless the change is not started, and with `dependencies-not-merged` (naming each unmerged dependency) when the project's `dependencyBlock` is `start` and a dependency is not merged. Otherwise it SHALL resolve the project's pack pin, store the pin (pack id, version id, version number) on the change, enter the first phase of the pinned flow at iteration 1, record the `started` and `phase-entered` timeline rows and the board version bump in one transaction, and publish `change.started` and `change.phase-entered` after commit. A pin resolution failure (`project-not-found`, `pack-not-installed`) MUST be returned unchanged and store nothing.

#### Scenario: Start pins the current pack version
- **WHEN** a change of a project whose pack `agent-skills` is at version 2 is started
- **THEN** the change stores pin version 2 of `agent-skills`, its phase is the flow's first phase at iteration 1, and `change.started` then `change.phase-entered` are published

#### Scenario: A later project pack switch does not change the pin
- **WHEN** a change pinned `agent-skills` version 2 and is merged, the project's pack is then switched to another installed pack, and the change is read
- **THEN** its pin is still `agent-skills` version 2

#### Scenario: A started change keeps the flow of its pinned version
- **WHEN** a started change pinned version 2 of a pack whose phases are `define, plan, build`, and version 3 of the same pack with phases `define, build` is installed, and the change in `define` calls `nextPhase`
- **THEN** it is in `plan`, the next phase of version 2

#### Scenario: Dependencies block Start
- **WHEN** a change depends on an unmerged change, the project's `dependencyBlock` is `start`, and the change is started
- **THEN** the result is `dependencies-not-merged` naming the dependency and the change stays not started

#### Scenario: Only the user starts a change
- **WHEN** a change is started with actor `agent`
- **THEN** the result is `actor-not-allowed` and the change stays not started

#### Scenario: Build block lets the change start
- **WHEN** the same change is started with `dependencyBlock` `build`
- **THEN** the change is started in the flow's first phase

### Requirement: Main session
The change SHALL store that its main session was opened, never which session it is; the `MainSessions` port, asked with the change, answers the current one. After a Start commits, the service SHALL open the change's main session through that port, record that it was opened, enqueue the context package as an `instruction` Input with key `change:<change id>:context` through the `InputSink` port, its text ending with an `Incoming findings` section listing each finding the `IncomingFindings` port returns for the change (omitted when there is none), and then enqueue the phase entry of the change's current phase position (through the `PhaseEntries` port, without a return) with the key of "Phase entry Input". At Start the current position is the first phase at iteration 1, and its entry SHALL carry no effort trigger: the effort at Start was just decided. When `ensureMainSession` runs after the change moved on, the entry of the current position SHALL carry the `phase` trigger. The context, the phase entry and the incoming findings the session does not hold are its briefing; an Input the current session holds in whatever state, or an earlier main session of the change holds unread, under its key or that key followed by a session id, MUST NOT be sent again. A session that replaces another SHALL be briefed the same way: when the context or phase entry Input of that key was given to an earlier session, the successor SHALL receive its own as a `signal` whose key ends with its session id. Opening and enqueueing MUST be idempotent per change, so `ensureMainSession` can retry a Start whose session, context or phase entry step failed; the first opening SHALL record a `session-opened` row. `ensureMainSession` MUST be refused with `not-started` or `change-closed` in those states, SHALL succeed and enqueue nothing new when the session, the context Input and the phase entry Input of the current position exist, and SHALL return `session-unavailable` when a port fails. Until the main session was opened the change SHALL show reason `main-session-missing`. Replacing the main session SHALL be refused with `no-main-session` when none was opened, and otherwise SHALL call `MainSessions.replace` (which writes the handoff and moves unread Inputs), brief the new session, record a `session-replaced` timeline row and publish `change.session-replaced`.

#### Scenario: Start opens the session and delivers the package
- **WHEN** a change is started and the main sessions fake opens session `s-1`
- **THEN** the change records its main session as opened, and the Inputs enqueued for `s-1` are, in order, the `instruction` with key `change:<id>:context` and the first phase entry with key `change:<id>:phase:<first phase id>:1`, neither with an effort trigger

#### Scenario: A failed session open is retried
- **WHEN** the main sessions fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start the change is started with reason `main-session-missing`, and after `ensureMainSession` its session is opened and exactly one context Input and one first phase entry Input exist

#### Scenario: A failed first phase entry is retried
- **WHEN** the phase entries fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start its session has one context Input, and after `ensureMainSession` exactly one context Input and one first phase entry Input exist

#### Scenario: Retry after the change moved delivers the current phase
- **WHEN** a change whose main session was not opened moves from `define` to `plan`, and `ensureMainSession` then opens session `s-1`
- **THEN** `s-1` receives the context Input and the phase entry with key `change:<id>:phase:plan:1` and trigger `phase`, and no entry for `define`

#### Scenario: New main session
- **WHEN** the main session of a started change is replaced and the fake returns `s-2`
- **THEN** `s-2` is the change's main session and holds the context and the current phase entry, the timeline has a `session-replaced` row and `change.session-replaced` with `s-2` is published

#### Scenario: Incoming findings are delivered at Start
- **WHEN** a change created by a finding decision, with one incoming finding `f1` reported by the incoming findings fake, is started
- **THEN** its context Input ends with an `Incoming findings` section naming `f1`, and a change with no incoming finding has no such section

#### Scenario: Successor is briefed once
- **WHEN** `s-1` has read the context and the entry of `define` 1, is replaced by `s-2`, and `ensureMainSession` then runs twice
- **THEN** `s-2` holds one context Input and one phase entry of `define` 1, each a `signal`, and nothing is added to `s-1`

#### Scenario: Successor of a successor
- **WHEN** `s-2` holds its own context `signal` unread and is replaced by `s-3`
- **THEN** `s-3` holds that one context Input and no second one

#### Scenario: Unread briefing is not repeated
- **WHEN** `s-1` is replaced before it read its context and phase entry
- **THEN** `s-2` holds each of them once

### Requirement: Pause and Resume
Pausing a started, open change SHALL set its paused flag, record a `paused` row and publish `change.paused`; resuming SHALL clear it, record a `resumed` row and publish `change.resumed`. Pausing a paused change or resuming a running one SHALL succeed and record nothing. Pausing or resuming a change that is not started or is closed MUST be refused with `not-started` or `change-closed`. Pausing MUST NOT stop or interrupt the main session. Resuming a paused change SHALL store one message to its main agent that says the change was resumed, to read its status and to call a `next_phase` again that a dependency had held (see "Messages that wake the main agent").

#### Scenario: Pause and resume
- **WHEN** a started change is paused and then resumed
- **THEN** it is paused after the first call and not after the second, and `change.paused` then `change.resumed` are published

#### Scenario: Pausing twice records once
- **WHEN** a started change is paused twice
- **THEN** both calls succeed and one `paused` row and one event exist

#### Scenario: Resume wakes the main agent
- **WHEN** a paused change whose main session is idle is resumed and the effects run
- **THEN** its main session received one `instruction` saying that the change was resumed

#### Scenario: Paused again before the message
- **WHEN** a change is resumed and paused again before the effect runs
- **THEN** no message is sent, and the next Resume sends one

#### Scenario: Resuming a running change
- **WHEN** a change that is not paused is resumed
- **THEN** no message is stored

### Requirement: Interrupt
Interrupting a change SHALL be refused with `not-started` or `change-closed` in those states. Interrupting a started, open change with a main session SHALL call `MainSessions.interrupt` with the change, record an `interrupted` row and publish `change.interrupted`. An interrupt MUST NOT count as a failed attempt or change the phase or iteration. A change without a main session MUST be refused with `no-main-session`.

#### Scenario: Interrupt keeps the phase
- **WHEN** a started change in phase `build` iteration 1 is interrupted
- **THEN** the main sessions fake received one interrupt for the change and the change is still in `build` iteration 1

### Requirement: Abandon
Abandoning a change that is not started or is started and open SHALL close it as `abandoned` with the time, record an `abandoned` row and publish `change.abandoned`; after commit its main session, whichever session that is by then, SHALL be closed through `MainSessions.close`. In the same transaction, the change's draft delta SHALL be discarded, releasing its spec locks, and the work that follows an abandon SHALL be stored, through the `ChangeClosing` port. Abandoning a closed change MUST be refused with `change-closed`, and abandoning a change while its merge is being completed with `merge-in-progress`. The abandoned change's name MUST stay taken, and a change that depends on it SHALL stay blocked with reason `dependency-abandoned`.

#### Scenario: Abandoned name stays taken
- **WHEN** change `add-login` is abandoned and a change is created with base `add-login`
- **THEN** the new change is named `add-login-2`

#### Scenario: Dependent of an abandoned change
- **WHEN** change B depends on change A and A is abandoned
- **THEN** B's status is `blocked` with reason `dependency-abandoned` naming A

#### Scenario: Abandon releases spec locks
- **WHEN** change A holds the lock of a requirement and is abandoned, and change B then writes that requirement
- **THEN** B's write succeeds and A's delta is empty

#### Scenario: Abandon during a merge
- **WHEN** the user abandons a change whose pull request was merged and whose main clone cannot be fast-forwarded
- **THEN** the result is `merge-in-progress` and the change stays open

#### Scenario: Abandon closes the successor
- **WHEN** the main session of a change was replaced at an app start and the change is abandoned
- **THEN** the successor is `closed`

### Requirement: Merge recorded
Recording a merge SHALL take the change and the merge commit sha, and SHALL be refused with `not-in-ship-phase` unless the change is started, open and in a phase of kind `ship`, and with `phase-incomplete` listing every failing exit condition of that phase (its gate under "Gates on phase exit", its exit checks and the dependency rule of "Dependency block before build") as `nextPhase` evaluates them. It SHALL close the change as `merged` with the sha and time, record a `merged` row and publish `change.merged`; after commit its main session, whichever session that is by then, SHALL be closed through `MainSessions.close`. In the same transaction, the change's spec delta SHALL become new doc versions and the work that follows a merge SHALL be stored, through the `ChangeClosing` port; when the port refuses the delta, the result MUST be `phase-incomplete` listing its issues and nothing is stored. Dependents SHALL see the dependency as satisfied from then on.

#### Scenario: Merge needs the Ship gate
- **WHEN** a change in its `ship` phase (gate `human`) without an approved Ship gate is recorded merged
- **THEN** the result is `phase-incomplete` listing the missing gate approval and the change stays open

#### Scenario: Merge satisfies dependents
- **WHEN** change A in its `ship` phase with an approved Ship gate is recorded merged at sha `abc`, and change B (not started) depends only on A
- **THEN** A is `done`, `change.merged` with `abc` is published and B's status is `ready`

#### Scenario: Merge and doc versions commit together
- **WHEN** storing the merged change fails after its delta was applied
- **THEN** the change is still open, its delta is unchanged, no doc version was created and no event is published

#### Scenario: Refused delta keeps the change open
- **WHEN** the closing port refuses the delta with a conflict
- **THEN** the result is `phase-incomplete` listing it and the change stays open

### Requirement: Change holder source
The package SHALL provide a holder source, built from the changes repository alone, whose holders for a project are its started, open changes, each with kind `change`, its id and its name as title. Not-started and closed changes MUST NOT hold the project's pack. The holder source SHALL pass the `HolderSource` contract suite of `@livespec/packs/testing`.

#### Scenario: Started changes hold the pack
- **WHEN** a project has a not-started change, a started change `rate-limit` and a merged change
- **THEN** the holder source returns exactly `{ kind: "change", id: <rate-limit id>, title: "rate-limit" }`

### Requirement: Next phase
`nextPhase` SHALL move a started, open, not paused change exactly one phase forward in its pinned flow; it takes no target phase. It SHALL be refused with `not-started`, `change-closed` or `change-paused` in those states, and with `last-phase` in the flow's last phase. Otherwise it SHALL evaluate every exit condition of the current phase and, when any fails, refuse with `phase-incomplete` whose `details.issues` lists every failing condition (source, code, message and the subject when there is one) and change nothing. The spec delta, the unmerged dependencies and the revision of the plan SHALL be read again in the transaction of the move; in a phase of kind `plan`, a plan that was revised since the conditions were evaluated SHALL be a failing condition `plan-changed`. When all hold it SHALL enter the next phase at its next iteration number (1 when never entered), record a `phase-entered` row and the board version bump, publish `change.phase-entered`, and withdraw every open gate of the change in the same transaction.

#### Scenario: Moves exactly one phase
- **WHEN** a change in `plan` with every exit condition met calls `nextPhase`
- **THEN** it is in `build` iteration 1 and not in any later phase

#### Scenario: Every missing condition is listed
- **WHEN** a change in `review` has two open findings reported by an exit check and calls `nextPhase`
- **THEN** the result is `phase-incomplete` listing both findings and the change is still in `review`

#### Scenario: Paused change cannot move
- **WHEN** a paused change calls `nextPhase`
- **THEN** the result is `change-paused`

#### Scenario: Last phase
- **WHEN** a change in `ship`, the flow's last phase, calls `nextPhase`
- **THEN** the result is `last-phase` and the change is unchanged

#### Scenario: Plan written during the move
- **WHEN** a change in `plan` whose gate is not required calls `nextPhase`, and the plan is written after its checks were evaluated and before the move is stored
- **THEN** the result is `phase-incomplete` listing `plan-changed` and the change is in `plan`

#### Scenario: Gate not needed any more
- **WHEN** a change has an open Define gate, its spec delta is emptied, and it moves to `plan`
- **THEN** the Define gate is withdrawn

### Requirement: Spec phase without a spec delta
In a phase of kind `specify`, `nextPhase` SHALL read whether the change has a spec delta through the `SpecDeltas` port, in the transaction of the move, so that a delta written meanwhile is not missed. Without a delta, the phase's gate MUST NOT be required, and one call SHALL move the change to the next phase when the phase's other exit checks pass. With a delta, the gate rule of "Gates on phase exit" SHALL apply.

#### Scenario: A fix without a spec change passes define in one call
- **WHEN** a change in `define` (gate `human`) has no spec delta and no failing exit check and calls `nextPhase` once
- **THEN** it is in `plan`, and no gate approval was asked for

#### Scenario: A delta requires the Define gate
- **WHEN** the same change has a spec delta and its Define gate is not approved
- **THEN** `nextPhase` is refused with `phase-incomplete` listing the missing gate approval

#### Scenario: Delta written during the move
- **WHEN** a change in `define` has no spec delta when `nextPhase` reads its facts, and gets one before the move is stored
- **THEN** the result is `phase-incomplete` listing the missing gate approval and the change stays in `define`

### Requirement: Gates on phase exit
A phase's gate SHALL be required on exit when the gate is `human`, never when it is `self`, and when it is `escalating` only if the project's `planGate` is `always` or the `GateStatus` port reports the phase iteration escalated. A required gate MUST be approved for the current phase iteration, as reported by `GateStatus`, before `nextPhase` can leave the phase; an approval of an earlier iteration MUST NOT count.

#### Scenario: Escalating gate with on-escalation
- **WHEN** a change in `plan` (gate `escalating`) of a project with `planGate` `on-escalation`, not escalated, calls `nextPhase` with no gate approval
- **THEN** it moves to `build`

#### Scenario: planGate always requires the escalating gate
- **WHEN** a change in `plan` (gate `escalating`) of a project with `planGate` `always`, not escalated, calls `nextPhase` with no gate approval
- **THEN** the result is `phase-incomplete` listing the missing gate approval

#### Scenario: Approval of an earlier iteration does not count
- **WHEN** a change returned to `define` (iteration 2) whose gate was approved only in iteration 1 calls `nextPhase` with a spec delta
- **THEN** the result is `phase-incomplete` listing the missing gate approval

### Requirement: Phase exit checks
`nextPhase` SHALL ask every bound `PhaseExitCheck` with the change, the current phase (id, kind, gate, named checks) and its iteration, and SHALL include every issue they return. Exit checks carry the rules owned by other changes, among them: every finding of a review round that ran in the phase is closed (`review-findings`), every unit is done (`units-and-evidence`), and the pack's named checks pass. Whether any review runs (spec, plan, unit or whole-change) is decided by the pinned pack; the package MUST NOT require a review the pack does not define; a phase in which no review ran has no findings, and its findings check MUST NOT block. The package MUST NOT decide those rules itself.

#### Scenario: Open findings of any severity block the phase
- **WHEN** a bound exit check reports one open `minor` finding of the spec review in `define`
- **THEN** `nextPhase` from `define` is refused with `phase-incomplete` listing that finding

#### Scenario: A phase without a review passes
- **WHEN** a change in `plan` of a pack that runs no plan review, with every other exit condition met, calls `nextPhase` and the exit check reports no finding
- **THEN** it moves to `build`

#### Scenario: The flow decides where review happens
- **WHEN** a change of a pack whose phases are `define, build, ship` is in `build` with every exit condition met and calls `nextPhase`
- **THEN** it moves to `ship`; a change of the agent-skills flow in `build` moves to `review`, never straight to `ship`

### Requirement: Dependency block before build
A `nextPhase` whose target phase is of kind `build`, or comes after the flow's first `build` phase, MUST be refused with `phase-incomplete` listing each unmerged dependency when the project's `dependencyBlock` is `build`; with `start`, every `nextPhase` of a change with an unmerged dependency MUST be refused the same way. Dependency issues SHALL be listed together with every other failing condition in the same `phase-incomplete` refusal. When a refusal lists a dependency issue, the service SHALL record a `dependency-wait` timeline row (once per phase iteration) with the unmerged dependencies, so the status shows the wait; the row is a recorded fact and the reason disappears once the dependencies are merged. Recording a merge SHALL apply the `start` rule the same way. The main agent of a change that waits is told when its last dependency is merged (see "Merged dependency wakes the waiting change").

#### Scenario: Plan runs in parallel, build waits
- **WHEN** a change with an unmerged dependency in a project with `dependencyBlock` `build` moves from `define` to `plan` and then calls `nextPhase` from `plan`
- **THEN** the first move succeeds, the second is refused listing the dependency, the change's status is `blocked` with reason `dependency-not-merged`, and after the dependency is merged its status is no longer `blocked` without another call

### Requirement: Return to an earlier phase
`returnToPhase` SHALL take a target phase id and a non-empty reason, and SHALL move a started, open, not paused change back to the target phase at its next iteration number. It MUST be refused with `invalid-return-target` when the target is not a phase of the pinned flow or is not before the current phase, with `invalid-change` when the reason is empty, with `not-started`, `change-closed` or `change-paused` in those states, and with `merge-in-progress` while the merge of the change is being completed. A return SHALL record a `phase-returned` row with the iteration and reason, bump the board version, publish `change.phase-returned` followed by `change.phase-entered`, and withdraw every open gate of the change in the same transaction. Gate approvals of earlier iterations MUST NOT count for the phases entered again.

#### Scenario: Back to any earlier phase
- **WHEN** a change in `review` returns to `plan` with reason `U3 needs a new unit`
- **THEN** it is in `plan` iteration 2, the timeline has a `phase-returned` row with that reason, and both events are published

#### Scenario: Forward or same phase is refused
- **WHEN** a change in `plan` returns to `plan` and then to `ship`
- **THEN** both results are `invalid-return-target` and the change is still in `plan`

#### Scenario: Return during a merge
- **WHEN** a change whose pull request was merged and whose main clone cannot be fast-forwarded returns to `build`
- **THEN** the result is `merge-in-progress` and the change stays in `ship`

#### Scenario: Open gate of the phase that is left
- **WHEN** a change in `plan` with an open Plan gate returns to `define`
- **THEN** the gate is withdrawn with a reason naming the return, it is not listed as waiting, and an approval of it is `request-closed`

#### Scenario: Return that does not move
- **WHEN** a return over the iterations cap ends with `stuck-raised` while a gate is open
- **THEN** the gate is still open

### Requirement: Change iterations cap
A return to a phase of kind `specify` after a phase of kind `plan` was left in the change SHALL count as one change iteration. The cap SHALL be the pinned flow's `loops.change_iterations`, or 3 when the pack does not set it. A return that would exceed the cap SHALL NOT be refused and SHALL NOT move the change: it SHALL succeed with outcome `stuck-raised` and the request id, after raising one Stuck request through the `StuckRaiser` port (one open request per change and iteration count) and recording a `stuck-raised` row in the same transaction, so that either both are stored or neither is; a repeated over-cap return while that request is pending SHALL return the same request id and record no row. When the `stuck-raised` row exists without a request, the over-cap return SHALL open the request and record no second row. When the `StuckRequests` port reports the newest request of this cap answered with an option that allows the return, the change SHALL move and its change-iteration count SHALL restart at 1 (choosing an option restarts the budget), whether or not the call names the request; each such answer allows one return. When it was answered otherwise or withdrawn, a call that names no request SHALL raise a new request with the reason of the call and record a new `stuck-raised` row. `returnToPhase` SHALL accept an optional `stuckRequestId`: when it is not the newest request of this cap, or that one is unanswered, dismissed or answered otherwise, the result SHALL be `stuck-not-allowing` and nothing changes. A `stuckRequestId` given while the return is within the cap SHALL be ignored.

#### Scenario: The cap raises Stuck
- **WHEN** a change of a pack without `change_iterations` has returned from `build` to `define` three times and returns a fourth time
- **THEN** the result is `stuck-raised` with a request id, the change does not move, the timeline has a `stuck-raised` row and the Stuck requests fake received one request for it

#### Scenario: An allowing answer moves past the cap
- **WHEN** the same return is called with the Stuck request id and the fake reports it as allowing
- **THEN** the change is in `define` at its next iteration and its change-iteration count is 1

#### Scenario: An unanswered Stuck request does not move
- **WHEN** the same return is called with the Stuck request id and the fake reports it unanswered
- **THEN** the result is `stuck-not-allowing` and the change does not move

#### Scenario: Failed row leaves no Stuck request
- **WHEN** a return exceeds the cap and storing its `stuck-raised` row fails
- **THEN** the command fails, no Stuck request is stored and no event is published

#### Scenario: Failed Stuck request leaves no row
- **WHEN** a return exceeds the cap and opening the Stuck request fails
- **THEN** the command fails, the timeline has no `stuck-raised` row and no event is published

#### Scenario: Row without a request gets its request
- **WHEN** a change has a `stuck-raised` row but no Stuck request, and the over-cap return is repeated
- **THEN** the result is `stuck-raised` with the id of a stored request, and no second row is recorded

#### Scenario: Allowed return without the id
- **WHEN** the Stuck request is answered `continue` and the return is called without a request id
- **THEN** the change is in `define` and its change-iteration count is 1

#### Scenario: Used answer allows one return
- **WHEN** a return without an id used the answer `continue`, and later returns reach the cap again
- **THEN** the result is `stuck-raised` with the id of a new request

#### Scenario: Return after stop with the id
- **WHEN** the Stuck request is answered `stop` and the return is called with its id
- **THEN** the result is `stuck-not-allowing` and no request is opened

#### Scenario: Return after stop with a new reason
- **WHEN** the Stuck request is answered `stop` and the return is called without an id and with another reason
- **THEN** the result is `stuck-raised` with the id of a new open request holding that reason, and the change does not move

#### Scenario: Stuck request of another cause
- **WHEN** the return is called with the id of a unit's Stuck request answered `continue`
- **THEN** the result is `stuck-not-allowing` and the change does not move

### Requirement: Priority and slot order
A change SHALL have a priority `urgent`, `high`, `normal` or `low`. Changing the priority of an open change SHALL store it, record a `priority-changed` row and publish `change.priority-changed`; an equal priority changes nothing; a closed change MUST be refused with `change-closed`. The package SHALL provide a slot order over a project's changes: started, open, not paused changes only, by priority (`urgent` first), then by start time (earlier first), then by id. Changing a priority MUST NOT interrupt or pause any session.

#### Scenario: Slot order
- **WHEN** started changes A (`normal`, started 10:00), B (`urgent`, started 11:00) and C (`normal`, started 09:00) and a paused `urgent` change D are ordered
- **THEN** the order is B, C, A and D is not included

### Requirement: Dependencies
Setting the dependencies of an open change SHALL replace its `dependsOn` list with the given change ids of the same project, record a `dependencies-changed` row and publish `change.dependencies-changed`; an equal list changes nothing, and a closed change MUST be refused with `change-closed`. It MUST be refused with `dependency-not-found` for an id that is not a change of the project, and with `dependency-cycle` (naming the cycle) when the new list would make the change depend on itself directly or through other changes. A dependency SHALL be satisfied only when the change it names is merged.

#### Scenario: A dependency cycle is refused
- **WHEN** A depends on B, B depends on C, and C's dependencies are set to `[A]`
- **THEN** the result is `dependency-cycle` naming C, A and B, and C's dependencies are unchanged

#### Scenario: Self dependency is a cycle
- **WHEN** A's dependencies are set to `[A]`
- **THEN** the result is `dependency-cycle`

### Requirement: Status reasons
A change's status reasons SHALL be derived on read, never stored or set, and every applying reason SHALL be listed. Reasons from the change and the project's settings: `dependency-abandoned` (per abandoned dependency of an open change, whatever `dependencyBlock`), `dependency-not-merged` (per unmerged dependency, when the block applies: any open change with `dependencyBlock` `start`, or a change with a `dependency-wait` row in its current phase iteration with `build`), `paused`, `main-session-missing` (started, main session never opened) and `ready` (not started, no blocking dependency). Reasons from every bound `StatusSignalSource`: `open-request`, `worker-running`, `external-wait`, `work-queued` and `system-problem`, each with a detail.

#### Scenario: Signals and the change both give reasons
- **WHEN** a started change with a session has a `system-problem` signal `worktree-dirty`
- **THEN** its only reason is `system-problem` with detail `worktree-dirty`

### Requirement: Derived status
A change's status SHALL be derived from its reasons. Each reason MUST map to one status: `open-request` → `waiting-for-you`; dependency reasons, `main-session-missing` and `system-problem` → `blocked`; `paused` → `paused`; `worker-running` → `running`; `external-wait` → `waiting-external`; `work-queued` → `queued`; `ready` → `ready`. The status SHALL be the first of `waiting-for-you`, `blocked`, `paused`, `running`, `waiting-external`, `queued`, `ready` that has a reason. A started, open change with no reason SHALL be `running` with the single reason `in-progress` (started and nothing waiting). A closed change is `done` (merged) or `abandoned` with no open reasons.

#### Scenario: Precedence and every reason
- **WHEN** a started, paused change with a session has an open request signal and a CI external-wait signal
- **THEN** its status is `waiting-for-you` and its reasons are `open-request`, `paused` and `external-wait`

#### Scenario: Blocked beats paused
- **WHEN** a started change in a project with `dependencyBlock` `start` gains an unmerged dependency and is paused
- **THEN** its status is `blocked` with reasons `dependency-not-merged` and `paused`

#### Scenario: Each status from its reason
- **WHEN** open changes are read with exactly one reason each: `open-request`, `system-problem`, `paused`, `worker-running`, `external-wait`, `work-queued`, `ready`
- **THEN** their statuses are `waiting-for-you`, `blocked`, `paused`, `running`, `waiting-external`, `queued`, `ready`

#### Scenario: Precedence of the lower statuses
- **WHEN** a started change with a session has signals `worker-running`, `external-wait` and `work-queued`, and a second one only `external-wait` and `work-queued`, and a third one only `work-queued`
- **THEN** their statuses are `running`, `waiting-external` and `queued`

#### Scenario: Idle started change
- **WHEN** a started, unpaused change with a session and no dependency has no signal
- **THEN** its status is `running` with the single reason `in-progress`

#### Scenario: Abandoned dependency under build
- **WHEN** a not-started change in a project with `dependencyBlock` `build` depends on an abandoned change
- **THEN** its status is `blocked` with reason `dependency-abandoned`

#### Scenario: Closed changes
- **WHEN** a merged change and an abandoned change are read
- **THEN** their statuses are `done` and `abandoned`

### Requirement: Scope rule
The package SHALL provide the scope rule as a pure function of a change's scope state and a request class (`defect`, `clarification`, `correction`, `enhancement`) returning `amend`, `amend-back-to-define`, `new-change` or `ask`. The scope state SHALL be derived from the change's current phase position in its pinned flow, so a return resets it: `before-define-approved` (not started, or the current phase is at or before the first `specify` phase), `define-approved` (the current phase is after the first `specify` phase and at or before the first `plan` phase), `plan-approved` (the current phase is after the first `plan` phase) or `closed`. Leaving a `specify` phase without a spec delta counts as define approved: the agreed spec is no spec change. The outcomes MUST be: before-define-approved → `amend` for every class; define-approved → `amend` for defect and clarification, `amend-back-to-define` for correction, `new-change` for enhancement; plan-approved → `amend` for defect and clarification, `ask` for correction, `new-change` for enhancement; closed → `new-change` for every class.

#### Scenario: Every cell of the table
- **WHEN** the scope rule is evaluated for each of the 4 states and 4 classes
- **THEN** the results are, per state (defect, clarification, correction, enhancement): before-define-approved `amend, amend, amend, amend`; define-approved `amend, amend, amend-back-to-define, new-change`; plan-approved `amend, amend, ask, new-change`; closed `new-change, new-change, new-change, new-change`

#### Scenario: Scope state follows the phases left
- **WHEN** a change leaves `define`, leaves `plan`, returns to `plan`, and then returns to `define`
- **THEN** its scope state is `define-approved` in `plan`, `plan-approved` in `build`, `define-approved` after the return to `plan`, and `before-define-approved` after the return to `define`

### Requirement: Timeline
Every command that changes a change SHALL append timeline rows in the same transaction: `created`, `context-amended`, `started`, `session-opened`, `session-replaced`, `phase-entered`, `phase-returned`, `dependency-wait`, `paused`, `resumed`, `interrupted`, `priority-changed`, `dependencies-changed`, `stuck-raised`, `document-written`, `progress`, `abandoned`, `merged`. Every transaction that appends a row SHALL publish at least one change event after commit: the row's own event, or `change.step-recorded` with the change id and the row kind for `context-amended`, `session-opened`, `dependency-wait`, `stuck-raised`, `document-written` and `progress`. A row SHALL hold a sequence number per change, its kind, the time, the actor given by the caller (`user`, `agent` or `application`), and when relevant the phase id and kind, iteration and reason. Rows MUST NOT be changed or deleted; a phase entered again SHALL be a new row: `phase-entered` for a forward move, `phase-returned` (which stands for the re-entry) for a return. Reading a timeline SHALL return the rows in sequence order.

#### Scenario: Repeated phase is a new row
- **WHEN** a change goes define → plan → build, returns to define and moves to plan
- **THEN** the timeline holds `phase-entered` rows for define 1, plan 1, build 1, a `phase-returned` row for define 2 with its reason, and a `phase-entered` row for plan 2, in that order

### Requirement: Change list read
`listChanges(projectId)` SHALL return every change of the project in one call, ordered by creation time then id, each with its name, priority, `dependsOn`, `followUpOf`, stage (`not-started`, `started` or `closed`, with the close outcome), pin, current phase and iteration, paused flag, derived status and every reason, its creation, start and close times, and its last update time `updatedAt` (the time of its latest timeline row). It MUST read the change rows with a fixed number of queries and call each status signal source once per call, whatever the number of changes; there SHALL be no per-change status read. An unknown project returns an empty list.

#### Scenario: One call, every status
- **WHEN** a project has 1 change and then 20 changes and `listChanges` is called each time
- **THEN** each change carries its status and reasons, and both calls make the same number of repository queries and one call per signal source

#### Scenario: Last update time
- **WHEN** a change is created at 10:00, started at 10:05 and paused at 10:20, and another change is created at 10:10 with no later row
- **THEN** `listChanges` returns `updatedAt` 10:20 for the first and 10:10 for the second

### Requirement: Board version
Each project SHALL have a board version, starting at 0, increased by exactly 1 in every transaction that appends at least one timeline row of the project (each such transaction records a change event), and readable in one call. A refused command that appends no row MUST NOT change it.

#### Scenario: Every change event bumps the version
- **WHEN** a change is created, started while the main sessions fake answers `unavailable`, its session stored by `ensureMainSession` and its priority changed, and then a `nextPhase` is refused for a missing gate
- **THEN** the board version went from 0 to 4 and did not change on the refusal

### Requirement: Changes persistence
Changes, dependencies, timeline rows and board versions SHALL be stored in the shared SQLite database through the migration set `changes`, with names following the store's naming rule and a unique index on project and name. The `fakes` entry SHALL provide an in-memory repository, and it and the SQLite repository SHALL pass the same repository contract suite. Events SHALL be published only after the transaction commits.

#### Scenario: Restart keeps the changes
- **WHEN** a change is started, the store is closed and reopened by a new service
- **THEN** the change, its pin, phase, timeline and the board version are read back unchanged

#### Scenario: Rollback publishes nothing
- **WHEN** a command's transaction throws after recording its event
- **THEN** nothing is stored and no event is published

### Requirement: Traced change commands
Each command and read of the changes service SHALL run inside a span of the injected `Tracer` named `changes.<command>`, with attributes `project.id` and `change.id` when known; a refused command SHALL record its error code as attribute `error.code`, and failures of a port call SHALL be logged through the `Logger` without the context package text.

#### Scenario: Refused command is traced
- **WHEN** `nextPhase` is refused with `phase-incomplete`
- **THEN** the span `changes.nextPhase` has `change.id` and `error.code` `phase-incomplete`

### Requirement: Change writes inside a caller's transaction
The package SHALL export unit-scoped operations that take a unit of work of `@livespec/store` whose database includes the changes tables, so another aggregate on the same store can create or amend changes atomically with its own writes: `createInUnit(deps, unit, input, actor)` with the same input, validation, refusals, naming, idempotency key and timeline row as "Creating a change"; `appendContextInUnit(deps, unit, changeId, note, actor)` with the same rules as "Context package before Start"; and `stagesInUnit(deps, unit, projectId, ids)` returning each change's name and stage, or `missing` when it is not a change of that project. The board version of a project SHALL rise by exactly 1 per unit that appends a change timeline row of that project, however many in-unit operations ran in it, as "Board version" requires. They MUST write only through the given unit, MUST record their events on it (published by the caller after commit) and MUST NOT publish or open another transaction. `ChangesService.create` and `appendContext` SHALL run the same decisions in their own unit.

#### Scenario: Created change rolls back with the caller
- **WHEN** a caller's unit creates change `rate-limit` with `createInUnit` and then throws
- **THEN** no change named `rate-limit` exists, the board version is unchanged and no `change.created` event is published

#### Scenario: Committed change publishes through the caller
- **WHEN** a caller's unit creates change `rate-limit` with `createInUnit` and commits, and the caller publishes the unit's events
- **THEN** the change exists not started with one `created` row, and one `change.created` event is published

#### Scenario: Several writes in one unit bump the board once
- **WHEN** one caller unit creates two changes and appends a note to a third change of the same project, and commits
- **THEN** the project's board version rose by exactly 1

#### Scenario: Same rules as the service
- **WHEN** `createInUnit` is called with base `Add_Login`, and `appendContextInUnit` on a started change
- **THEN** the results are `invalid-change` with an issue at `name` and `change-started`, and nothing is written

### Requirement: Phase entry Input
After a phase move commits, the service SHALL render the phase entry through `PhaseEntries` and enqueue it to the change's current main session through `InputSink` as an `instruction` with key `change:<change id>:phase:<phase id>:<iteration>` and trigger `phase` with that key as id. `nextPhase` SHALL send it for the entered phase; `returnToPhase` only when the change moved, with the phase returned from and the reason. A refused move, a `stuck-raised` return and `recordMerge` MUST NOT send it.

#### Scenario: Next phase sends the phase entry with its milestone
- **WHEN** a change in `plan` with main session `s-1` moves to `build` iteration 1 through `nextPhase`
- **THEN** the phase entries fake was asked for `build` iteration 1 without a return, and one Input with key `change:<id>:phase:build:1`, the rendered text and trigger `phase` `change:<id>:phase:build:1` is enqueued for `s-1`

#### Scenario: Return sends the phase entry with the return
- **WHEN** a change in `review` returns to `plan` with reason `U3 needs a new unit` and is moved to `plan` iteration 2
- **THEN** the phase entries fake was asked for `plan` iteration 2 returned from `review` with that reason, and one Input with key `change:<id>:phase:plan:2` and trigger `phase` is enqueued

#### Scenario: Stuck raised sends no phase entry
- **WHEN** a return over the iterations cap ends with outcome `stuck-raised`
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Refused move sends nothing
- **WHEN** `nextPhase` is refused with `phase-incomplete`
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Merge sends no phase entry
- **WHEN** a merge is recorded for a change in its last phase
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Phase entry reaches the successor
- **WHEN** the main session of a change in `define` was replaced at an app start and the change moves to `plan`
- **THEN** the successor receives one phase entry of `plan`, and the earlier session none

### Requirement: Phase entry failures after commit
When the phase entry render or enqueue fails, or the change has no main session, the service SHALL log a warning with ids and the code only, and the result of `nextPhase` or `returnToPhase` MUST be unchanged; the move is never refused or rolled back for it. The phase entry key is stable per change, phase and iteration, so a repeated enqueue SHALL store one Input.

#### Scenario: Failed render does not refuse the move
- **WHEN** the phase entries fake answers `unavailable` while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, no Input is enqueued, and one warning names the change id and the code

#### Scenario: Refused enqueue does not refuse the move
- **WHEN** the Input sink fake refuses the next enqueue while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, and one warning names the change id and the code

#### Scenario: Change without a main session
- **WHEN** a started change whose main session was not opened moves from `plan` to `build`
- **THEN** the result is the change in `build`, no phase entry is rendered, and one warning names the change id

#### Scenario: Repeated entry is enqueued once
- **WHEN** the phase entry Input of `build` iteration 1 is enqueued twice for the same session
- **THEN** the session has one Input with that key

### Requirement: Change item source
The package SHALL provide an item source of kind `change` for the reference index that handles every `change.*` event and indexes the change with its id, its version, its name as title, the summary of its context package as text, its state and the open flag set while it is not closed. The state SHALL be `not started` before Start, `paused` while paused, `phase <phase id>` while started and not paused, and `merged` or `abandoned` once closed.

#### Scenario: Started change is indexed with its phase
- **WHEN** change `per-ip-cap` is created and started into phase `define` with the item source attached
- **THEN** the index has `per-ip-cap` with kind `change`, its latest version, state `phase define` and the open flag true

#### Scenario: Not started and paused states
- **WHEN** a change is created, then started and paused, with the item source attached
- **THEN** the index state is `not started` after the creation and `paused` after the pause

#### Scenario: Merged change is indexed closed
- **WHEN** a started change is merged, and another is abandoned, with the item source attached
- **THEN** the index has them with states `merged` and `abandoned` and the open flag false

### Requirement: Open change list read
`listOpenChanges(projectId)` SHALL return the project's changes that are not closed, each equal to its `listChanges` row, in the same order. It MUST select them in the store and read their facts with a fixed number of repository queries and one call per status signal source, whatever the number of open or closed changes. An unknown project returns an empty list.

#### Scenario: Same rows as the full list
- **WHEN** a project has a not-started change, a started change, a merged change and an abandoned change, and `listOpenChanges` and `listChanges` are called
- **THEN** `listOpenChanges` returns the not-started and the started change, in the order of `listChanges`, each equal to its row there

#### Scenario: Unknown project
- **WHEN** `listOpenChanges` is called for a project with no change
- **THEN** the result is empty

#### Scenario: Closed changes add no query
- **WHEN** a project has 2 open changes and 1 closed change, and then the same open changes and 50 closed changes, and `listOpenChanges` is called each time
- **THEN** both calls return the 2 open changes and make the same number of repository queries and one call per signal source

#### Scenario: Dependency on a merged change
- **WHEN** an open change depends on a merged change and `listOpenChanges` is called
- **THEN** the open change's derived status equals its status in `listChanges`

### Requirement: Merge issues read
`mergeIssues` SHALL return every failing exit condition that recording a merge of the change would report, evaluated the same way and changing nothing. It MUST be refused with `not-in-ship-phase` in the states in which recording a merge is.

#### Scenario: Issues without a write
- **WHEN** a change in `ship` has no approved Ship gate and one unmerged dependency, and its merge issues are read
- **THEN** both are listed, the timeline has no new row and no event is published

#### Scenario: Nothing blocks
- **WHEN** a change in `ship` has an approved gate and no other failing condition
- **THEN** the list is empty

#### Scenario: Change outside ship
- **WHEN** the merge issues of a change in `build` are read
- **THEN** the result is `not-in-ship-phase`

### Requirement: Recently closed changes read
`listClosedSince(projectId, since)` SHALL return the project's changes closed at or after `since`, each with its id, name, outcome (`merged` or `abandoned`) and closing time, the one closed last first. It MUST select them in the store with a fixed number of repository queries whatever the number of changes. An unknown project returns an empty list.

#### Scenario: Only changes closed in the period
- **WHEN** a project has a change merged 3 days ago, one abandoned 5 days ago, one merged 30 days ago and one abandoned exactly 14 days ago and an open one, and `listClosedSince` is called with 14 days ago
- **THEN** it returns the change merged 3 days ago and then the two abandoned ones, each with its outcome and closing time

#### Scenario: Older closed changes add no query
- **WHEN** `listClosedSince` is called for a project with 1 older closed change and then with 50
- **THEN** both calls return the same rows and run the same number of repository queries

### Requirement: Main session at app start
At each app start, after the session pool's recovery has ended, the service SHALL continue the main session of every started change once: a change without one gets it opened, one whose main session has ended gets it replaced, and one with a live or waiting main session keeps it. In each case the briefing of "Main session" SHALL be completed.

#### Scenario: Failed resume is replaced
- **WHEN** the main session of a started change cannot be resumed after a restart
- **THEN** one successor is opened, it holds the unread Inputs, the context and the current phase entry, and the timeline has one `session-replaced` row by the application

#### Scenario: Session that died before the stop
- **WHEN** a main session is `failed`, the app stops and starts again
- **THEN** one successor is opened

#### Scenario: Session left starting
- **WHEN** the app stops while the main session is `starting`, and starts again
- **THEN** one successor is opened, and the next phase entry reaches it once

#### Scenario: Resumed session is kept
- **WHEN** the main session is resumed after a restart
- **THEN** no session is opened, no row is added and no Input is enqueued by this step

#### Scenario: Start cut before its session
- **WHEN** the app stops right after a Start committed, and starts again
- **THEN** the main session is opened with one context Input and one first phase entry

### Requirement: Limits of the app start step
An ended main session SHALL be replaced at most once per start; when the replacement ends too, the change waits for the user. A replacement SHALL be recorded as a `session-replaced` row with actor `application`, except that of a session whose opening was never recorded: that opening is then recorded as `session-opened`. A failure for one change MUST be logged and MUST NOT stop the others.

#### Scenario: Successor ends too
- **WHEN** the successor opened at a start fails while the app runs
- **THEN** no further session is opened until the user or the next start does

#### Scenario: Stop before the opening was recorded
- **WHEN** the app stops after the first main session was stored and before the change recorded it, the session is `failed` at the next start
- **THEN** one successor is opened and briefed, and the change records its main session as opened

#### Scenario: One change fails
- **WHEN** the session port refuses for one of two started changes at the start
- **THEN** the other change is continued, and one log line names the refused change

### Requirement: Change document
A change SHALL have at most one change document with the fields problem, scope, out of scope and design, a version and the time of its last write. `writeDocument(id, fields, actor)` SHALL write only the given fields, start at version 1 and raise the version by 1 with each write that changes a field, and append a `document-written` timeline row naming the written fields. A write that changes no field SHALL succeed, keep the version and append nothing. It MUST be refused with `invalid-document` when no field is given or a given one is blank, and by "Authoring a spec" otherwise, writing nothing. The document SHALL be read by change id and SHALL survive a restart and the close of its change.

#### Scenario: Written fields only
- **WHEN** `problem` is written and then `scope`
- **THEN** the document holds both at version 2, and the timeline has two `document-written` rows

#### Scenario: Same content again
- **WHEN** `problem` is written twice with the same text
- **THEN** the document is at version 1 and the timeline has one `document-written` row

#### Scenario: Blank field
- **WHEN** `scope` is written as `  `
- **THEN** the result is `invalid-document` and no document exists

### Requirement: Authoring a spec
The package SHALL own one rule for writing a change's document and spec delta: it is allowed only for a started, open change that is not paused and is in a phase of kind `specify` whose gate is not approved for the current iteration. It SHALL refuse, checked in this order, with `not-started` or `change-closed`, `change-paused`, `not-in-specify-phase` and `gate-approved`. The approval SHALL be read in the transaction of the write. The package SHALL export the check for a caller's unit of work, which reads the change only through that unit.

#### Scenario: Outside a specify phase
- **WHEN** the document of a change in `plan` is written
- **THEN** the result is `not-in-specify-phase` and nothing is stored

#### Scenario: After the approval
- **WHEN** the gate of `define` iteration 1 is approved and the document is written
- **THEN** the result is `gate-approved` and the document is unchanged

#### Scenario: Approval of an earlier iteration
- **WHEN** the gate was approved in `define` iteration 1, the change returned to `define`, and the document is written in iteration 2
- **THEN** the write succeeds

#### Scenario: Check inside a caller's unit
- **WHEN** a caller's unit checks a change that was abandoned before the unit began
- **THEN** the result is `change-closed`

### Requirement: Define gate conditions
The package SHALL decide whether the Define gate of a change can be requested. It SHALL refuse, checked in this order, with the refusals of "Authoring a spec"; `no-gate` when the phase's gate is `self`; `no-spec-delta` when the change has no spec delta; `document-incomplete` naming each of problem and scope that is not written; and `invalid-docs` with every validation issue of the docs with the change's delta applied. The last three concern the content of the gate; the package SHALL export them as a rule of their own, which holds whether the change is paused or not, so that an approval can check them again.

#### Scenario: No spec delta
- **WHEN** the conditions are checked for a change with a complete document and no spec delta
- **THEN** the refusal is `no-spec-delta`

#### Scenario: Incomplete document
- **WHEN** a change with a spec delta has a document with only `design`
- **THEN** the refusal is `document-incomplete` naming `problem` and `scope`

#### Scenario: Invalid docs
- **WHEN** the docs with the delta applied have two validation issues
- **THEN** the refusal is `invalid-docs` with both issues

#### Scenario: Content of a paused change
- **WHEN** the content conditions are checked for a paused change with a complete document and a valid delta
- **THEN** there is no refusal

#### Scenario: Gate can be requested
- **WHEN** a running change in `define` has problem, scope and a valid delta, and its gate is not approved
- **THEN** there is no refusal

### Requirement: Agent progress on a change
`recordProgress(id, { text, mark }, actor)` SHALL append a `progress` timeline row with the text, the mark (`progress`, `ready` or `blocked`) and the current phase and iteration, for a started, open change, paused or not. It MUST NOT change the change's phase, status or version. The text SHALL be stored trimmed, and a blank text MUST be refused with `invalid-change`. A change that is not started or is closed MUST be refused with `not-started` or `change-closed`.

#### Scenario: Progress is recorded
- **WHEN** progress `spec written` with mark `ready` is recorded in `define`
- **THEN** the timeline ends with a `progress` row holding that text, that mark and phase `define`, and the change is unchanged

#### Scenario: Blank progress
- **WHEN** progress `   ` is recorded
- **THEN** the result is `invalid-change` and no row is added

#### Scenario: Progress on a closed change
- **WHEN** progress is recorded on an abandoned change
- **THEN** the result is `change-closed` and no row is added

### Requirement: Phase gate read
The service SHALL return, for a started change, the gate of its current phase (`human`, `self` or `escalating`) and whether it is required on exit by "Spec phase without a spec delta" and "Gates on phase exit", without asking the phase exit checks. It SHALL return the listed row of one change, as "Change list read" defines it.

#### Scenario: Required only with a delta
- **WHEN** the gate of a change in `define` (gate `human`) is read before and after its first delta write
- **THEN** it is not required and then required

#### Scenario: Exit checks are not asked
- **WHEN** the gate of a change is read with a recording exit check bound
- **THEN** the check received no call

### Requirement: Preview of change names
The service SHALL answer, for a project and a list of base names in creation order, the names that creating changes with them in that order would give now, by the rule of "Change names", an earlier name of the list counting as taken. It MUST store nothing and reserve nothing.

#### Scenario: Names in creation order
- **WHEN** the project has `rate-limit` and the names of `rate-limit`, `per-ip-cap` and `rate-limit` are previewed
- **THEN** the answer is `rate-limit-2`, `per-ip-cap` and `rate-limit-3`, and creating changes with those bases in that order gives the same names

#### Scenario: Preview reserves nothing
- **WHEN** the name of `audit-log` is previewed twice
- **THEN** both answers are `audit-log` and the project has no new change

### Requirement: Messages that wake the main agent
A command that ends a wait of a change's main agent SHALL store one message with its writes, in the same transaction, as an outbox effect. The effect SHALL enqueue it without an effort trigger for the main session the change has when it runs, once per cause: the message of a Resume as an `instruction`, because the user asked for it, and that of a merged dependency as a `signal`, which starts an idle session but does not end its wait after an interrupt; a failure other than a missing session SHALL fail the effect so that it is retried. Before sending, the effect SHALL read the change and send nothing when the change is closed or paused, or when the cause no longer holds.

#### Scenario: Message survives a stop
- **WHEN** a change is resumed, the app stops before the effect ran, and starts again
- **THEN** the main session receives the message once

#### Scenario: Interrupted agent is not woken by a merge
- **WHEN** the user interrupts the main agent of a change that waits for a dependency, and the dependency is merged
- **THEN** the agent starts no turn until the user writes to it, and then receives both messages

#### Scenario: Session replaced meanwhile
- **WHEN** the main session is replaced after the change was resumed and before the effect runs
- **THEN** the successor receives the message and the earlier session none

### Requirement: Merged dependency wakes the waiting change
Recording a merge SHALL store a message for every started, open change of the project that depends on the merged change, recorded a `dependency-wait` row in its current phase iteration and has no other unmerged dependency. The text SHALL name the merged change, say that no dependency blocks any more and that a refused `next_phase` can be called again. A paused change SHALL be told by its Resume instead.

#### Scenario: Last dependency is merged
- **WHEN** `nextPhase` of change B was refused because A and C are not merged, A is merged and then C
- **THEN** B's main session receives no message after A and one after C

#### Scenario: Change that did not try to move
- **WHEN** change B depends on A, is in `define`, and A is merged
- **THEN** no message is stored for B

#### Scenario: Merged while the move is refused
- **WHEN** `nextPhase` of B has read that A is not merged, and A is merged before the move is stored
- **THEN** B moves, or its refusal is recorded before the merge and B receives one message
