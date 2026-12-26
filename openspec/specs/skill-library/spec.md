# skill-library Specification

## Purpose

Defines `@livespec/skills`, the app-level skill library of the livespec workbench, and the delivery of skills to agent sessions without manual installation:
- Shared skills are imported from a git repository and ref, or from a local folder, into immutable content-addressed versions, updated from source, and enabled in every project unless a project disables them or limits them to roles or phase kinds.
- For each session the library computes the skill set (the workflow pack's skills for the role and phase, then the project's shared skills), pins exact versions, materialises them read-only under the data dir, and delivers them by the agent's method: `flag` (pi `--skill` paths), `project-dir` (links excluded from git) or `inline` (text for the task prompt).
- Collisions with the agent's own skills are warned about once per session, and every delivery is recorded per session.

## Requirements

### Requirement: Skills package
The workspace SHALL contain `@livespec/skills` in `packages/skills`, with its own `skills` migration set, exporting:
- the domain from `.`;
- the service, the adapters and the migrations from `./server`;
- the fakes from `./fakes`;
- the contract suites from `./testing`.

Code under `src/domain/` MUST import neither `kysely` nor `node:fs`.

#### Scenario: Domain stays free of infrastructure
- **WHEN** the imports of `packages/skills/src/domain/` are listed
- **THEN** none of them is `kysely`, `node:fs`, `node:fs/promises` or a module under `src/store/`, `src/server/` or `src/adapters/`

#### Scenario: Migrations create the tables
- **WHEN** a temporary store is migrated with the store's own and the `skills` migrations
- **THEN** the tables `skill_sources`, `skills`, `skill_versions`, `skill_files`, `project_skill_settings`, `skill_deliveries`, `skill_delivery_items` and `skill_delivery_warnings` exist

### Requirement: Skill format
A skill SHALL be a folder holding a `SKILL.md` whose YAML front matter has:
- a `name` of 1 to 64 characters from `[a-z0-9-]`, without a leading, trailing or doubled hyphen;
- a non-empty `description` of at most 1024 characters.

A skill MUST hold at most 500 regular files and at most 5 MiB in total; a `SKILL.md` without front matter is invalid. The name is the front-matter `name`, whatever the folder is called.

#### Scenario: Valid skill is accepted
- **WHEN** a folder holds `SKILL.md` with `name: code-review` and `description: Review code`, and `checklist.md`
- **THEN** the skill parses with name `code-review`, two files and a content hash

#### Scenario: Invalid name is rejected
- **WHEN** a `SKILL.md` declares `name: Code_Review`
- **THEN** parsing fails with code `invalid-skill` naming the field `name`

#### Scenario: Oversized skill is rejected
- **WHEN** a skill's files total more than 5 MiB
- **THEN** parsing fails with code `invalid-skill` naming the size limit

#### Scenario: Missing front matter is invalid
- **WHEN** a `SKILL.md` starts with `# Title` and has no front matter
- **THEN** parsing fails with code `invalid-skill` naming the front matter

#### Scenario: Name comes from the front matter
- **WHEN** a folder `review/` holds a `SKILL.md` with `name: code-review`
- **THEN** the skill is named `code-review`

### Requirement: Content hash
A skill's content hash SHALL be the SHA-256 over its files sorted by relative path, each file framed as the byte length of its UTF-8 path, the path, the byte length of its content, and the content.

#### Scenario: Hash ignores the source
- **WHEN** the same files are read once from a folder and once from a git repository
- **THEN** both skills have the same content hash

### Requirement: Import a source
The library SHALL import a source of kind:
- `git`: a repository URL and a ref;
- `folder`: an absolute path.

Every folder in the source holding a `SKILL.md`, the source root included, SHALL become one shared skill at version 1, with the source's revision (a commit sha for `git`, the content hash otherwise) and the fetch time.

#### Scenario: Folder with two skills
- **WHEN** a folder holding `a/SKILL.md` and `nested/b/SKILL.md` is imported
- **THEN** the library lists skills `a` and `b`, each at version 1, both of kind `shared` and linked to that source

#### Scenario: Git source at a ref
- **WHEN** a local git fixture is imported at ref `v1` through a git fetcher whose allowed schemes include `file:`
- **THEN** the skills are those of the tag's tree and the source revision is the tag's commit sha

#### Scenario: Skill at the source root
- **WHEN** a folder whose own `SKILL.md` declares `name: one` is imported
- **THEN** skill `one` is imported with the folder's files

