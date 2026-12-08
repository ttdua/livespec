## MODIFIED Requirements

### Requirement: GitPort repositories and worktrees
`GitPort` SHALL clone a URL into a directory, read and set a repository config value, append patterns to the local exclude file without repeating a pattern already listed, fetch from `origin`, add a worktree on a new branch cut from a ref, list worktrees, remove a worktree, refusing a dirty one unless forced, and delete a local branch whether or not it is merged, refusing a branch checked out in a worktree. Credentials SHALL be passed per call and MUST NOT be persisted in the repository config. The contract suite's subject SHALL provide a required `readExcludes(repoDir)` fixture hook returning the exclude file's patterns, implemented by every subject of `describeGitContract`.

#### Scenario: Clone checks out the default branch
- **WHEN** the fixture remote is cloned into an empty directory
- **THEN** the clone's status is clean on branch `main` at the remote's head, and its `remote.origin.url` contains no credentials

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
