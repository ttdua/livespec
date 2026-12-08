## Design Summary

**Intent.** livespec ships skills and delivers them to every agent runtime without
manual installation (issue #62, design 30-platform § 5). A user imports shared
skills once into an app-level library; every project gets them by default; every
agent session receives exactly the skills its role and phase need, through the
mechanism that agent understands, without touching the skills the user installed
for that agent.

**Settled by the issue (not reopened).**

- App-level library: import from a git repository and ref or a local folder;
  versions are immutable; "update from source" creates a new version.
  *(Scope narrowed with the user after the first gate: the issue also listed
  "a URL" and the design table "bundled"; both are dropped, see Key Decisions
  10.)*
- Shared skills are enabled in every project by default; a project can disable one
  or limit it to roles or phases.
- Per-session skill set = the pack's skills for the role and phase + the project's
  shared skills, materialised read-only under the app data dir, fixed when the
  session is created.
- Delivery per agent: `flag` (pi `--skill <path>`), `project-dir` (links in the
  session worktree, excluded from git), `inline` (skill text in the task).
- A name collision with the agent's own skills is warned about once per session;
  delivery is recorded per session.
- Acceptance: a pi session receives its skills through `--skill`; a running
  session keeps its skill versions after an update; a disabled skill is not
  delivered in that project.

**What already exists (merged) and is reused, not re-specified.**

- `model-pools`: each worker agent already carries `skillDelivery`
  (`flag` | `project-dir` | `inline`). This change reads it; it does not add a
  second place to configure the method.
- `domain-contracts`: `AgentSessionPort.create` already takes `skillPaths`; the
  `GitPort` clones and fetches with per-call credentials; `Logger`/`Tracer`,
  `Clock`, `IdGenerator` and their fakes.
- `pi-acp`: each `_meta.piAcp.skills` entry becomes one `--skill`, absolute paths
  only (requirement "Per-session tools and skills"). The `flag` method must
  therefore yield absolute paths.
- `repo-workspace`: "Skill link excludes" already adds patterns to the clone's
  shared `.git/info/exclude`. `project-dir` delivery calls it; it does not write
  the exclude file itself.
- `sqlite-store` (module migrations, transactions with events) and
  `composition-root` (one root binds every port from `AppConfig`; data dir comes
  from `AppConfig.storage`).

**Owned by other changes (consumed through ports and fakes).**

- `workflow-packs` (#61, not merged): owns which skills a pack version lists per
  role and phase and the files of those skills. skill-library consumes them
  through a narrow port with an in-memory fake; #61 provides the adapter later.
- `session-pool` (#42): owns spawning sessions. It asks skill-library to prepare
  a session's skills and passes the result to `AgentSessionPort` / the task
  prompt. skill-library does not spawn anything.
- `ui-settings-library` (#64): owns the screens. This change exposes the service
  operations the screens will call (import, update, list versions, per-project
  setting), no UI.

**Goals.** The three acceptance criteria; reproducible sessions (same set, same
bytes, for the life of a session); zero manual install steps for the user.

**Non-goals.** UI; spawning sessions; pack format and the bundled agent-skills
pack; MCP servers (`mcp-library`); deleting skills or versions from the library;
editing skill text inside livespec; a skill marketplace or search.

**Anti-goals.** Writing into the user's own agent skill folders
(`~/.pi/agent/skills`, `~/.claude/skills`, …); a delivered skill changing under a
running session; skill links showing up as changes in the user's repository; a
disabled skill leaking into a session through any delivery method.

## Alternatives Considered

### Alternative A: Dedicated skill-library module with a pack-skills port (chosen)
- **Approach**: A new `@livespec/skills` package owns the library (sources,
  immutable versions, skills, project settings), the per-session skill-set
  computation, materialisation, delivery planning per method and delivery
  records. Pack skills come in through a narrow port that `workflow-packs`
  implements later; an in-memory fake covers it now.
- **Pros**: Matches the change breakdown (one module, one owner); testable today
  without #61; session-pool gets one call to make; the UI change gets one service.
- **Cons**: One more package; a port whose real adapter lands in another change.
- **Why chosen**: It is the only option that lets this change ship and be tested
  before #61 and #42 merge, while keeping each concern with its owner.

### Alternative B: Split the work into workflow-packs and session-pool
- **Approach**: Pack skills stay entirely in workflow-packs; shared-skill import
  and delivery are folded into session-pool.
- **Pros**: No new package.
- **Cons**: The library (import, versions, project settings) has no home; delivery
  logic hides inside the session spawner; two changes would both own "which
  skills a session gets".
- **Why not chosen**: Contradicts the approved breakdown and spreads one rule
  ("a disabled skill is never delivered") across two modules.

### Alternative C: Deliver live library folders instead of materialised copies
- **Approach**: Point `--skill` and project-dir links at the library's current
  folder for each skill; no per-version copy.
- **Pros**: Less disk, no materialisation step.
- **Cons**: An update rewrites files under running sessions, breaking the
  acceptance criterion and the stable prompt prefix; files are writable by the
  agent.
- **Why not chosen**: Violates "a running session keeps its skill versions after
  an update" and the read-only rule.

## Agreed Approach

Alternative A. The issue settled scope and behaviour, and the design section
leaves one sensible structure: a single module that owns the library and the
per-session delivery, reading the agent's delivery method from model-pools,
reading pack skills through a port, and handing session-pool a prepared result
(paths for `flag`, linked folders for `project-dir`, prompt text for `inline`)
plus a delivery record. The user confirmed the issue's design is settled; the
calls below marked *(my call)* fill gaps the design left open and are open to
correction at the gate.

## Key Decisions

1. **Sessions pin versions, not names.** The set is resolved to exact skill
   versions when the session is prepared and never re-resolved; an update only
   affects sessions prepared after it. *(from the design)*
2. **One source can hold several skills.** Every folder with a `SKILL.md` in an
   imported source becomes one skill, named by its `SKILL.md` front matter.
   *(my call: real skill repositories ship many skills; one-skill-per-source
   would force one import per skill)*
3. **Unchanged update makes no version.** "Update from source" whose content (or
   commit) equals the latest version reports "already up to date" and creates
   nothing. *(my call: avoids version noise and needless new sessions diverging)*
4. **Role and phase limits use the core vocabulary.** A project limits a shared
   skill to session roles (`SESSION_ROLES`) and phase kinds (`PHASE_KINDS`), not to
   a pack's own phase ids, so a limit stays valid when the project switches pack.
   *(my call)*
5. **Disabled beats everything.** A skill the project disabled is left out of the
   set before any delivery method runs, so no method can deliver it. *(from the
   acceptance criteria)*
6. **Pack skill wins a name clash with a shared skill.** If a pack skill and a
   shared skill have the same name, the pack's skill is delivered and the shared
   one is skipped with a note in the delivery record. *(my call: the pack defines
   the method; two skills with one name would confuse the agent)*
7. **Collision with the agent's own skills is a warning, not a block.** The
   livespec skill is still delivered; the warning is recorded once per session.
   *(from the design)*
8. **`inline` sends the full text of every skill in the set** (pack skills for the
   role and phase plus shared skills), in a stable order. *(my call: the design
   says "required skills"; a project's enabled shared skills are required by
   definition, and the pack port only lists the skills that apply)*
9. **Errors are visible, not silent.** An import or update that fails (bad ref,
   unreachable repository, no `SKILL.md`, invalid front matter) leaves the library
   unchanged and returns a named error; a source with one invalid skill imports
   nothing. *(my call: all-or-nothing keeps versions coherent)*

10. **Two source kinds only: git repository and local folder.** A git
    repository with a ref covers GitHub, Gitea and the skill sites, which point
    at GitHub repositories; a local folder covers private repositories (a local
    clone), skills in progress and offline use. A URL source (tar archive or a
    single `SKILL.md`) is dropped: few users need it, and it carried most of the
    risk (archive bombs, path escapes, redirects). A bundled source is dropped:
    a default skill set is a git repository the user adds like any other.
    *(user decision, 2026-12-08; issue #62 and `30-platform.md` § 5 updated to
    match)*

## Open Questions

None. The issue lists none; the *(my call)* items above are proposals for the
gate, not open questions.
