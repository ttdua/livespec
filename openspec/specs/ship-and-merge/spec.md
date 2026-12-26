# ship-and-merge Specification

## Purpose

Takes a change from its approved Ship gate to a merged change: publishes the branch and its pull request, follows the checks, merges on the user's command, and then updates the living docs, issues, branches and worktrees. It also cleans up after an abandoned change.

## Requirements

### Requirement: Shipping package
The repository SHALL contain the workspace package `@livespec/shipping` at `packages/shipping`, following the workspace package conventions, with a root entry (domain types and decisions, service, watcher, effect handlers, ports, migrations, SQLite repository), `@livespec/shipping/fakes` (a fake of every port) and `@livespec/shipping/testing` (the repository contract suite). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/store`, `kysely` and `valibot`. Modules under `packages/shipping/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, or call Bun or process APIs. Repository tests MUST enforce both rules.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `fakes` and `testing` entries
- **THEN** each import succeeds and the package declares no runtime dependency outside the four allowed

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/shipping/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`

### Requirement: Shipment record
The package SHALL store at most one shipment per change, through the migration set `shipping`, with its project, the approved Ship gate request it was published for, the change branch head at that approval until its pull request is merged, its stage (`publishing`, `open`, `merging`, `landing`, `unrecorded`, `merged` or `abandoned`), the pull request (number, URL, head sha, state, checks with their required mark, time of the last push) once there is one, the merge commit once the pull request is merged, whether a newer approval waits for the end of a running merge, and the current problem (step, code and message) when a step failed. A waiting approval is no problem. A write MUST be refused when the stored version moved since it was read. `shipments(projectId)` SHALL return every shipment of the project with one query and no forge call.

#### Scenario: Restart keeps the shipment
- **WHEN** a shipment with an open pull request and two checks, one required, and an `unrecorded` shipment are stored and read by a new service on the same database
- **THEN** each is equal to the stored one

#### Scenario: One query for a project
- **WHEN** a project has 1 shipment and then 20, and `shipments` is called each time
- **THEN** both calls run one query and make no forge call

#### Scenario: Stale write is refused
- **WHEN** a shipment is saved with an expected version that is not the stored one
- **THEN** the save reports a conflict and the stored shipment is unchanged

### Requirement: Shipment events
Every write that changes a shipment's stage, its problem or its waiting approval SHALL publish one `shipment.changed` with the change id and the shipment's version after commit, so that an open board shows it. When the answer of "Checks that decide the merge" changes by time alone, the next read of the pull request SHALL publish one `shipment.changed` too, with the stored version.

#### Scenario: Problem reaches the board
- **WHEN** the fast-forward of the main clone fails for a landing change and fails again at the next synchronisation
- **THEN** one `shipment.changed` is published for the first failure and none for the second

#### Scenario: Project without CI
- **WHEN** a pull request without any check is read before and twice after the 2 minutes that follow the push
- **THEN** one `shipment.changed` is published, and the change's reason is `PR #7 has no checks`

### Requirement: Publishing on Ship gate approval
When the current phase iteration of a started, open change in a phase of kind `ship` has an approved Ship gate, and the shipment was not published for that request, the application SHALL export the change's `specs/`, push its branch and open a pull request from `livespec/<change>` to the project's integration branch. When the shipment has an open pull request, it SHALL update that pull request's title and body instead of opening one; when that pull request is closed, it SHALL open a new one. Afterwards the shipment SHALL be `open` with the pull request the forge returned. Shipping always needs an approved Ship gate, also when the pack does not require that gate to leave the phase.

#### Scenario: Approval opens the pull request
- **WHEN** the user approves the Ship gate of change `per-ip-cap` in a project with integration branch `main`
- **THEN** its specs are exported and pushed, one pull request from `livespec/per-ip-cap` to `main` exists, and the shipment is `open` with its number

#### Scenario: Second approval updates the same pull request
- **WHEN** the change returned to `build`, came back to `ship` and its new Ship gate is approved
- **THEN** the branch is pushed again, the same pull request has the new body, and no second pull request exists

#### Scenario: New gate in the same iteration publishes again
- **WHEN** a commit was made after the approval and a second Ship gate of the same phase iteration is approved
- **THEN** the branch is pushed again

#### Scenario: Unapproved gate publishes nothing
- **WHEN** a change in `ship` has an open Ship gate request and the application synchronises
- **THEN** nothing is pushed and no shipment exists

#### Scenario: Pull request closed on the forge is replaced
- **WHEN** the shipment's pull request was closed on the forge and a new Ship gate is approved
- **THEN** a new pull request is opened and stored

