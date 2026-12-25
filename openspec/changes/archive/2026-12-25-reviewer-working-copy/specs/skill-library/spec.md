## MODIFIED Requirements

### Requirement: Project-dir never overwrites
An existing path at a link location that is not a link to the same folder, and not a livespec-owned link, MUST be left untouched and not excluded, and a `path-exists` warning naming that path SHALL be recorded. A skill with neither link in place SHALL be recorded as `not-delivered` with reason `path-exists` or `link-failed`.

#### Scenario: User files are not touched
- **WHEN** `<worktree>/.claude/skills/a/` already exists as the user's own folder
- **THEN** the folder is unchanged, `.agents/skills/a` is still linked, `a` is recorded as `delivered`, the record holds a `path-exists` warning naming `.claude/skills/a`, and only `/.agents/skills/a` is excluded

A symlink at a link location whose target lies inside `<data dir>/skills/v/` is owned by livespec, left by an earlier session that pinned another version. It SHALL be replaced by a link to the folder pinned by the current session; user folders, user links and links pointing elsewhere are never replaced. Links are per worktree, not per session: replacing one only moves the worktree link, while an earlier session still running in the same worktree keeps reading its pinned folder only through paths it already resolved. Reviewers and verifiers share the worktree with other sessions. An earlier session may then read a supporting file of the newer version through the link. This is accepted because the link only moves to another pinned version of the same skill.

#### Scenario: Link from an earlier version is replaced
- **WHEN** a worktree holds `.agents/skills/a` and `.claude/skills/a` linked to the pinned folder of an earlier version and a session is prepared after `a` was updated
- **THEN** both links point at the newly pinned folder and `a` is `delivered`

#### Scenario: Link outside the data dir is kept
- **WHEN** `.agents/skills/a` is a user link to a folder outside `<data dir>/skills/`
- **THEN** it is unchanged and a `path-exists` warning names it
