## MODIFIED Requirements

### Requirement: Worktree of a unit being fixed
The cleanup of worktrees left behind by done units MUST NOT remove the worktree or the branch of a unit that has a start receipt after its last finish receipt, whatever its status. This includes a `done` unit whose start receipt is for another contract than its current one. A worktree that the repository service refuses to remove, for example because of an initialised submodule, SHALL stay with its branch, be logged as a warning with ids and a code only, and MUST NOT fail the command, neither here nor after a green finish.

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

### Requirement: Finish receipt and unit merge
After the finish checks pass, the service SHALL run `Verify` in the unit worktree. `cannot-run` SHALL be refused with `verify-cannot-run` and SHALL NOT count a round. A `green` unit run SHALL trigger the unit merge: merge the unit branch into the change branch (skipped when the unit head is already an ancestor of the change branch head, as after a merge whose receipt was never recorded; the receipt then records the unit head as its merge commit), run `Verify` in the change worktree, and remove the unit worktree when that run is green, unless the repository service refuses to (see "Worktree of a unit being fixed"). A merge commit stays on the change branch when the change run is red. The service SHALL record one finish receipt with the round number, the unit head sha, the unit's commits oldest first, the unit run (id, outcome, exit code, redacted output tail) and, when attempted, the merge result (merge commit sha, or the conflicting paths) and the change run. The receipt outcome SHALL be `green` only when the unit run, the merge and the change run are all green, and `red` otherwise. Receipts MUST NOT be changed or deleted.

#### Scenario: Green finish merges the unit
- **WHEN** running unit `form` with clean, trailered commits finishes with `Verify` exiting 0 in the unit worktree and in the change worktree
- **THEN** a green receipt is recorded, the change branch head is the merge commit `Merge unit add-login--form`, and the unit worktree is removed

#### Scenario: Merge conflict is a red round
- **WHEN** `form`'s green unit run is followed by a merge conflict on `x.ts`
- **THEN** a red receipt naming `x.ts` is recorded, the change branch is unchanged, and the unit worktree is kept

#### Scenario: Red finish
- **WHEN** `form`'s `Verify` exits 1 in the unit worktree at finish
- **THEN** a red receipt is recorded, no merge is attempted, and `form` is not done
