## ADDED Requirements

### Requirement: Directory commit in a change worktree
The service SHALL offer an operation that makes one directory of a change worktree hold exactly a given set of files and commits it with a given message when anything changed, returning the new commit sha, or no sha when nothing changed. Uncommitted changes inside the directory SHALL be replaced. The operation SHALL run in the clone's serial queue and in span `repo.commitDirectory`.

#### Scenario: Directory replaced and committed
- **WHEN** change `add-login` has committed `specs/old.md` and `specs/keep.md`, and its `specs` directory is committed with files `specs/keep.md` (new content) and `specs/new.md`
- **THEN** the result is the sha of the new head, whose message is the given one and whose only parent is the previous head, the head holds `specs/keep.md` and `specs/new.md` but not `specs/old.md`, and the change worktree is clean

#### Scenario: Same files make no commit
- **WHEN** the `specs` directory of a change is committed twice with the same files
- **THEN** the second result has no sha and the change head is unchanged

#### Scenario: Uncommitted edits inside the directory are replaced
- **WHEN** `specs/x.md` is written without a commit in the change worktree and the `specs` directory is committed with no files
- **THEN** no commit is made, `specs/x.md` no longer exists and the change worktree is clean

### Requirement: Directory commit refusals
A directory commit MUST be refused, checked in this order: with `invalid-name` before any git call when the directory is not a relative path without an empty, `.` or `..` segment, a given file lies outside it, or two given files have the same path; with `not-found` when the change worktree does not exist; with `dirty`, changing nothing, when the change worktree has uncommitted changes outside the directory, untracked files that are not excluded included.

#### Scenario: Dirty outside the directory is refused
- **WHEN** `src/a.ts` is modified and not committed in change `add-login` and its `specs` directory is committed
- **THEN** the result is an error with code `dirty`, the head is unchanged and no file under `specs/` was written

#### Scenario: File outside the directory is refused
- **WHEN** the `specs` directory is committed with a file `src/a.ts`, a file `specs//a.md`, two files both at `specs/a.md`, or a directory `../specs`
- **THEN** the result is an error with code `invalid-name` and nothing is written

#### Scenario: Unknown change
- **WHEN** the `specs` directory of a change that was never opened is committed
- **THEN** the result is an error with code `not-found`

#### Scenario: Invalid directory wins over unknown change
- **WHEN** directory `../specs` of a change that was never opened is committed
- **THEN** the result is an error with code `invalid-name`

#### Scenario: Untracked file outside the directory is dirty
- **WHEN** an untracked `notes.txt` that is not excluded is written in the change worktree and its `specs` directory is committed
- **THEN** the result is an error with code `dirty`
