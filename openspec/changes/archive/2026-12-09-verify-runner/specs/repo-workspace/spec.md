## ADDED Requirements

### Requirement: Temporary verify worktree
The service SHALL resolve a base revision of a change's clone to a full commit sha, and open a temporary worktree for run id `<id>` at `<clone>/.worktrees/.verify-<id>`, on the new branch `livespec-verify/<id>` cut from a given sha. It SHALL remove that worktree and its branch even when the worktree has changes, and removing one that does not exist MUST succeed. These operations MUST NOT change any change or unit worktree.

#### Scenario: Base revision resolves to a sha
- **WHEN** `main` of a clone is resolved
- **THEN** the result is the 40-character sha of the head of `main`

#### Scenario: Temporary worktree at the base
- **WHEN** change `add-login` has a commit on its branch, and a temporary worktree for run `r1` is opened at the sha of `main`
- **THEN** a worktree exists at `<clone>/.worktrees/.verify-r1` on branch `livespec-verify/r1` at that sha, and the change worktree's head, branch and status are unchanged

#### Scenario: Removal is forced and repeatable
- **WHEN** a file is written in the temporary worktree of run `r1` and it is removed twice
- **THEN** both removals succeed, no worktree is listed at `<clone>/.worktrees/.verify-r1`, and `livespec-verify/r1` does not resolve

### Requirement: Temporary verify worktree operations
An unknown revision MUST fail with `not-found`, and opening a temporary worktree whose path or branch exists MUST fail with `exists`. Resolving, opening and removing a temporary verify worktree SHALL each run through the per-clone serial queue, in a span named `repo.resolve-commit`, `repo.open-verify-base` or `repo.remove-verify-base`. A guarded application push of a `livespec-verify/` branch MUST be refused with `push-refused`.

#### Scenario: Verify branches are never pushed
- **WHEN** the application pushes branch `livespec-verify/r1`
- **THEN** the result is an error with code `push-refused` and no git push runs

#### Scenario: Unknown revision
- **WHEN** revision `no-such-branch` is resolved
- **THEN** the result is an error with code `not-found`

### Requirement: Temporary verify worktree id
A temporary verify worktree's run id MUST match `^[a-z0-9][a-z0-9-]*$`; any other id MUST be refused with `invalid-name` before any git call.

#### Scenario: Invalid temporary worktree id
- **WHEN** a temporary worktree is opened for run id `../x`
- **THEN** the result is an error with code `invalid-name` and no worktree is added