### Requirement: Import is all-or-nothing
An import MUST store every skill of the source or none. It SHALL fail with:
- `no-skills` for a source with no skill;
- `invalid-skill`, naming the path, for a source with an invalid skill;
- `name-taken` when a skill name belongs to another source;
- `unreachable`, `not-found`, `too-large` or `invalid-source` when the fetch fails.

On any failure the library MUST be unchanged.

#### Scenario: One invalid skill blocks the import
- **WHEN** a folder holds a valid skill `a` and a skill `b` without a description
- **THEN** the import fails with `invalid-skill` naming `b/SKILL.md`, and the library has no skill

#### Scenario: Name already taken
- **WHEN** skill `a` exists from one source and a second source holding `a` is imported
- **THEN** the import fails with `name-taken`, and the second source is not stored

#### Scenario: Same source imported twice
- **WHEN** a source is imported again with the same kind, location and ref
- **THEN** the import fails with `source-exists` naming the stored source, and nothing changes

### Requirement: Allowed source locations
A `git` URL MUST parse as a URL without user or password, with a scheme from the allowed schemes (`https:` by default); its ref MUST be a valid git ref name not starting with `-`; a `folder` path MUST be absolute. When the fetcher is given allowed folder roots, a `folder` path MUST, after resolving symbolic links, be one of the resolved roots or inside one; the built application SHALL give the user's home directory as the only root (the dev server MAY add fixture folders). Anything else fails with `invalid-source` before fetching. Tests MAY allow `file:` and MAY omit the folder roots.

#### Scenario: Non-https URL is refused
- **WHEN** a `git` source with URL `http://example.com/s.git` or `file:///tmp/s` is imported with the default allowed schemes
- **THEN** the import fails with `invalid-source` and nothing is fetched

#### Scenario: Option-like ref is refused
- **WHEN** a `git` source is imported with ref `--upload-pack=touch /tmp/x`
- **THEN** the import fails with `invalid-source` and no git command runs

#### Scenario: Relative folder is refused
- **WHEN** a `folder` source with path `skills/mine` is imported
- **THEN** the import fails with `invalid-source`

#### Scenario: Folder outside the roots is refused
- **WHEN** the fetcher's folder roots are `[<home>]` and a `folder` source at `/etc` is imported
- **THEN** the import fails with `invalid-source` and nothing is read

#### Scenario: Link out of the roots is refused
- **WHEN** the fetcher's folder roots are `[<home>]` and `<home>/link` is a symbolic link to a folder outside `<home>` holding a skill, and `<home>/link` is imported
- **THEN** the import fails with `invalid-source`

#### Scenario: Folder inside the roots is imported
- **WHEN** the fetcher's folder roots are `[<home>]` and a folder under `<home>` holding skill `a` is imported
- **THEN** skill `a` is imported

#### Scenario: Fetch failures are named
- **WHEN** a folder source whose path does not exist, a `git` source whose repository does not exist, a `git` source with a ref the repository does not have, and a folder holding more than 30 MiB are imported
- **THEN** the imports fail with `not-found`, `unreachable`, `not-found` and `too-large` respectively, and the library has no source

### Requirement: Source fetching is confined
Fetching a source MUST read only regular files inside the source:
- symbolic links, `.git/` and other non-regular files are ignored;
- a source holding more than 30 MiB of regular files, or more than 10 000 regular files, fails with `too-large`.

A git fetch MUST run the system `git` with prompts disabled and an allow-listed environment, in a temporary folder that is removed afterwards.

#### Scenario: Links are not followed
- **WHEN** a folder source holds skill `a` whose `secret` is a symbolic link to a file outside the folder
- **THEN** skill `a` is imported without `secret`

#### Scenario: Temporary clone is removed
- **WHEN** a `git` source is imported, successfully or not
- **THEN** no temporary folder of the fetch remains

### Requirement: Immutable versions
A skill version's files and content hash MUST never change once stored. Each version SHALL record its number, counting up from 1 per skill, its content hash, the source revision and the fetch time. Files of equal content hash SHALL be stored once.

#### Scenario: Listing versions
- **WHEN** skill `a` has been imported and updated once with changed content
- **THEN** listing its versions returns versions 1 and 2 with different content hashes, and version 1's files are unchanged