### Requirement: Approval after the pull request was merged
While a shipment is `merging` or `landing`, a new approval MUST NOT be published; the shipment SHALL store its request and the branch head at that moment, and commits other than that head need another Ship gate once the merge ended without being recorded. When a new approval meets a merged pull request, stored as `unrecorded` or found merged on the forge, the head stored for the approval and the branch head before the export SHALL decide: when either equals the merged head, the shipment SHALL keep that pull request, and its merge SHALL land once the branch head is the merged head; when both differ from it, the shipment SHALL forget that pull request, its merge commit and its problem, and SHALL be published with a new pull request. An approval whose request the shipment already stored is not new. When a landing overtook it and the shipment became `unrecorded`, it SHALL still be published if the head stored with it is known, the branch holds a commit after the merged head that is not the application's `specs/` export, and no such commit follows the stored head; otherwise another Ship gate is needed.

#### Scenario: Remaining commits get their own pull request
- **WHEN** pull request 7 was merged on the forge while the change branch had one unpushed commit, and the user approves a new Ship gate
- **THEN** the branch is pushed, a new pull request is opened and the shipment is `open` with it, whether the watcher or the approval saw the merge first

#### Scenario: Second pull request fails once
- **WHEN** a new approval replaces merged pull request 7, the forge answers `unavailable` to the creation, and the next synchronisation runs
- **THEN** the new pull request is opened and pull request 7 is not landed again

#### Scenario: Commit after an approval during the landing
- **WHEN** a shipment is `landing` because the main clone is dirty, the agent commits, a new Ship gate is approved, the agent commits again, and the main clone is repaired
- **THEN** the shipment is `unrecorded` with code `head-moved` and nothing is pushed, and approving another Ship gate opens a new pull request

#### Scenario: Approval during the landing is not lost
- **WHEN** a shipment is `landing` because the main clone is dirty, the agent commits, a new Ship gate is approved, nothing more is committed, and the main clone is repaired
- **THEN** a new pull request is opened with the approved commit without another Ship gate

#### Scenario: Merged pull request deleted on the forge
- **WHEN** pull request 7 is stored as merged without its merge commit, it is deleted on the forge, the agent commits, and a new Ship gate is approved
- **THEN** a new pull request is opened with the approved commit, and without the commit and the gate no second pull request is opened

#### Scenario: Approval after the docs were repaired
- **WHEN** a merged change could not be recorded because of `invalid-docs`, returned to `define`, repaired its delta without a new commit, and its new Ship gate is approved
- **THEN** the change is recorded merged with the merge commit of its pull request and no pull request is opened

### Requirement: Only approved work is published
The shipment SHALL store the change branch head at the first attempt to publish an approval, read before that attempt waits for other work on the change. When that attempt cannot read the head, a later one MUST NOT take over the head it finds, also when it met an `unrecorded` shipment: the problem SHALL have code `approval-outdated` until a new Ship gate is approved. A later attempt MUST NOT push when the branch holds, after that head, any commit that is not the application's `specs/` export; the problem SHALL then have code `approval-outdated` until a new Ship gate is approved. A commit SHALL count as that export only when it has one parent, the export's message, and changes no path outside `specs/`. An attempt MUST NOT start when the change is not in the phase iteration of the approval.

#### Scenario: Commit after a failed publish
- **WHEN** publishing failed because the forge was unreachable, the agent commits to the change branch, and publishing is repeated
- **THEN** nothing is pushed and the problem has code `approval-outdated`, and approving a new Ship gate publishes the new head

#### Scenario: Branch head unreadable at the approval
- **WHEN** the branch head cannot be read when the Ship gate is approved, the agent commits, and publishing is repeated
- **THEN** nothing is pushed and the problem has code `approval-outdated`, and approving a new Ship gate publishes the new head

#### Scenario: Branch head unreadable after a merge
- **WHEN** a shipment is `unrecorded`, the branch head cannot be read when a new Ship gate is approved, the agent commits, and the synchronisation runs
- **THEN** nothing is pushed, the shipment keeps its merged pull request and has a problem with code `approval-outdated`, and approving another Ship gate publishes the new head

#### Scenario: Commit while the approval waits for a running merge
- **WHEN** a new Ship gate is approved while the merge request waits for the forge, the agent commits, and the forge refuses the merge
- **THEN** nothing is pushed and the problem has code `approval-outdated`

#### Scenario: Export commit does not outdate the approval
- **WHEN** the export commit was made, the push failed, and publishing is repeated
- **THEN** the branch is pushed and the pull request is opened

#### Scenario: Code under the export message
- **WHEN** a commit that changes `src/a.ts` with the message of the export is made after the approval, and the publish is repeated or the user confirms the merge
- **THEN** nothing is pushed or merged, and the answers are `approval-outdated` and `head-moved`

#### Scenario: Return during a failing publish
- **WHEN** publishing failed and the change returned to `build`
- **THEN** later synchronisations push nothing

