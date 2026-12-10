## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 32 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `request.opened`, `request.answered`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`) and `failedEntries` (the entries that failed before it, in order); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged` or `transferred`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`)

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

#### Scenario: Workflow outcome events
- **WHEN** a unit-scoped review, a whole-change review, a finished unit attempt and a decider decision are sampled as events
- **THEN** the unit review's `review.finished` has a `unitId`, the whole-change review's has none, `unit.attempt-finished` has `round` and `outcome`, and `decider.decided` has `decision`, `entry` and `failedEntries`, and each sample type-checks as a `DomainEvent`

#### Scenario: Input and routing events
- **WHEN** an `input.state-changed` event for a transfer and a `message.routed` event for an `attach` and for a `reply` are sampled
- **THEN** the first has `inputId`, `sessionId` and `state` `transferred`, the `attach` one has a `changeId`, the `reply` one has none, and each sample type-checks as a `DomainEvent`

#### Scenario: Docs live signals
- **WHEN** a `doc.delta-changed` event and a `doc.locks-changed` event are sampled
- **THEN** the first has `changeId` and `itemIds`, the second has `changeId`, and each sample type-checks as a `DomainEvent`

### Requirement: GitPort repositories and worktrees
`GitPort` SHALL clone a URL into a directory, optionally reporting progress and accepting cancellation (`clone(url, dir, auth?, { signal?, onProgress? })`: `onProgress` receives the clone phase (`counting`, `receiving` or `resolving`) and an integer percent from 0 to 100, never decreasing within a phase, and a successful clone that was given `onProgress` ends with `resolving` at 100; an aborted `signal` stops the clone, leaves no directory the call created and returns `failed` with `details.cancelled` set to `true`), read and set a repository config value, append patterns to the local exclude file without repeating a pattern already listed, fetch from `origin`, add a worktree on a new branch cut from a ref, list worktrees, remove a worktree, refusing a dirty one unless forced, and delete a local branch whether or not it is merged, refusing a branch checked out in a worktree. Credentials SHALL be passed per call and MUST NOT be persisted in the repository config. The contract suite's subject SHALL provide a required `readExcludes(repoDir)` fixture hook returning the exclude file's patterns, implemented by every subject of `describeGitContract`.

#### Scenario: Clone checks out the default branch
- **WHEN** the fixture remote is cloned into an empty directory
- **THEN** the clone's status is clean on branch `main` at the remote's head, and its `remote.origin.url` contains no credentials

#### Scenario: Clone reports progress
- **WHEN** the fixture remote is cloned with an `onProgress` callback
- **THEN** the callback receives only integer percents from 0 to 100 and known phases, and the last report is `resolving` at 100

#### Scenario: Clone is cancelled
- **WHEN** a clone starts with an `AbortSignal` that is aborted before or during the clone
- **THEN** the result is an error with code `failed` whose `details.cancelled` is `true`, and the target directory does not exist when the call created it

#### Scenario: Config value round-trips
- **WHEN** `remote.origin.pushurl` is set to `disabled://agents-cannot-push` and read back
- **THEN** the read value is `disabled://agents-cannot-push`

#### Scenario: Exclude patterns are kept
- **WHEN** the pattern `.pi/skills/` is appended to the local exclude file and a file under `.pi/skills/` is written
- **THEN** the status stays clean

#### Scenario: Fetch sees new remote commits
- **WHEN** a branch is pushed to the fixture remote from a second clone and the first clone fetches
- **THEN** the first clone resolves `origin/<branch>` to the pushed commit

#### Scenario: Worktree on a new branch
- **WHEN** a worktree is added at a new path on branch `livespec/x` from `main`
- **THEN** it is listed with that path and branch, and its status is clean at the head of `main`

#### Scenario: Existing branch or path is refused
- **WHEN** a worktree is added on a branch or at a path that already exists
- **THEN** the result is an error with code `exists`

#### Scenario: Removing a dirty worktree needs force
- **WHEN** a worktree with uncommitted changes is removed without `force`, then with `force`
- **THEN** the first is an error with code `dirty` and the second removes it from the worktree list

#### Scenario: Exclude patterns are not repeated
- **WHEN** the pattern `.pi/skills/` is appended to the local exclude file twice
- **THEN** the fixture's reading of the exclude file lists it once

#### Scenario: Unmerged branch is deleted
- **WHEN** a commit is made on branch `livespec/x` in a worktree, the worktree is removed and branch `livespec/x` is deleted
- **THEN** the deletion succeeds and resolving `livespec/x` is an error with code `not-found`

#### Scenario: Checked-out or unknown branch is not deleted
- **WHEN** a branch checked out in a worktree is deleted, then a branch that does not exist is deleted
- **THEN** the first is an error with code `failed` leaving the branch in place, and the second is an error with code `not-found`

### Requirement: Fake control hooks
Fakes SHALL offer control hooks for the situations application tests need: seeding repositories and branch heads and setting checks on the forge fake; writing and reading files in the git fake and scripting the clone progress a remote reports; defining command outcomes in the Verify fake; arranging answers and failures per decision in the decider fake; holding turns and recording delivered Inputs in the agent session fake.

#### Scenario: Forge checks can be arranged
- **WHEN** a test sets the checks of a pull request on the forge fake to one failing check
- **THEN** reading the check summary returns state `failure` with that check

#### Scenario: Decider failures can be arranged
- **WHEN** a test arranges the session decision of the decider fake to fail with `unavailable`
- **THEN** the next session decision returns an error with code `unavailable`

#### Scenario: Delivered Inputs are recorded
- **WHEN** two Inputs are delivered to a session of the agent session fake
- **THEN** the fake's record of delivered Inputs lists both, in order, once each

#### Scenario: Clone progress can be scripted
- **WHEN** a test scripts the git fake's remote to report 10, 50 and 100 percent and clones it with an `onProgress` callback
- **THEN** the callback receives those values in order with phase `receiving`, then `resolving` at 100

#### Scenario: Clone can be held for a cancel
- **WHEN** a test holds the git fake's clone, aborts the signal and releases it
- **THEN** the clone returns an error with code `failed` and `details.cancelled` true, and no directory remains