### Requirement: Update from source
Updating a source SHALL fetch it again and, in one transaction:
- create a new version for each skill whose content hash differs from its latest version;
- add skills new to the source at version 1;
- mark skills missing from the source as `orphaned` (see Orphaned skills).

It SHALL return the names added, updated, unchanged, orphaned and restored. Update follows the same all-or-nothing rules as import.

#### Scenario: Changed skill gets a new version
- **WHEN** a folder source with skills `a` and `b` is imported, `a/SKILL.md` is edited and the source is updated
- **THEN** `a` has version 2, `b` stays at version 1, and the result lists `a` as updated and `b` as unchanged

### Requirement: Orphaned skills
A skill missing from its source at update SHALL be marked `orphaned` and MUST keep its versions and stay deliverable. A skill back in the source SHALL lose `orphaned`, with a new version only if its content changed.

#### Scenario: Removed skill is orphaned
- **WHEN** skill `b` is deleted from the source folder and the source is updated
- **THEN** `b` is listed as `orphaned` and keeps version 1, and a session prepared afterwards still receives `b` version 1

#### Scenario: Failed update changes nothing
- **WHEN** the folder of an imported source is deleted and the source is updated
- **THEN** the update fails with `not-found`, and every skill of the source keeps its versions and its orphaned flag

### Requirement: Unchanged update creates nothing
When an update would add, update, orphan and restore nothing, it SHALL report `already-up-to-date` and MUST NOT create a version; otherwise it reports `updated`.

#### Scenario: Unchanged source creates nothing
- **WHEN** a source is updated without any change to its files
- **THEN** the result is `already-up-to-date` and every skill keeps its version count

#### Scenario: Restored skill is an update
- **WHEN** an orphaned skill `b` is back in the source with its old content and the source is updated
- **THEN** the result is `updated` with `b` restored, `b` is no longer orphaned, and no version is created

### Requirement: Project skill settings
Every shared skill SHALL be enabled in every project by default. A project SHALL be able to:
- disable a shared skill;
- limit it to a non-empty subset of `SESSION_ROLES`;
- limit it to a non-empty subset of `PHASE_KINDS`.

Setting a skill back to enabled without limits SHALL restore the default. An unknown skill name, an unknown role or phase kind, or an empty limit list MUST fail with `invalid-setting`.

#### Scenario: Default is enabled
- **WHEN** skill `a` is imported and project `p1`'s skills are listed
- **THEN** `a` is listed as enabled with no role or phase limit

#### Scenario: Unknown role is refused
- **WHEN** project `p1` limits skill `a` to the role `designer`
- **THEN** the result is an error with code `invalid-setting`, and the setting is unchanged

#### Scenario: Restoring the default
- **WHEN** project `p1` disables skill `a` and then enables it without limits
- **THEN** listing `p1`'s skills shows `a` enabled with no limits, the same as a project that never changed it

### Requirement: Per-session skill set
For a session, the library SHALL compute the skill set as:
- the pack's skills for the session's pack version, phase and role, read through the `PackSkills` port, in pack order;
- then the project's shared skills at their latest versions, by name.

A session without a pack SHALL get the shared skills only. An unknown pack version MUST fail with `pack-not-found`, and a pack skill that breaks the skill format MUST fail with `invalid-skill`.

#### Scenario: Pack skills come first
- **WHEN** the pack lists `spec-driven-development` for role `main` and phase `define`, and shared skills `b` and `a` exist
- **THEN** the set is `spec-driven-development`, `a`, `b` in that order

#### Scenario: Session without a pack
- **WHEN** a session of role `scout` is prepared without a pack, and shared skill `a` exists
- **THEN** the set is `a` and `PackSkills` is not called

#### Scenario: Pack version not found
- **WHEN** a session is prepared with a pack version that `PackSkills` does not know
- **THEN** the result is an error with code `pack-not-found` and no delivery record is stored

### Requirement: Skill set exclusions
The skill set MUST leave out:
- a shared skill the project disabled;
- a shared skill whose role limit excludes the session's role;
- a shared skill with a phase limit that excludes the session's phase kind, or any phase limit when the session has no phase kind;
- a shared skill with the same name as a pack skill, which is recorded as `not-delivered` with reason `shadowed-by-pack`.

A setting changed after a session was prepared MUST NOT change that session's pinned set.

#### Scenario: Disabled skill is not delivered
- **WHEN** project `p1` disables skill `a`, and sessions of `p1` are prepared with each delivery method
- **THEN** `a` is in no skill path, link or inline block of the results, and no delivery record has a delivered item named `a`