### Requirement: Publishing survives failures and stops
A failed publish SHALL keep the shipment `publishing` with the problem's step and code, and SHALL be repeated by a later synchronisation, which clears the problem on success. An approval whose event was missed SHALL be published by the synchronisation at start. When the forge answers that a pull request for the branch already exists, the application SHALL use that pull request. When publishing follows an attempt that may have created a pull request without storing it, also under a new approval, one of the branch that was merged into the integration branch with the branch head as its head SHALL be used too, instead of opening a second one, when its merge commit holds the work of that head. A pull request from a fork MUST NOT be used, changed or closed, whatever its branch is called. When the change is abandoned while it is being published, its open pull request SHALL be closed, also when the application stops before the forge answered.

#### Scenario: Approval missed before a stop
- **WHEN** a Ship gate was approved, the application stopped before publishing and it starts again
- **THEN** the pull request is opened

#### Scenario: Dirty worktree blocks the publish
- **WHEN** the change worktree has uncommitted changes outside `specs/` when the gate is approved
- **THEN** no pull request is opened and the shipment has a problem with code `dirty`, and after the uncommitted changes are discarded the next synchronisation opens the pull request and clears the problem

#### Scenario: Pull request created before a stop is found again
- **WHEN** the pull request was created on the forge, the application stopped before storing it, and publishing is repeated
- **THEN** the shipment is `open` with that pull request and no second one exists

#### Scenario: Pull request merged before it was stored
- **WHEN** the pull request was created on the forge, the application stopped before storing it, the pull request was merged on the forge, and the application starts again
- **THEN** the change is recorded merged with that pull request and no second one exists

#### Scenario: Unreadable pull request of another branch
- **WHEN** publishing is repeated without a stored pull request, and the forge finds a merged pull request of another branch whose merged head it does not show
- **THEN** that pull request is skipped and the shipment is published; one of the change's own branch keeps the shipment `publishing` with code `unavailable`

#### Scenario: Fork with the same branch name
- **WHEN** an open pull request comes from branch `livespec/per-ip-cap` of a fork, and change `per-ip-cap` is published after a stop, and later abandoned
- **THEN** the application uses and closes only its own pull request, and the one from the fork is open with its text unchanged

#### Scenario: Abandoned during the publish
- **WHEN** a change is abandoned after its branch was pushed and before its pull request is stored
- **THEN** the pull request is closed on the forge and the shipment stays `abandoned`

#### Scenario: Stop during an abandoned publish
- **WHEN** a change is abandoned while the forge creates its pull request, and the application stops before the answer and starts again
- **THEN** the pull request is found by its head branch and closed

### Requirement: Pull request text
The pull request title SHALL be `<change name>: <first line of the change's summary>`, at most 120 characters. Its body SHALL hold the summary, one line per spec item the change adds, changes or removes (or `No spec change.`), and one line `Refs #<n>` per linked issue in ascending order; for a change created by a Shaping, the open issues that carry its label are linked issues. No title, body or squash commit message written by the application MUST contain a closing keyword (`close`, `fix`, `resolve` and their forms, in any case) followed by an issue reference (`#n`, `GH-n`, `owner/repo#n` or an issue URL), also when only spaces, punctuation, Markdown markup, HTML tags, HTML comments or character references stand between them, however long; such a keyword and a colon after it SHALL be replaced by `Refs`, and the markup SHALL stay. The pull request's own number at the end of the squash title is no issue reference.

#### Scenario: Standard description
- **WHEN** change `per-ip-cap` with summary `Cap requests per IP`, one added requirement `Per-IP cap` and linked issues 20 and 12 is published
- **THEN** the title is `per-ip-cap: Cap requests per IP`, and the body holds the summary, a line naming the added requirement, `Refs #12` and `Refs #20` in that order

#### Scenario: Closing keyword is defused
- **WHEN** the summary contains `Fixes: #12`, `closes acme/api#7` and `Resolved https://github.com/acme/api/issues/9`
- **THEN** the body contains `Refs #12`, `Refs acme/api#7` and `Refs https://github.com/acme/api/issues/9`, and no closing keyword before an issue reference

#### Scenario: Closing keyword in markup
- **WHEN** the summary contains `**Fixes** #12`, `Fixes GH-9` and `closes <https://github.com/acme/api/issues/7>`
- **THEN** the body contains `**Refs** #12`, `Refs GH-9` and `Refs <https://github.com/acme/api/issues/7>`

#### Scenario: Closing keyword in HTML
- **WHEN** the summary contains `<b>Fixes</b> #12`, `closes <!-- see --> #7` and `Resolves&nbsp;#9`
- **THEN** the body contains `<b>Refs</b> #12`, `Refs <!-- see --> #7` and `Refs&nbsp;#9`

#### Scenario: Issue known by its label
- **WHEN** a change `per-ip-cap` created by a Shaping has no stored issue link, open issue 12 carries the label `livespec:per-ip-cap`, and the change is published and merged
- **THEN** the pull request body and the squash message contain `Refs #12`

#### Scenario: Change without a delta or issues
- **WHEN** a change without a spec delta and without linked issues is published
- **THEN** the body contains `No spec change.` and no `Refs` line

