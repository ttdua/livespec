## ADDED Requirements

### Requirement: Main clone fetch
The service SHALL fetch the main clone of a repository with credentials passed for that call, without changing its checked out branch, its index, its files or any local branch, whatever branch it is on and also when it has uncommitted changes. It SHALL check `remote.origin.url` before the fetch as before any other credentialed call, and SHALL run one after another with the other operations on that clone.

#### Scenario: Fetch of a dirty clone on another branch
- **WHEN** the main clone has an uncommitted change and is on branch `work`, the remote `main` gained a commit, and the clone is fetched
- **THEN** the commit can be read in the clone, and its branch, head and uncommitted change are as before

#### Scenario: Fetch with a changed origin
- **WHEN** `remote.origin.url` of the clone was changed to a URL that the clone rules refuse, and the clone is fetched with a token
- **THEN** the result is an error with code `invalid-name` and no credentials are sent

## MODIFIED Requirements

### Requirement: Worktree cleanup
The service SHALL remove a unit worktree together with its branch, and a change worktree together with its branch and every remaining unit worktree and branch of that change. Removal MUST refuse with `dirty` unless forced when any worktree it would remove has uncommitted changes, and then MUST remove nothing. A worktree whose folder exists and whose status cannot be read, for whatever reason, SHALL count as one with uncommitted changes; one whose folder is gone SHALL be removed without force, also when a submodule was initialised in it. A worktree with an initialised submodule SHALL count as one with uncommitted changes too, because its removal deletes the submodule's repository with every commit that was not pushed. Without `force`, git itself MUST be asked to remove without force, and its refusal SHALL be `dirty`. A locked worktree SHALL be refused with `dirty`, also with `force`; the unit worktrees removed before git refused it stay removed, with their branches kept. Removing a worktree that does not exist MUST succeed, so cleanup can be repeated. Cleanup MUST NOT touch remote branches.

#### Scenario: Unit cleanup
- **WHEN** unit `form` is merged and then removed
- **THEN** no worktree is listed at `<clone>/.worktrees/add-login--form` and branch `livespec/add-login--form` does not resolve

#### Scenario: Change cleanup removes its units
- **WHEN** change `add-login` with an open unit `form` is removed with `force`
- **THEN** neither worktree is listed, and neither `livespec/add-login` nor `livespec/add-login--form` resolves

#### Scenario: Dirty cleanup needs force
- **WHEN** a unit worktree with uncommitted changes is removed without `force`
- **THEN** the result is an error with code `dirty` and the worktree and branch still exist

#### Scenario: Dirty unit blocks change cleanup
- **WHEN** change `add-login` has a clean change worktree and a dirty unit `form`, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and both worktrees and branches still exist

#### Scenario: Cleanup is repeatable
- **WHEN** a unit that was already removed is removed again
- **THEN** the result is success

#### Scenario: Unreadable worktree needs force
- **WHEN** the `.git` file of a change worktree is gone, its folder still holds files, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and the folder still holds the files

#### Scenario: Damaged index needs force
- **WHEN** the index of a change worktree is damaged and the change is removed without `force`
- **THEN** the result is an error with code `dirty`, and the folder and the branch still exist

#### Scenario: Unsaved work in an ignored submodule
- **WHEN** a submodule of a change worktree has `ignore = all` in `.gitmodules` and holds a new file, and the change is removed without `force`
- **THEN** the result is an error with code `dirty` and the file still exists

#### Scenario: Unpushed commit in a submodule
- **WHEN** a unit worktree has a clean status and an initialised submodule with a commit that was never pushed, and the unit, or its change with a clean worktree of its own, is removed without `force`
- **THEN** the result is an error with code `dirty`, no worktree or branch is removed, and the commit can still be read

#### Scenario: Submodule that is not initialised
- **WHEN** a clean worktree lists a submodule that was never initialised there, and it is removed without `force`
- **THEN** the result is success

#### Scenario: Worktree folder deleted by hand
- **WHEN** the folder of a change worktree was deleted by hand and the change is removed without `force`
- **THEN** the result is success and the branch does not resolve

### Requirement: Git CLI adapter
The package SHALL provide a `GitPort` adapter that runs the system `git` binary and passes `describeGitContract`. It MUST pass credentials only through the environment of the command that needs them, never through arguments, URLs or config files, and MUST disable interactive prompts. Commands that carry credentials MUST NOT run repository hooks or a filesystem monitor configured in the repository, and no command SHALL run a filesystem monitor named in a git configuration file. Every command SHALL read the stored history: replacement refs, grafts and the commit-graph file MUST NOT change the parents or content of a commit it reads.

#### Scenario: Adapter passes the contract suite
- **WHEN** `describeGitContract` runs against the git CLI adapter with a local bare remote
- **THEN** every contract test passes

#### Scenario: Token is not in the process arguments
- **WHEN** the adapter clones with a token through a recording command runner
- **THEN** no recorded argument of any git command contains the token

#### Scenario: Planted hook does not see the token
- **WHEN** a `pre-push` hook and a `core.hooksPath` pointing to it that write their environment to a file are added to a clone, and the adapter pushes with a token
- **THEN** the push succeeds and the hook did not run

#### Scenario: No prompt without credentials
- **WHEN** the adapter fetches from the authenticated test server without credentials
- **THEN** it returns an error with code `unauthorized` instead of waiting for input

#### Scenario: Fsmonitor of the user configuration does not run
- **WHEN** `~/.gitconfig` names a `core.fsmonitor` program and the adapter reads the status of a clone
- **THEN** the program did not run

#### Scenario: Replacement refs do not hide a commit
- **WHEN** `git replace` or a graft gives a commit another parent or content in a clone, and the adapter reads that commit
- **THEN** it returns the stored parents and changed paths
