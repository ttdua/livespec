## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 24 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `request.opened`, `request.answered`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`) and `failedEntries` (the entries that failed before it, in order); `specs.exported` has `changeId` and `sha` (the export commit)

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

#### Scenario: Workflow outcome events
- **WHEN** a unit-scoped review, a whole-change review, a finished unit attempt and a decider decision are sampled as events
- **THEN** the unit review's `review.finished` has a `unitId`, the whole-change review's has none, `unit.attempt-finished` has `round` and `outcome`, and `decider.decided` has `decision`, `entry` and `failedEntries`, and each sample type-checks as a `DomainEvent`

## ADDED Requirements

### Requirement: GitPort working files
`GitPort` SHALL list the files under a path prefix of a working directory, write files and remove files, with paths relative to the worktree root and separated by `/`. Listing SHALL take a prefix ending with `/` and return the files and symlinks present under it, tracked or untracked but not excluded, sorted by path. Writing SHALL create parent directories and replace content. Removing a missing path SHALL succeed.

#### Scenario: Written files are listed and committed
- **WHEN** `specs/a.md` and `specs/b/c.md` are written in a clean worktree, the files under `specs/` are listed, and the worktree is committed
- **THEN** the listing is `specs/a.md`, `specs/b/c.md` in that order, and the new head contains both files with the written contents

#### Scenario: Untracked files are listed
- **WHEN** `specs/x.md` is written with the subject's fixture hook and not committed, and the files under `specs/` are listed
- **THEN** the listing contains `specs/x.md`

#### Scenario: Removed file leaves the next commit
- **WHEN** a committed file `specs/a.md` is removed, a missing file `specs/none.md` is removed, and the worktree is committed
- **THEN** both removals succeed and the new head does not contain `specs/a.md`

### Requirement: GitPort working file paths
`GitPort` MUST refuse with `failed`, before touching any file, a working file path that is absolute or has an empty, `.` or `..` segment, and a listing prefix that does not end with `/`. Removing a symlink SHALL remove the link, not its target. A write MUST be refused with `failed` when an existing ancestor directory of the target is a symlink.

#### Scenario: Path escape is refused
- **WHEN** files are written or removed with path `../x.md` or `/tmp/x.md`
- **THEN** each result is an error with code `failed` and the worktree status is unchanged

#### Scenario: Prefix does not match a sibling directory
- **WHEN** `specs/a.md` and `specs-old/b.md` are written and the files under `specs/` are listed
- **THEN** the listing is `specs/a.md` only

#### Scenario: Symlinked directory is not written through
- **WHEN** with the git CLI adapter, `specs/link` is a committed symlink to `..`, and `specs/link/x.md` is written, then `specs/link` is removed
- **THEN** the write fails with `failed` and no `x.md` exists outside `specs/`, the listing under `specs/` before the removal contains `specs/link`, and the removal deletes the link and leaves its target