### Requirement: Watching pull requests
The application SHALL read the pull request and its checks of every `open` shipment, and of every `publishing` shipment that has a pull request, from the forge, every 30 seconds while it is open and the answer of "Checks that decide the merge" is `checks-pending`, and every 5 minutes otherwise, and SHALL store what it read. When the stored pull request state, head sha or checks changed, it SHALL publish one `pull-request.checks-changed` with the change, the number and the check summary state after commit; when nothing changed it MUST publish nothing. A failed read SHALL keep the stored state and be logged with its code. A stored pull request that the forge answers with `not-found` SHALL count as closed, in every read of it, but only when the forge still lists the open items of the repository and the pull request is not stored as merged; otherwise the read has failed. A forge can name a head that was pushed while it merged. Before a merged pull request is stored or landed, the application SHALL therefore fetch the main clone and check that the merge commit holds the work of the head the forge names, when the clone knows that head; when it does not hold it, the head stored before SHALL be the merged head if the merge commit holds that one, and otherwise the pull request MUST NOT be recorded as merged (`head-moved`), and only another Ship gate SHALL publish anything after it. This holds for a stored pull request; one whose creation was not stored is used only as "Publishing survives failures and stops" says. A fetch or check that fails is a failed read. When the clone does not know the merge commit after a fetch, the shipment SHALL become `unrecorded` with `merge-commit-missing`, and a later synchronisation SHALL look for the commit again under the conditions of "Merge that cannot be recorded"; until it is found, nothing SHALL be published in its place. A merge the application sent itself, guarded by its head, needs no check. Watching SHALL start with the application and stop on disposal.

#### Scenario: Check result is stored and published once
- **WHEN** a check of an open pull request goes from pending to success and the pull request is read twice
- **THEN** the stored check is `success` and one `pull-request.checks-changed` with state `success` is published

#### Scenario: Polling slows down when checks are settled
- **WHEN** the deciding checks are pending, then succeed
- **THEN** the pull request is read again after 30 seconds while they are pending, and after 5 minutes once they succeeded

#### Scenario: Failed read keeps the state
- **WHEN** the forge answers `rate-limited` to a read
- **THEN** the stored state is unchanged, no event is published and a `warn` entry carries the change id and the code

#### Scenario: Merged on the forge during a push
- **WHEN** pull request 7 is open at `c1`, `c2` is approved, the forge merges pull request 7 at `c1` while `c2` is pushed, and then names `c2` as its head
- **THEN** the change is not recorded merged, nothing local or remote is removed, and `c2` gets a new pull request without another Ship gate

#### Scenario: Merge that git cannot repeat
- **WHEN** pull request 7 is merged on the forge with a result that holds neither the named nor the stored head, and three synchronisations run
- **THEN** the shipment is `unrecorded` with code `head-moved`, nothing is pushed and no second pull request exists, until another Ship gate is approved

#### Scenario: Merge commit not in the clone yet
- **WHEN** pull request 7 was merged on the forge, the fetch succeeds without its merge commit, and a later synchronisation finds that commit
- **THEN** the shipment is first `unrecorded` with code `merge-commit-missing`, and the change is then recorded merged without another pull request

#### Scenario: Pull request deleted on the forge
- **WHEN** the outcome of a merge is unknown, the pull request is then deleted on the forge, and the synchronisation runs
- **THEN** the shipment is `open` with a closed pull request, the change can be abandoned, and a new Ship gate opens another pull request

#### Scenario: Repository no longer visible
- **WHEN** a shipment is `merging` and the forge answers `not-found` to the pull request and to the list of open items
- **THEN** the shipment stays `merging` with its pull request unchanged

#### Scenario: Stopped watcher reads nothing
- **WHEN** the application is disposed
- **THEN** no further forge read is made

### Requirement: Checks that decide the merge
Whether checks allow a merge SHALL be decided from the pull request's checks: when at least one is marked required, only the required ones decide; otherwise every check decides. A deciding check that failed MUST give `checks-failed`, else a pending one `checks-pending`. Without any check the answer SHALL be `checks-pending` until 2 minutes after the last push, and `no-checks` afterwards.

#### Scenario: Optional failure does not block
- **WHEN** required check `ci-ok` succeeded and check `lint-docs`, which is not required, failed
- **THEN** the checks allow the merge

#### Scenario: Required check pending or failed
- **WHEN** required check `ci-ok` is pending, and then failed, while every other check succeeded
- **THEN** the answers are `checks-pending` and `checks-failed`

#### Scenario: No required check
- **WHEN** no check is marked required and one of three checks failed
- **THEN** the answer is `checks-failed`

#### Scenario: No checks right after the push
- **WHEN** a pull request has no check 119 seconds after the push, and still none 120 seconds after it
- **THEN** the answers are `checks-pending` and `no-checks`

