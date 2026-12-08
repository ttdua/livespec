## Why

Agent sessions need skills (coding standards, UI styles, the pack's method), but today each agent
only sees what the user installed by hand. That breaks reproducible runs and the stable prompt prefix.
`session-pool` (#42) and the library settings UI (#64) are blocked until livespec can keep skills
itself and hand each session a fixed set the agent can use. The handover must work through `--skill`
for pi, through linked folders for agents that read `.agents/skills/`, and as prompt text for the rest.

## What Changes

- New package `@livespec/skills` with its own `skills` migration set.
- **App-level library**: import a source from a git repository and ref, or from a local folder. Every folder with a valid `SKILL.md` becomes one shared
  skill. Versions are immutable.
- **Update from source** fetches again and creates a new version only for skills whose content
  changed. New skills in the source are added; skills gone from the source keep their last version.
  A failed import or update changes nothing.
- **Project settings**: every shared skill is enabled in every project by default. A project can
  disable a skill, or limit it to session roles and phase kinds.
- **Per-session skill set**: the pack's skills for the role and phase (through a `PackSkills` port
  that `workflow-packs` implements), plus the project's enabled shared skills. The set is pinned to
  exact versions when the session is prepared, and each pinned version is materialised read-only
  under the data dir, in a folder keyed by its content hash.
- Files are stored per content hash in the database, so a pinned version can always be
  materialised again.
- **Delivery by the agent's method** (from `model-pools`):
  - `flag`: absolute paths for pi's `--skill`;
  - `project-dir`: links in the worktree's `.agents/skills/` and `.claude/skills/`, excluded through
    the clone's `.git/info/exclude`;
  - `inline`: the skill text for the task prompt.
- **Collisions**: a clash with a skill the agent already has is warned about once per session. A
  shared skill with the same name as a pack skill is skipped.
- **Delivery records**: per session, the method and each skill with its version, path and outcome
  ("context received").
- The composition root migrates the `skills` set and binds the skill library service.

**Skill sources**
- From: git repository and ref, URL, local folder or bundled (`30-platform.md` § 5, issue #62).
- To: git repository and ref, or local folder.
- Reason: a git repository covers every published skill set, including a livespec default set; a
  folder covers private and offline use. A URL source carried most of the security risk for little
  use.
- Impact: non-breaking; nothing is built yet.

## Capabilities

### New Capabilities
- `skill-library`: the app-level skill library (sources, immutable versions, update from source),
  per-project skill settings, the per-session skill set with version pinning and materialisation,
  delivery by `flag`, `project-dir` or `inline`, collision warnings, and delivery records.

### Modified Capabilities
- `composition-root`: "Composition root" also migrates the `skills` set and binds the skill library
  service.

## Impact

- New: `packages/skills` (domain, store, service, source and file-system adapters, fakes, contract
  suites).
- Changed: `apps/web/src/lib/server/composition` (migrations, token, binding). Until
  `workflow-packs` lands, the root binds an empty `PackSkills`.
- Reuses `AgentSessionPort.skillPaths`, model-pools' `skillDelivery`, repo-workspace's
  `excludeSkillLinks`, the system `git` through repo-git's command runner, `Bun.YAML` and
  `Bun.CryptoHasher`. No new dependencies.
- Narrows issue #62's scope: the "URL" source and the design table's "bundled" source are dropped
  (user decision). `docs/design/workbench/30-platform.md` § 5 is updated to match.
- No UI and no session spawning. Unblocks `session-pool` #42 and `ui-settings-library` #64.
