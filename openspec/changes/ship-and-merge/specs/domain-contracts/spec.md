## MODIFIED Requirements

### Requirement: ForgePort pull requests
`ForgePort` SHALL create, update, get (with its comments) and close a pull request; get the check summary of its head (`none`, `pending`, `success` or `failure`, with each check); squash-merge it only when its head is the expected head sha, returning the merge commit sha; and delete a branch of the repository, where deleting a branch that does not exist SHALL succeed. A merged pull request SHALL read with its merge commit sha, and any other MUST read without one. The head of a merged pull request SHALL be the branch name and the head sha it was merged with, also after the branch moved or was deleted. When the forge does not show the merged head, the read MUST fail with `unavailable`, and the error's details SHALL hold the branch name as `head`, and `fromFork: true` for a fork. A pull request whose head branch is not in the repository itself, a deleted fork included, SHALL read with `fromFork: true`, and any other MUST read without that mark. Each check SHALL have its name, its state, optionally its URL, and `required: true` when the forge requires it to merge into the pull request's base branch. A required check that has not reported SHALL be listed as `pending` and MUST count in the summary's state. When the forge does not show which checks are required, no check MUST be marked.

#### Scenario: Pull request lifecycle
- **WHEN** a pull request is created from the fixture head branch to the base branch, its title is updated, and it is read
- **THEN** it is open and shows the new title, its head and base branches and its head commit sha

#### Scenario: Pull request without checks
- **WHEN** the check summary of a pull request whose head has no checks is read
- **THEN** its state is `none` and it lists no checks

#### Scenario: Squash merge requires the expected head
- **WHEN** a pull request is squash-merged with an expected head sha that is not its head
- **THEN** the result is an error with code `conflict` and the pull request stays open

#### Scenario: Squash merge closes the pull request
- **WHEN** an open pull request is squash-merged with its current head sha
- **THEN** the result carries the merge commit sha and reading the pull request reports `merged` with the same sha

#### Scenario: Branch moved after the merge
- **WHEN** a pull request is merged at `c1`, commit `c2` is pushed to its branch, and the branch is then deleted
- **THEN** after each of the two steps the pull request reads with the name of its branch and head sha `c1`

#### Scenario: Merged pull request cannot merge again
- **WHEN** a merged pull request is squash-merged again
- **THEN** the result is an error with code `conflict`

#### Scenario: Closed pull request
- **WHEN** an open pull request is closed and read
- **THEN** it reports `closed`

#### Scenario: Deleted branch
- **WHEN** the fixture head branch is deleted twice and a pull request from it is then created
- **THEN** both deletions succeed and the creation fails

#### Scenario: Pull request from a fork
- **WHEN** the forge fake holds one pull request from branch `x` of the repository and one from branch `x` of a fork
- **THEN** only the second reads with `fromFork: true`

#### Scenario: Required check that has not reported
- **WHEN** the forge fake requires checks `ci-ok` and `e2e` and holds one successful run `ci-ok` and one successful run `lint`
- **THEN** the summary is `pending` and lists `ci-ok` as `success` and required, `lint` as `success` without the mark, and `e2e` as `pending` and required

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 52 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `shaping.activated`, `shaping.declined`, `shaping.step-recorded`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `request.revised`, `request.changes-requested`, `request.withdrawn`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`, `project.removed`, `units.changed`, `chat.message-posted`, `reviews.changed`, `scouts.changed`, `session.state-changed`, `forge-item.changed`, `shipment.changed`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `shaping.activated` and `shaping.declined` have `shapingId`; `shaping.step-recorded` has `shapingId` and `step` (`sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `changes-requested` or `progress`); `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `request.revised` has `requestId`, `round` and `revision`; `request.changes-requested` has `requestId` and `round`; `request.withdrawn` has `requestId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`none`, `pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`); `project.removed` has `repo`; `units.changed` has `changeId` and `version` (the change's unit plan version after the write); `chat.message-posted` has `messageId` and `author` (`user` or `orchestrator`); `reviews.changed` has `changeId` and `version` (the change's review version after the write); `scouts.changed` has `surveyId` (a session id) and `version` (the survey's version after the write); `session.state-changed` has `sessionId`, `state` (`pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`) and exactly one of `changeId` and `shapingId`; `forge-item.changed` has `kind` (`issue` or `pull-request`), `number` and `version` (the version of the stored copy after the write); `shipment.changed` has `changeId` and `version` (the shipment's version after the write)