### Requirement: Merge command
Merging SHALL take the change, the actor, the head sha the user saw, `confirmed` and optionally `withoutChecks`. It MUST be refused, checked in this order and before any merge request, with `actor-not-allowed` unless the actor is `user`; `confirmation-required` unless `confirmed` is true; `not-published` without a shipment, or while it is `publishing` or `abandoned`; `not-in-ship-phase` unless the change is in a phase of kind `ship`; `phase-incomplete` listing every issue that blocks the merge of the change; `worktree-dirty` when the change worktree has uncommitted changes; `pull-request-closed`; `base-changed` when the pull request's base is not the project's integration branch; `head-moved` when the forge's pull request head differs from the change branch head or from the head the user saw, or when the branch holds, after the head of the approval, a commit that is not the application's `specs/` export; and `checks-failed`, `checks-pending` or, unless `withoutChecks` is true, `no-checks`. The pull request and its checks SHALL be read from the forge for this decision, not from the store. A pull request found merged on the forge SHALL land instead of being refused. A refused merge MUST leave the shipment `open`.

#### Scenario: Merge refused while a required check is pending or failing
- **WHEN** the user confirms the merge while a required check is pending, and again while it is failing
- **THEN** the results are `checks-pending` and `checks-failed` and no merge request is sent

#### Scenario: Stored state is not trusted
- **WHEN** the stored checks are `success`, a required check now fails on the forge, and the user confirms the merge
- **THEN** the result is `checks-failed`

#### Scenario: Only the user merges
- **WHEN** a merge is requested with actor `agent`
- **THEN** the result is `actor-not-allowed`

#### Scenario: Merge needs confirmation
- **WHEN** the user merges without `confirmed`
- **THEN** the result is `confirmation-required`

#### Scenario: No CI needs an acknowledgement
- **WHEN** a pull request has no check 5 minutes after the push, and the user confirms the merge first without and then with `withoutChecks`
- **THEN** the first result is `no-checks` and the second merges

#### Scenario: Commit after the approval
- **WHEN** the change branch has a commit that was not pushed and the user confirms the merge
- **THEN** the result is `head-moved` and no merge request is sent

#### Scenario: Commit pushed outside the application
- **WHEN** a commit was made after the approval and pushed by hand, so that the pull request, the branch and the user's view have the same head, and the user confirms the merge
- **THEN** the result is `head-moved` and no merge request is sent, and after a new Ship gate is approved the merge is allowed

#### Scenario: Pull request retargeted on the forge
- **WHEN** the base of the pull request was changed to `release` on the forge and the user confirms the merge
- **THEN** the result is `base-changed` and no merge request is sent

#### Scenario: Unmet exit condition
- **WHEN** a dependency of the change is not merged and its delta has a conflict, and the user confirms the merge
- **THEN** the result is `phase-incomplete` listing both

### Requirement: One merge at a time
Storing a shipment as `merging` MUST be refused with `other-merge-in-progress`, naming the change, while another shipment of the project is `merging` or `landing`: its delta is not in the living docs yet, so the docs check of this merge would not see it. It MUST be refused with `change-moved` when the change was returned or abandoned after the merge was decided. A check update stored by the watcher in between MUST NOT refuse it. Neither refusal SHALL send a merge request.

#### Scenario: Another change is landing
- **WHEN** change A is merged and waits for the main clone, and the user confirms the merge of change B
- **THEN** the result is `other-merge-in-progress` naming A, and after A is recorded merged the merge of B is allowed

#### Scenario: Return while the forge is read
- **WHEN** the user confirms a merge and the change returns to `build` while its checks are read from the forge
- **THEN** the result is `change-moved` and no merge request is sent

### Requirement: Squash merge
An allowed merge SHALL store the shipment as `merging`, then squash-merge the pull request guarded by its head sha with the title of "Pull request text" followed by ` (#<number>)` and a message that holds only the `Refs` lines, or `No linked issue.` when there is none, so that the forge puts no text of its own there, and store the merge commit with stage `landing`. When the forge refuses, the shipment SHALL return to `open` with result `merge-refused`. When the outcome is unknown, the application MUST only read the pull request: a merged one SHALL continue as `landing`, an open or closed one SHALL return to `open` with that state, or to `publishing` when a newer approval was stored during the merge, and an unreadable one SHALL stay `merging` until a later synchronisation can read it. A synchronisation MUST NOT act on a shipment whose merge command is still running. Repeating a confirmed command of the user for a shipment that is `merging`, `landing`, `unrecorded` or `merged` SHALL return the shipment without any further check or merge request.

#### Scenario: Merge is a squash
- **WHEN** the user confirms the merge of pull request 7 of change `per-ip-cap`, whose title was edited on the forge to `Fixes #12`, with every check green
- **THEN** one squash merge is sent with title `per-ip-cap: Cap requests per IP (#7)`, the `Refs` lines as message and the expected head sha

