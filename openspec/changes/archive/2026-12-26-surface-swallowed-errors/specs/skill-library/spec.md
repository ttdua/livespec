## ADDED Requirements

### Requirement: Unreadable agent skill folders
A folder of the agent's own skills that cannot be listed, and a skill in it that cannot be checked, SHALL be left out of the collision check. A skill whose `SKILL.md` cannot be read SHALL still count by its folder name. Each case SHALL be logged as a warning with the error code and without a path, the other folders and skills SHALL still be checked, and the session SHALL be prepared. A missing folder or `SKILL.md` MUST NOT be logged.

#### Scenario: One unreadable folder
- **WHEN** `~/.claude/skills` cannot be read, `~/.agents/skills` holds `tdd`, and a session with skill `tdd` is prepared
- **THEN** `tdd` is delivered with a `skill-collision` warning, and one warning with the error code is logged

#### Scenario: One unreadable skill
- **WHEN** `~/.agents/skills` holds `a`, whose `SKILL.md` cannot be read, and `tdd`
- **THEN** the folder names `a` and `tdd` are both reported and one warning is logged

## MODIFIED Requirements

### Requirement: Project-dir preconditions
A `project-dir` session without an existing worktree directory MUST fail with `invalid-request`, and a failure to add the excludes MUST fail with `exclude-failed`, both before any link is written. A link that cannot be created, whose place cannot be checked, or whose parent is a symbolic link or not a folder, SHALL get a `link-failed` warning. When the worktree directory cannot be checked, preparing the session MUST fail with the underlying error instead of `invalid-request`.

#### Scenario: Missing worktree is refused
- **WHEN** a session for a `project-dir` agent is prepared without a worktree directory, or with one that does not exist
- **THEN** the result is an error with code `invalid-request` and no delivery record is stored

#### Scenario: Exclude failure writes no link
- **WHEN** a session for a `project-dir` agent is prepared and the `LinkExcludes` port fails
- **THEN** the result is an error with code `exclude-failed`, no link exists in the worktree and no delivery record is stored

#### Scenario: Symlinked parent is not followed
- **WHEN** `<worktree>/.agents/skills` is a symbolic link to a folder outside the worktree
- **THEN** nothing is written in that folder, and the record holds a `link-failed` warning naming `.agents/skills/a`

#### Scenario: Worktree that cannot be checked
- **WHEN** a folder above the worktree directory cannot be entered for lack of permission and a session for a `project-dir` agent is prepared
- **THEN** preparing rejects with the `EACCES` error, no link is written and no delivery record is stored

#### Scenario: Place that cannot be checked
- **WHEN** `<worktree>/.agents` cannot be entered for lack of permission and skill `a` is delivered
- **THEN** nothing is written there, and the record holds a `link-failed` warning naming `.agents/skills/a`