#### Scenario: Disable is per project
- **WHEN** project `p1` disables skill `a`, and sessions of `p1` and `p2` are prepared
- **THEN** only the session of `p2` receives `a`

#### Scenario: Phase limit
- **WHEN** project `p1` limits skill `a` to the phase kind `build`, and sessions with phase kind `build`, phase kind `review` and no phase kind are prepared
- **THEN** only the `build` session receives `a`

#### Scenario: Role limit
- **WHEN** project `p1` limits skill `ui-style` to the role `implementer`, and sessions with roles `implementer` and `reviewer` are prepared
- **THEN** only the implementer session receives `ui-style`

#### Scenario: Pack skill shadows a shared skill
- **WHEN** the pack and the library both have a skill named `tdd`
- **THEN** the pack's `tdd` is delivered, and the shared `tdd` is recorded as `not-delivered` with reason `shadowed-by-pack`

### Requirement: Versions are pinned per session
Preparing a session SHALL pin each skill of its set to its exact version and content hash, and store them in the session's delivery record. Preparing the same session id again SHALL reuse the pinned versions, not the latest ones, and return the same paths, links and text; a request whose delivery method or worktree differs from the record MUST fail with `invalid-request`.

#### Scenario: Running session keeps its versions after an update
- **WHEN** session `s1` is prepared with skill `a` at version 1, `a`'s source is updated to version 2, and `s1` is prepared again
- **THEN** `s1` still receives version 1 at the same path, with the same file content, while a new session `s2` receives version 2

#### Scenario: Prepare is repeatable across restarts
- **WHEN** session `s1` is prepared, the service is rebuilt on the same database and data dir, and `s1` is prepared again
- **THEN** the result is equal to the first one and no warning is recorded twice

#### Scenario: Project-dir links are restored on reuse
- **WHEN** a session for a `project-dir` agent is prepared, its links are removed from the worktree, and the session is prepared again
- **THEN** both links exist again, pointing to the same pinned folders, and the record is unchanged

### Requirement: Read-only materialisation
Each pinned version SHALL be written under `<data dir>/skills/v/<content hash>/<name>/`, with files read-only (`0444`) and folders read-only (`0555`). A complete folder is written through a temporary folder and a rename, and is reused when present. Preparing a session SHALL write a pinned version again when its folder is missing.

#### Scenario: Materialised files are read-only
- **WHEN** a session with skill `a` is prepared
- **THEN** `<data dir>/skills/v/<hash>/a/SKILL.md` exists with the version's content, and writing to it fails with a permission error

#### Scenario: Missing folder is restored
- **WHEN** a session's materialised folder is removed and the session is prepared again
- **THEN** the folder exists again with the same content

#### Scenario: Equal sessions share paths
- **WHEN** two sessions of the same project and role are prepared with no update in between
- **THEN** their skill paths are equal

### Requirement: Flag delivery
For an agent whose delivery method is `flag`, the result SHALL carry one absolute path per delivered skill, in set order, for the session pool to pass as `skillPaths` to `AgentSessionPort.create`, which pi receives as one `--skill` each. The worktree and the agent's own skills MUST NOT be changed.

#### Scenario: pi receives the skills through --skill
- **WHEN** a session for a `flag` agent is prepared with skills `a` and `b`, and its `skillPaths` are passed to `create` of the `AgentSessionPort` fake
- **THEN** the fake's session holds the absolute materialised paths of `a` and `b` in that order, each a folder with its `SKILL.md`, which pi-acp maps to `--skill <path a> --skill <path b>`

### Requirement: Project-dir delivery
For an agent whose delivery method is `project-dir`, preparing the session SHALL create for each delivered skill the symbolic links `<worktree>/.agents/skills/<name>` and `<worktree>/.claude/skills/<name>` to its materialised folder. It SHALL add the pattern `/<link path relative to the worktree>` of each link it created or found in place to the clone's local exclude file through the `LinkExcludes` port.

#### Scenario: Links stay out of git status
- **WHEN** a session for a `project-dir` agent is prepared with skill `a` in a worktree of a git fixture clone
- **THEN** both links resolve to the materialised folder of `a`, and the worktree's `git status` is clean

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

### Requirement: Inline delivery
For an agent whose delivery method is `inline`, the result SHALL carry the text of each delivered skill's `SKILL.md`, in set order, each wrapped as `<skill name="<name>">` … `</skill>`. A block of a skill with supporting files SHALL note how many were not sent. No file SHALL be written in the worktree.