#### Scenario: Answer lost after the forge merged
- **WHEN** the merge request times out although the forge merged the pull request
- **THEN** the change is recorded merged with the merge commit read from the pull request, and one merge request was sent

#### Scenario: Stop during the merge
- **WHEN** the application stops with the shipment `merging`, and starts again while the pull request is open
- **THEN** the shipment is `open` and no merge request was sent at start

#### Scenario: Synchronisation during a slow merge
- **WHEN** a synchronisation starts while the forge has not answered the merge request yet
- **THEN** the shipment stays `merging` until the command ends, and the change is recorded merged

#### Scenario: Pull request closed after a lost answer
- **WHEN** the merge request got no answer and the pull request is then read as closed
- **THEN** the shipment is `open` with a closed pull request, and the change can be returned

#### Scenario: Forge refuses the merge
- **WHEN** the forge answers `conflict` and the pull request is still open
- **THEN** the result is `merge-refused` and the shipment is `open`

#### Scenario: Repeated merge command
- **WHEN** the user confirms the merge of a change that is already merged
- **THEN** the result is the merged shipment and no merge request is sent

### Requirement: Landing a merged pull request
For a shipment in `landing`, the application SHALL first fast-forward the project's main clone and check that its integration branch contains the merge commit, and only then record the change merged with that commit. A failed fast-forward SHALL keep the shipment `landing` with a problem of step `main-clone` and its code, and SHALL be repeated by later synchronisations. While a shipment is `merging` or `landing`, abandoning or returning its change MUST be refused with `merge-in-progress`. A dependent change MUST NOT become `ready` before the main clone contains the merge commit.

#### Scenario: Next worktree starts from the merged code
- **WHEN** change A is merged and change B, which depends only on A, is started
- **THEN** the head of B's new worktree contains A's merge commit

#### Scenario: Main clone cannot be fast-forwarded
- **WHEN** the main clone has a local commit the remote does not have and the pull request of change A was merged
- **THEN** A stays open with a problem of step `main-clone` and code `not-fast-forward`, and B is not `ready`; after the clone is repaired, the next synchronisation records A merged and B is `ready`

#### Scenario: Abandon while the forge merges
- **WHEN** the user abandons a change while the merge request waits for the forge
- **THEN** the result is `merge-in-progress` and the change is recorded merged afterwards

#### Scenario: Stop between the merge and the record
- **WHEN** the application stops after the forge merged and before the change is recorded merged, and starts again
- **THEN** the change is recorded merged and its new doc versions exist once

### Requirement: Merge that cannot be recorded
A merged pull request SHALL become `unrecorded`, with a problem of step `record`, when its base is not the integration branch (`base-changed`), its head differs from the change branch head (`head-moved`), the main clone was updated and does not contain the merge commit (`merge-commit-missing`), or recording the change is refused (that code, with a message naming what blocks it). An `unrecorded` change MAY be returned or abandoned and MUST NOT hold back other merges. Synchronisations SHALL repeat its landing only while the change is in `ship` with an approved Ship gate and the branch head equals the merged head; a repeat that fails keeps it `unrecorded`.

#### Scenario: Living docs changed by another merge
- **WHEN** change B was merged on the forge and its delta became invalid because change A added the same requirement
- **THEN** B is `unrecorded` with code `phase-incomplete`, and B can be returned to `define`

#### Scenario: Abandon after a refused record
- **WHEN** the user abandons an `unrecorded` change
- **THEN** the change is abandoned and its shipment is `abandoned`

#### Scenario: New commits are not recorded as merged
- **WHEN** an `unrecorded` change returned to `build`, got a new commit, its new Ship gate is approved, and a synchronisation runs before the approval is published
- **THEN** the change is not recorded merged, and publishing opens a new pull request

#### Scenario: Dirty main clone after a refusal
- **WHEN** the main clone becomes dirty while a change is `unrecorded` and its landing is repeated
- **THEN** the change is still `unrecorded` and can be abandoned

#### Scenario: Merge commit removed from the integration branch
- **WHEN** the integration branch was rewritten without the merge commit and the main clone follows it
- **THEN** the shipment is `unrecorded` with code `merge-commit-missing`

### Requirement: Merge made on the forge
A pull request found `merged` on the forge without a merge command SHALL land the same way, also when it is found while a newer approval is still `publishing`. When the change is not in a phase of kind `ship`, the shipment SHALL become `unrecorded` with code `not-in-ship-phase`.

#### Scenario: Merged on the forge
- **WHEN** a pull request with an approved Ship gate is merged on the forge and then read
- **THEN** the main clone is fast-forwarded and the change is recorded merged with the forge's merge commit

#### Scenario: Unpushed commits
- **WHEN** the pull request was merged on the forge and the change branch has a commit that was never pushed
- **THEN** the change stays open and the shipment is `unrecorded` with code `head-moved`