#### Scenario: Session activity event
- **WHEN** a `session.activity` event is sampled
- **THEN** it has `sessionId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

#### Scenario: Workflow outcome events
- **WHEN** a unit-scoped review, a whole-change review, a finished unit attempt and a decider decision are sampled as events
- **THEN** the unit review's `review.finished` has a `unitId`, the whole-change review's has none, `unit.attempt-finished` has `round` and `outcome`, and `decider.decided` has `decision`, `entry` and `failedEntries`, and each sample type-checks as a `DomainEvent`

#### Scenario: Input and routing events
- **WHEN** an `input.state-changed` event for a transfer and a `message.routed` event for an `attach` and for a `reply` are sampled
- **THEN** the first has `inputId`, `sessionId` and `state` `transferred`, the `attach` one has a `changeId`, the `reply` one has none, and each sample type-checks as a `DomainEvent`

#### Scenario: Change lifecycle events
- **WHEN** a `change.priority-changed`, a `change.dependencies-changed`, a `change.phase-returned`, a `change.session-replaced` and a `change.step-recorded` event are sampled
- **THEN** the first has `changeId` and `priority`, the second `changeId` and `dependsOn`, the third `changeId`, `phaseId`, `phaseKind`, `iteration` and `reason`, the fourth `changeId` and `sessionId`, the fifth `changeId` and `step`, and each sample type-checks as a `DomainEvent`

#### Scenario: Request round events
- **WHEN** a `request.revised`, a `request.changes-requested` and a `request.withdrawn` event are sampled
- **THEN** the first has `requestId`, `round` and `revision`, the second `requestId` and `round`, the third `requestId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Docs live signals
- **WHEN** a `doc.delta-changed` event and a `doc.locks-changed` event are sampled
- **THEN** the first has `changeId` and `itemIds`, the second has `changeId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Shaping lifecycle events
- **WHEN** a `shaping.activated`, a `shaping.declined` and a `shaping.step-recorded` event are sampled
- **THEN** the first two have `shapingId`, the third has `shapingId` and `step`, and each sample type-checks as a `DomainEvent`

#### Scenario: Decider event with a tier move
- **WHEN** a `decider.decided` event is sampled with tier `requested` `deep` and `used` `broad`, and another without a tier
- **THEN** both type-check as a `DomainEvent`

#### Scenario: Project removed event
- **WHEN** a `project.removed` event is sampled
- **THEN** it has `repo` and type-checks as a `DomainEvent`

#### Scenario: Units changed event
- **WHEN** a `units.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Chat message event
- **WHEN** a `chat.message-posted` event is sampled for a user message
- **THEN** it has `messageId` and `author` `user` and type-checks as a `DomainEvent`

#### Scenario: Reviews changed event
- **WHEN** a `reviews.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Scouts changed event
- **WHEN** a `scouts.changed` event is sampled
- **THEN** it has `surveyId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Session state event
- **WHEN** a `session.state-changed` event is sampled for a session of a change and for one of a Shaping
- **THEN** the first has `sessionId`, `state` and `changeId`, the second `sessionId`, `state` and `shapingId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Forge item changed event
- **WHEN** a `forge-item.changed` event is sampled for pull request 30
- **THEN** it has `kind` `pull-request`, `number` 30 and `version` and type-checks as a `DomainEvent`

#### Scenario: Shipment changed event
- **WHEN** a `shipment.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

### Requirement: GitPort commits and history
`GitPort` SHALL report the status of a working directory (branch, head sha, clean or not, changed paths, and a mark when a submodule is initialised in it), commit every change with a message and trailers, read a commit (sha, message, trailers, parents), list the paths a commit changed against its first parent (every path of a commit without a parent; a renamed file as both its old and its new path), resolve a ref to a sha, test whether one commit is an ancestor of another, test whether a merge commit holds the work of a head however it was merged (merge commit, squash, rebase or fast-forward; `not-found` when one of the two is unknown), give the best common ancestor of two commits (`not-found` when they have none), and give the size of the diff between two commits: the number of changed files, a rename counting as two, and the number of added plus deleted lines, a binary file counting no line.

#### Scenario: Commit records message and trailers
- **WHEN** a file is written in a worktree and committed with message `M` and trailer `Livespec-Unit: c/u`
- **THEN** the status is clean, and the new head has message `M`, the trailer `Livespec-Unit` with value `c/u`, and the previous head as its only parent

#### Scenario: Nothing to commit
- **WHEN** a clean worktree is committed
- **THEN** the result is an error with code `nothing-to-commit`

#### Scenario: Dirty status lists changed paths
- **WHEN** a file `a.txt` is written in a clean worktree
- **THEN** the status is not clean and its changed paths contain `a.txt`

#### Scenario: Ancestry is reported
- **WHEN** a commit is made on a branch
- **THEN** the previous head is an ancestor of the new head and the new head is not an ancestor of the previous head

#### Scenario: Merge base after a merge
- **WHEN** branch `x` was cut from `main` at `m1`, `main` moved to `m2` and was merged into `x`, and the merge base of `main` and `x` is asked
- **THEN** it is `m2`

#### Scenario: Diff size
- **WHEN** a commit adds a file of 3 lines and changes one line of another file, and the diff from its parent is measured
- **THEN** it has 2 files and 5 lines

#### Scenario: Diff of a commit with itself
- **WHEN** the diff from a commit to itself is measured
- **THEN** it has 0 files and 0 lines

#### Scenario: Work of a merged head
- **WHEN** a branch with commits `c1` and `c2` is merged into `main` by a merge commit, a squash, a rebase and a fast-forward, `main` having moved on before all but the last, and `c3` is then committed to the branch
- **THEN** each merge commit holds the work of `c2` and does not hold that of `c3`, also when `main` changed lines next to those of the branch

#### Scenario: Status with an initialised submodule
- **WHEN** the status of a clean worktree is read before and after its submodule is initialised
- **THEN** only the second has `hasSubmodules: true`

#### Scenario: Paths of a commit
- **WHEN** a commit changes `a.txt`, removes `b.txt` and renames `c.txt` to `specs/c.txt`
- **THEN** its changed paths are `a.txt`, `b.txt`, `c.txt` and `specs/c.txt`
