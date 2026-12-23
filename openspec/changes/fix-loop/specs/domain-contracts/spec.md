## MODIFIED Requirements

### Requirement: GitPort commits and history
`GitPort` SHALL report the status of a working directory (branch, head sha, clean or not, changed paths), commit every change with a message and trailers, read a commit (sha, message, trailers, parents), resolve a ref to a sha, test whether one commit is an ancestor of another, give the best common ancestor of two commits (`not-found` when they have none), and give the size of the diff between two commits: the number of changed files, a rename counting as two, and the number of added plus deleted lines, a binary file counting no line.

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