#### Scenario: Merged while a second publish fails
- **WHEN** a second publish of a change stopped with `approval-outdated` and its pull request is then merged on the forge
- **THEN** the merge is found by the watcher and the shipment leaves `publishing`

#### Scenario: Merged while the change is in build
- **WHEN** a change returned to `build` and its open pull request is merged on the forge
- **THEN** the shipment is `unrecorded` with code `not-in-ship-phase` and the change's reasons include `system-problem`

### Requirement: Closing issues after a merge
After a change is recorded merged, the application SHALL close every open issue linked to it whose other linked changes are all merged or abandoned, after adding one comment that names the merged changes and the pull request. Links SHALL come from approved Shapings and chat attaches, from the labels `livespec:<change>` on the issue and, for a change created by a Shaping, from the open issues that carry its label. An issue with another open change MUST stay open without a comment. A repeated run MUST NOT comment twice, and an issue that is closed or unknown on the forge SHALL be left alone. A label that names no change of the project MUST NOT keep an issue open. When the project was removed, the step SHALL end without a forge call. An abandon MUST NOT close an issue.

#### Scenario: Last change closes the issue
- **WHEN** issue 12 is linked to changes A and B, A is merged and B is merged afterwards
- **THEN** issue 12 stays open without a comment after A, and is closed with one comment naming A and B after B

#### Scenario: Issue with another open change stays open
- **WHEN** issue 12 is linked to change A by a Shaping and carries the label of open change C, and A is merged
- **THEN** issue 12 stays open and has no new comment

#### Scenario: Issue created by a Shaping
- **WHEN** an approved Shaping created an issue with the label `livespec:per-ip-cap` for change `per-ip-cap`, and the change is merged
- **THEN** that issue is closed with one comment

#### Scenario: Repeat after the comment
- **WHEN** the comment was written, closing the issue failed, and the step is repeated
- **THEN** the issue is closed and has one comment

#### Scenario: Label of an unknown change
- **WHEN** issue 12 carries the label `livespec:old-name`, no change of the project has that name, and its only linked change is merged
- **THEN** issue 12 is closed

#### Scenario: Abandoned change does not keep an issue open
- **WHEN** issue 12 is linked to abandoned change B and to change A, and A is merged
- **THEN** issue 12 is closed

### Requirement: Clean-up after a merge
After a change is recorded merged, the application SHALL remove its worktree, its unit worktrees and their local branches, and delete the remote branch `livespec/<change>`. When a worktree has uncommitted changes, the branch head is not the merged head, or a unit branch has a commit the merged head does not contain, it MUST keep the local worktrees and branches, log a `warn` entry and still delete the remote branch. A local removal that fails, a status that timed out included, MUST NOT keep the remote branch from being deleted, and SHALL be repeated. Removing what is already gone SHALL succeed, and when the project was removed the clean-up SHALL end without a forge call.

#### Scenario: Branch and worktrees removed
- **WHEN** a merged change had a worktree and one leftover unit worktree
- **THEN** neither worktree, no local branch of the change and no remote branch `livespec/<change>` exists

#### Scenario: Unmerged work is kept
- **WHEN** the change worktree has a commit made after the merge
- **THEN** the worktree and local branch still exist, the remote branch is deleted and one `warn` entry names the change

#### Scenario: Local removal fails
- **WHEN** a change is merged and removing its local worktrees fails with `failed`
- **THEN** the remote branch is deleted and the local removal is tried again

#### Scenario: Unmerged unit branch is kept
- **WHEN** a dropped unit has a clean worktree with a commit that was never merged into the change
- **THEN** the worktrees and local branches still exist and one `warn` entry names the change

#### Scenario: Repeated clean-up
- **WHEN** the clean-up runs twice
- **THEN** both runs succeed

### Requirement: Clean-up after an abandon
After a change is abandoned, the application SHALL close its open pull request and, for each open issue linked to it, add a one-line comment naming the abandoned change and remove the label `livespec:<change>`. A pull request already closed or merged on the forge SHALL count as closed, also when the forge does not show its merged head. It MUST keep the change's branch and worktrees. A repeated run MUST NOT comment twice. When the project was removed, the clean-up SHALL end without a forge call. A change without a pull request, linked issues or a Shaping SHALL cause no forge call.

#### Scenario: Abandon with a pull request
- **WHEN** change `per-ip-cap` with open pull request 7 and linked issue 12 is abandoned
- **THEN** pull request 7 is closed, issue 12 is open without the label `livespec:per-ip-cap` and with one new comment, and the change worktree still exists

#### Scenario: Pull request merged unseen
- **WHEN** the pull request was merged on the forge, the application has not read it yet, and the change is abandoned
- **THEN** no close is sent and the comment and label steps still run

#### Scenario: Abandon before any pull request
- **WHEN** a not-started change linked to issue 12 is abandoned
- **THEN** issue 12 loses the label and gets one comment

