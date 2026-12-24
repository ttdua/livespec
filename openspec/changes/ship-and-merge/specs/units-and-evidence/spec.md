## MODIFIED Requirements

### Requirement: Worktree of a unit being fixed
The cleanup of worktrees left behind by done units MUST NOT remove the worktree or the branch of a unit that has a start receipt after its last finish receipt, whatever its status. A worktree that the repository service refuses to remove, for example because of an initialised submodule, SHALL stay with its branch, be logged as a warning with ids and a code only, and MUST NOT fail the command, neither here nor after a green finish. This includes a `done` unit whose start receipt is for another contract than its current one.

#### Scenario: Finding closed during its fix
- **WHEN** a merged unit is reopened by a finding, started again and has a new commit, the finding is closed, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist and hold that commit

#### Scenario: Leftover worktree is still removed
- **WHEN** a unit is done, its last receipt is its green finish and its worktree still exists, and another unit is started
- **THEN** that worktree and its branch are removed

#### Scenario: Contract changed back during a round
- **WHEN** a merged unit's contract is changed, the unit is started, its contract is changed back so that it is `done` again, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist

#### Scenario: Worktree with a submodule is kept
- **WHEN** running unit `form` has an initialised submodule in its worktree and finishes green
- **THEN** the green receipt is recorded, `form` is `done`, its worktree and branch still exist and one warning names the unit