#### Scenario: Inline text in set order
- **WHEN** a session for an `inline` agent is prepared with skills `a` and `b`, where `b` has one supporting file
- **THEN** the inline text holds the block of `a` and then the block of `b`, the block of `b` notes one file not sent, and the worktree is unchanged

### Requirement: Collision warning
Preparing a session SHALL read the agent's own skill names through the `AgentSkillScanner` port: `~/.pi/agent/skills`, `~/.agents/skills`, `~/.claude/skills` and the worktree's `.pi/skills`, `.agents/skills` and `.claude/skills`, ignoring links into `<data dir>/skills/`. Each delivered skill with such a name SHALL get one `skill-collision` warning and still be delivered. Preparing again MUST NOT add a warning.

#### Scenario: Collision is warned once
- **WHEN** the scanner reports the agent's own skill `tdd`, a session with skill `tdd` is prepared twice
- **THEN** `tdd` is delivered, and the record holds exactly one `skill-collision` warning naming `tdd`

### Requirement: Delivery record
Preparing a session SHALL store a delivery record ("context received") holding:
- the session, project and agent ids, the role, the phase kind, the pack version and the delivery method;
- one item per skill in the set, with its name, kind (`workflow` or `shared`), version (shared only), content hash, path (`flag` and `project-dir`) and outcome `delivered` or `not-delivered` with a reason;
- its warnings.

The library SHALL return the record for a session id, and `not-found` for an unknown one.

#### Scenario: Record after flag delivery
- **WHEN** a session for a `flag` agent is prepared with pack skill `p` and shared skill `a` version 2
- **THEN** the record of that session has method `flag`, item `p` of kind `workflow` and item `a` of kind `shared` at version 2, both `delivered` with their paths

#### Scenario: Unknown session
- **WHEN** the record of a session id that was never prepared is read
- **THEN** the result is an error with code `not-found`

### Requirement: Pack skills port
The package SHALL define a `PackSkills` port returning, for a pack version id, a phase id and a session role, the pack's skills (name, description and files) in pack order, or `not-found` for an unknown pack version. It SHALL ship:
- an `InMemoryPackSkills` fake;
- an `emptyPackSkills` adapter that returns no skills for any pack;
- a contract suite that the fake passes in `task test:unit`.

#### Scenario: Fake passes the contract
- **WHEN** `task test:unit` runs
- **THEN** the `PackSkills` contract suite runs against `InMemoryPackSkills` and passes

### Requirement: Traced library commands
Each library command SHALL run in a span named `skills.<command>`. A refused result SHALL be recorded as the span attribute `error.code`. A failed import or update SHALL be logged through the `Logger` with the source and the error code.

#### Scenario: Refused import is traced
- **WHEN** an import fails with `no-skills` under a recording tracer
- **THEN** a span `skills.importSource` ends with the attribute `error.code` set to `no-skills`

### Requirement: Every skill's versions in one read
The library SHALL return the versions of every skill in one read, grouped by skill name, each list ordered by version number ascending as `listVersions` orders it, using one query whatever the number of skills; a library without skills returns an empty result.

#### Scenario: Versions of every skill
- **WHEN** skill `a` has versions 1 and 2 and skill `b` has version 1, and every skill's versions are read through a Kysely instance whose log hook counts executed queries
- **THEN** the result maps `a` to versions 1 and 2 and `b` to version 1, and the read issued one query

### Requirement: Unreadable agent skill folders
A folder of the agent's own skills that cannot be listed, and a skill in it that cannot be checked, SHALL be left out of the collision check. A skill whose `SKILL.md` cannot be read SHALL still count by its folder name. Each case SHALL be logged as a warning with the error code and without a path, the other folders and skills SHALL still be checked, and the session SHALL be prepared. A missing folder or `SKILL.md` MUST NOT be logged.

#### Scenario: One unreadable folder
- **WHEN** `~/.claude/skills` cannot be read, `~/.agents/skills` holds `tdd`, and a session with skill `tdd` is prepared
- **THEN** `tdd` is delivered with a `skill-collision` warning, and one warning with the error code is logged

#### Scenario: One unreadable skill
- **WHEN** `~/.agents/skills` holds `a`, whose `SKILL.md` cannot be read, and `tdd`
- **THEN** the folder names `a` and `tdd` are both reported and one warning is logged