#### Scenario: Forge unreachable during the abandon
- **WHEN** the forge answers `unavailable` while a change is abandoned, and is reachable at the retry
- **THEN** the change is abandoned at once and the pull request and label are handled by the retry

#### Scenario: Access lost during the abandon
- **WHEN** a change with open pull request 7 is abandoned while the forge answers `not-found` to every call, and the access is back at the retry
- **THEN** the first attempt fails and the retry closes pull request 7

#### Scenario: Nothing on the forge
- **WHEN** a change without a shipment, linked issues or a Shaping is abandoned
- **THEN** no forge call is made and no effect fails

### Requirement: Issues a merge will close
`issuesOf(changeId)` SHALL return each open issue linked to the change with its number, whether merging the change closes it, and the names of the other open changes that keep it open, so that the Ship gate can show them. When the forge cannot be read, it SHALL return the issues known from the store with `complete` false.

#### Scenario: Issues listed for the Ship gate
- **WHEN** a change is linked to issue 12 only by itself and to issue 20, which is also linked to open change C
- **THEN** the result lists 12 as closing and 20 as not closing with `C`, and `complete` is true

#### Scenario: Forge unreachable
- **WHEN** the forge answers `unavailable`
- **THEN** the issues known from the store are returned with `complete` false

### Requirement: Shipping status reasons
A change's status reasons SHALL include, read from the store with a fixed number of queries per project, while the change is in a phase of kind `ship`: `external-wait` while its shipment is `publishing`, `open`, `merging` or `landing`, with a detail that says what is awaited; and `system-problem` with the problem's message when the shipment has a problem or its pull request was closed on the forge. An `unrecorded` shipment SHALL give its `system-problem` in every phase.

#### Scenario: CI running
- **WHEN** a change in `ship` has open pull request 7 with a pending check
- **THEN** its reasons include `external-wait` with detail `CI running on PR #7`

#### Scenario: Approval waiting for a merge
- **WHEN** a new Ship gate is approved while the shipment of the change is `merging` pull request 7
- **THEN** its only reason from the shipment is `external-wait`, and it has no `system-problem`

#### Scenario: Ready and failed checks
- **WHEN** the checks of pull request 7 allow the merge, and later a deciding check fails
- **THEN** the details are `PR #7 ready to merge` and `Checks failed on PR #7`

#### Scenario: Pull request without checks
- **WHEN** pull request 7 has no check 5 minutes after the push
- **THEN** the detail is `PR #7 has no checks`

#### Scenario: Problem shown
- **WHEN** the main clone of a landing change cannot be fast-forwarded
- **THEN** the change's status is `blocked` with a `system-problem` reason naming the main clone

#### Scenario: Returned change
- **WHEN** a change whose pull request is open, or whose publish failed, returned to `build`
- **THEN** it has no reason from its shipment

### Requirement: Durable docs check of the ship phase
In every phase of kind `ship`, an exit check SHALL report one issue per conflict of the change's delta (code `spec-conflict`) and one per validation error of the docs with the delta applied (code `invalid-docs`), each naming the item. It MUST run whether or not the pack names the `durable-docs` check.

#### Scenario: Invalid docs block the merge
- **WHEN** the delta of a change in `ship` adds a requirement without a scenario
- **THEN** the issues that block its merge include `invalid-docs` naming that requirement

#### Scenario: Other phases are not checked
- **WHEN** the same change is in `build`
- **THEN** the check reports nothing

### Requirement: Shipping observability
Every service operation SHALL run in a span `shipping.<operation>` with the change id, and a refusal SHALL set `error.code`. Logs, spans and stored problems MUST carry ids, numbers, codes and fixed messages only, never a token, an issue text or a pull request body.

#### Scenario: Refused merge is traced
- **WHEN** a merge is refused with `checks-pending`
- **THEN** span `shipping.merge` has the change id and `error.code` `checks-pending`

#### Scenario: Token stays out of logs
- **WHEN** a push fails with a token `secret-token` in use and a recording logger and tracer
- **THEN** no recorded message, field, attribute or stored problem contains `secret-token`

### Requirement: Every failed issue step is reported
When the application works through the issues of a merged or abandoned change and the step of more than one issue fails, the first failure SHALL fail the step, so that it is repeated, and each further failure SHALL be logged as one warning with the change id, the issue number and the failed operation with its code, or the error name when no operation answered. The log MUST NOT hold a message of the forge or a text of an issue. One failed issue MUST NOT hold back the others.

#### Scenario: Two issues fail
- **WHEN** change A with linked issues 12, 13 and 14 is merged, closing issue 12 fails with `unavailable` and closing issue 13 fails with `unauthorized`
- **THEN** the step fails with the failure of issue 12, one warning names change A, issue 13, `closeIssue` and `unauthorized`, and issue 14 is closed

#### Scenario: One issue fails
- **WHEN** only the step of issue 12 fails
- **THEN** the step fails with that failure and no warning about an issue is logged
