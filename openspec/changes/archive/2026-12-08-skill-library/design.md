## Context

Merged pieces this change builds on:
- `@livespec/store`: module migrations, `transact`, and the outbox.
- `@livespec/contracts`: `Result`, `Clock`, `Logger`, `Tracer`, `SessionRole`, `PhaseKind`,
  `SessionId`, `ProjectId`, `AgentId` and `AgentSessionPort.create({ skillPaths })`.
- `@livespec/di` and the composition root.
- `@livespec/model-pools`: `SkillDelivery`, which is `flag`, `project-dir` or `inline`.
- `@livespec/repo-git`: `GitCli.addExcludes`, which writes the clone's shared
  `.git/info/exclude` even when called from a worktree, and the `bunCommandRunner` for `git`.
- `pi-acp`: turns `_meta.piAcp.skills` into `--skill`, absolute paths only.

`workflow-packs` (#61) and `session-pool` (#42) are not merged.

Recon:
- Bun 1.4.5 has `Bun.YAML.parse` and `Bun.CryptoHasher`.
- pi loads a skill from a folder with `SKILL.md`. It takes the name from the front matter and does
  not check it against the folder name, but other runtimes do, so folder name equals skill name.
- Multica imports from a local folder or archive, or a URL (GitHub, ClawHub, Skills.sh), and
  records "context received" per run.

## Goals / Non-Goals

**Goals:**
- Library of shared skills with immutable versions, imported from a git repository or a local
  folder, updated from source.
- Per-project disable and role/phase limits, on by default.
- `prepareSession`: one call that pins, materialises and plans delivery for one session, recorded
  and repeatable.
- Testable today, with fakes for the pack and the agent's own skills.

**Non-Goals:**
- UI (#64).
- Spawning sessions or building the task prompt (#42). This change returns the inline text; it does
  not place it.
- Pack format and the bundled pack (#61).
- Deleting sources, skills or versions.
- Editing skills in livespec.
- Private sources with credentials (see D4).
- URL sources (archives or a single `SKILL.md`) and a bundled source. Dropped by the user: a git
  repository covers published skill sets, including a future livespec default set, and a folder
  covers private and offline use.
- Domain events. No consumer exists, and adding events would change `domain-contracts`.

## Decisions

**D1. One package, layered like `model-pools`.** `packages/skills` is laid out as:

| Folder | Holds |
|---|---|
| `domain/` | Pure code: name and front-matter rules, content hash, skill-set resolution, delivery planning |
| `store/` | The `skills` migration set and the SQLite repository |
| `server/` | The service and the `traced` wrapper |
| `adapters/` | Source fetchers, the materialiser, the agent-skill scanner |
| `fakes/`, `testing/` | Fakes and contract suites |

Entries:
- `.` holds the domain and types.
- `./server` holds the service, adapters and migrations.
- `./fakes` and `./testing` hold the fakes and suites.

Domain code imports neither Kysely nor `node:fs`.

**D2. Identity without new contract ids.** The library avoids adding id kinds to
`domain-contracts`:
- A source has an integer row id.
- A skill is identified by its name, unique across the library.
- A version is `(name, n)`, where `n` counts up from 1, plus its `contentHash`.

The name rule follows the Agent Skills spec: 1 to 64 characters `[a-z0-9-]`, no leading,
trailing or double hyphen. The description is required, with at most 1024 characters.
*Alternative:* `skill` and `skill-source` id kinds in contracts. Rejected: that is a cross-change
contract edit, and no other module refers to these ids yet.

**D3. Content lives in SQLite. The data dir holds read-only materialisations.**
- A version's files are stored as blobs, keyed by `contentHash`. The hash is SHA-256 over the
  files sorted by relative path. Each file is length-prefixed as `len(path) path len(bytes) bytes`,
  so identical content is stored once and no two file sets share a framing.
- Materialisation writes `<data dir>/skills/v/<hash>/<name>/` when it is absent. It writes to a
  temporary folder, sets files to `0444` and folders to `0555`, then renames the folder into
  place.

The path depends only on content and name. pi lists skill locations in its system prompt, so two
sessions of one role with the same set get byte-identical prefixes and share the provider cache.
*Alternative:* write files to disk at import and keep only a manifest in SQLite. Rejected: a
deleted or edited folder would silently break pinned versions, and the row and the files could not
be committed atomically. *Alternative:* a per-session copy. Rejected: the session id in the path
breaks the shared prompt prefix.

Limits per skill, as domain constants:
- at most 500 files;
- at most 5 MiB in total;
- at most 30 MiB and 10 000 files read from one source.

**D4. Source fetchers behind one port.** `SourceFetcher.fetch(spec)` returns
`Async<Snapshot, "unreachable" | "not-found" | "too-large" | "invalid-source">`. A snapshot holds a
revision (a commit sha or a content hash) and a `path → bytes` map of regular files. Symlinks,
`.git/` and other non-regular files are ignored.

| Source | How it is fetched |
|---|---|
| `git` (`url`, `ref`) | In a temporary folder, run `git init`, `remote add origin <url>`, `fetch --depth 1 --no-tags origin <ref>`, `checkout --detach FETCH_HEAD`, then `rev-parse HEAD` for the revision, all through repo-git's `bunCommandRunner` (prompts off, allow-listed env). The ref must not start with `-` and must not hold whitespace or control characters. |
| `folder` | An absolute path, read recursively. |

The git fetcher takes `allowedSchemes`, `["https:"]` by default, as repo-workspace does for clone
URLs. Tests pass `file:` for local git fixtures. Both fetchers read the tree with one folder
reader, so the confinement rules and the 30 MiB cap are the same for both. Every `SKILL.md`, the source root
included, marks one skill. Its name comes from the front matter, never from the folder.

Credentials are out of scope for v1. A private skill repository is imported from a local clone as
a folder. This is recorded as a follow-up, because the forge token source belongs to the
forge-accounts flows.

**D5. Import and update are all-or-nothing.** The service runs these steps in order:
1. Fetch the snapshot outside any transaction, one source operation at a time (the `serial` chain).
2. Discover the skills: every folder holding a `SKILL.md`, the source root included.
3. Validate them all.
4. Write them in one transaction.

Errors:
- `no-skills`: the source holds no skill.
- `invalid-skill`: a skill is invalid. The error names the path and the issue.
- `name-taken`: a name belongs to another source.
- `source-exists`: the same kind, location and ref is already imported; use update.

On update, a skill whose hash equals its latest version gets no new version. A new skill is added.
A skill gone from the source keeps its versions and is marked `orphaned` (still deliverable). The
update reports `{ added, updated, unchanged, orphaned, restored }`. An update with nothing to add,
update, orphan or restore is reported as `already-up-to-date`; anything else is reported as `updated`. A skill that is back in the source loses `orphaned`, and
it gets a new version only if its content changed.

**D6. Project settings as override rows.** A skill with no row is enabled for all roles and
phases. A row holds `enabled`, plus `roles` and `phaseKinds`, each null or a non-empty subset of
`SESSION_ROLES` or `PHASE_KINDS`. Setting `enabled: true` with no limits deletes the row. A phase
limit keeps a skill out of sessions without a phase kind.

**D7. Skill-set resolution (pure).** Inputs are the pack skills for the role and phase, the
library's shared skills at their latest versions, the project rows, and the session's role and
phase kind. The steps:
1. Drop disabled shared skills.
2. Drop shared skills whose role or phase limit excludes the session.
3. Drop a shared skill whose name equals a pack skill's name, with the note `shadowed-by-pack`.
4. Order the result: pack skills in pack order, then shared skills by name.

The order is stable, so the prefix is stable.

**D8. `PackSkills` port.** `skillsFor({ packVersionId, phaseId, role })` returns
`Async<readonly PackSkill[], "not-found">`. A `PackSkill` holds the name, the description and the
files. Pack skills are hashed and materialised the same way as shared skills, and a pack skill's
`contentHash` is its pinned version.

Until #61 lands, the composition root binds `emptyPackSkills`, which returns none. Tests use
`InMemoryPackSkills`. A session without a pack (orchestrator) gets shared skills only.

**D9. `prepareSession(req)`.** The request holds:
- `sessionId`, `projectId`, `agentId` and `role`;
- `phaseKind?` and `pack?: { versionId, phaseId }`;
- `delivery: SkillDelivery`, passed by the session pool from the agent;
- `worktreeDir?`, required for `project-dir`.

The steps:
1. If a delivery record for `sessionId` exists, reuse its pinned skills, re-materialise them and
   return the same result. Nothing is re-resolved, and no warning is recorded again. A resumed
   session after an update or a restart keeps its versions. A request with a different method or
   worktree is `invalid-request`. Calls for one session id run one at a time. For `project-dir`
   the reuse path inspects, excludes and links again in the same order as a first delivery.
2. Otherwise, resolve the set (D7), pin each skill to `(name, version, hash)`, and materialise it.
3. Scan the agent's own skills for collisions (D11).
4. Plan delivery (D10) and store the record in one transaction.
5. Return `{ record, skillPaths, links, inlineText }`, where the record holds the items and
   warnings.

These steps are split into units: reuse, pin, deliver per method, and build the record.

**D10. Delivery plans.**

`flag`:
- `skillPaths` holds each materialised folder as an absolute path, in set order.
- `session-pool` passes them unchanged to `AgentSessionPort.create({ skillPaths })`.

`project-dir`:
- For each skill, inspect `<worktree>/.agents/skills/<name>` and `<worktree>/.claude/skills/<name>`.
- Exclude the paths that are free or already ours through the `LinkExcludes` port **before**
  writing any link. If the excludes fail, `prepareSession` fails with `exclude-failed`, so no link
  ever shows in `git status`.
- Then create the symlinks to the materialised folder. The root binds `LinkExcludes` to
  `GitPort.addExcludes(worktreeDir, …)`.
- Every parent component (`.agents`, `.agents/skills`) is checked with `lstat`. A symlink or a
  non-folder parent gives `link-failed`, and nothing is written through it.
- Patterns are per link, so the user's other files in those folders keep showing in `git status`.
- An existing path that is not our link to the same target is never touched or excluded. That link
  is skipped with a `path-exists` warning. A link that cannot be created gets a `link-failed`
  warning. A skill with neither link in place is `not-delivered` with reason `path-exists` or
  `link-failed`.
- Pack skills from `PackSkills` go through the same skill-format validation; an invalid one fails
  `prepareSession` with `invalid-skill`, because a broken pack is a defect of the pack version.

`inline`:
- `inlineText` holds one block per skill in set order, each block being
  `<skill name="…">\n<SKILL.md text>\n</skill>`.
- Supporting files are not sent. A block with supporting files notes how many were left out.

**D11. Agent's own skills.** The `AgentSkillScanner.names({ worktreeDir? })` port, whose adapter is
built with `home`, returns the
skill names it finds in the conventional folders:
- `~/.pi/agent/skills`, `~/.agents/skills` and `~/.claude/skills`;
- `<worktree>/.pi/skills`, `<worktree>/.agents/skills` and `<worktree>/.claude/skills`.

It skips our own links. It reads only folder names and `SKILL.md` front matter. Each colliding
name yields one warning `skill-collision`, stored in the record. The skill is still delivered. The
real adapter takes `home` from the composition root, so no module reads `process.env`.

**D12. Delivery records.** Tables:
- `skill_deliveries` (session id PK, project id, agent id, role, phase kind, pack version, method,
  created at);
- `skill_delivery_items` (session id, position, name, kind `shared`/`workflow`, version or null,
  content hash, path or null, outcome `delivered`/`not-delivered`, reason or null);
- `skill_delivery_warnings`.

`deliveryFor(sessionId)` returns the record ("context received"). The outcome `delivered` means
livespec handed the skill over; whether the agent read it is unknown, as in Multica.

**D13. Service and composition.** `createSkillLibrary(deps)` exposes:
- `importSource`, `updateSource`;
- `listSources`, `listSkills`, `listVersions`;
- `projectSkills`, `setProjectSkill`;
- `prepareSession`, `deliveryFor`.

Every command runs in a `skills.<command>` span with the `traced` pattern, and errors are logged
through `Logger`. `compose.ts` adds `skillsMigrations`. `wire.ts` binds `SkillLibraryToken` with:
- the store, the real fetchers and materialiser rooted at `<config.dataDir>/skills`;
- the file-system scanner with `home`;
- `LinkExcludes` over `GitToken`;
- `emptyPackSkills`;
- `Clock`, `Logger` and `Tracer`.

`AppAdapters` gains optional overrides for the fetcher, the pack skills and the scanner, so tests
use fakes.

## Risks / Trade-offs

- [A git source is large] → The 30 MiB cap applies to the checked-out tree, after a shallow fetch
  of one ref bounded by a 120 s timeout. A partial-clone filter is a later hardening.
- [The link excludes live in the clone's shared `info/exclude` and outlast the session] → They
  name single skill paths only (`/.agents/skills/<name>`), so a user's own file at that exact
  path stays hidden from `git status`. This is accepted: livespec owns those paths.
- [Imported skills are untrusted text and files that run in agent sessions] → Imports are
  explicit user actions. Only `https:` (by default) and absolute local paths are accepted. Paths are confined, links are
  not followed, and size is capped. The files are read-only on disk. No content is executed by
  livespec.
- [Blobs grow the database] → Content is deduplicated by hash, and the per-skill and download caps
  apply. Deleting versions is a later change.
- [A `project-dir` link is shadowed by an existing folder] → The skill is recorded as
  `not-delivered` with `path-exists` and a warning, never overwritten.
- [Symlinks may be unsupported on some file systems] → Creating a link that fails is recorded as
  `not-delivered` with reason `link-failed`. macOS and Linux are the targets.
- [The materialised folder is removed while the app runs] → `prepareSession` re-materialises it
  from SQLite on every call.
- [The real `PackSkills` adapter lands later] → The port's contract suite ships now, so #61
  implements against it.

## Migration Plan

This adds the `skills` migration set (`<timestamp>_skills_create_tables`). Existing databases gain
empty tables. Rollback: revert the change. The tables stay unused, and `<data dir>/skills/` can be
deleted.

## Open Questions

- None.
