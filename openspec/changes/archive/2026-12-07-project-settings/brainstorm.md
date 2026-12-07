## Design Summary

Issue ttdua/livespec#19 settles the scope and lists no open questions. This brainstorm confirms the design and records the calls the issue leaves to the builder.

**Intent.** Later changes need a Project to hang work on, and the settings that steer it: `change-lifecycle` (#21) reads the workflow pack and the gate settings, `ui-connections-projects` (#50) adds and lists projects, `mcp-library` (#63) attaches per-project options, and the session pool reads mode and the frontier switch whenever it creates a session. This change delivers the Project aggregate, project settings and app settings as domain code with SQLite persistence, wired into the composition root. It adds no screens and no clone.

**What gets built (settled by the issue):**

- **Project**: repository (owner, name, forge), connection reference, orchestrator model reference, integration branch, clone path.
- **Project settings** with defaults from the workflow settings table (01-workflow.md §13): mode `standard`, frontier switch off, `planGate` `always`, `dependencyBlock` `start`, `specConcurrency` `lock`, and a workflow pack reference.
- **App settings**: projects root `$HOME/ls_projects`, session limits.
- **Settings history**; a change of mode applies to sessions created afterwards, and the change is announced by an event.

**Acceptance criteria (settled):** defaults match the settings table; invalid values are refused with field paths; changing the mode emits an event and does not touch running sessions.

**Living specs involved:**

- `domain-contracts` › *Domain event catalog*: the catalog is closed (19 types) and says "a change that needs another event MUST add it to this catalog and this requirement". This change **alters that requirement** by adding one event (below). `project.added` already exists and is reused when a project is added.
- `domain-contracts` › *Shared value types*: `PROJECT_MODES` (`budget`, `standard`, `premium`) already exists and is reused; *Shared records*: `RepoRef` (`host`, `owner`, `name`) and `ModelRef` are reused.
- `sqlite-store` › *Module migrations*, *Migration names*, *Transaction helper with event collection*: the module adds its own migration set and writes through `transact`, so events are exposed only after commit.
- `composition-root` › *Composition root*: the app container also runs this module's migrations and binds its service. The requirement text lists what is bound, so it is **extended** (MODIFIED), not re-decided.
- `app-config` › *Only the config package reads the process environment* and D29: the home directory used for the default projects root is not read from the environment by the domain code; the composition root supplies it.

**Goals:** a complete, validated Project and settings model that later changes build on without reshaping it.
**Non-goals:** cloning, worktrees and the `pushurl` guard (`repo-workspace`); forge connections and token handling (`forge`); pools, deciders, the difficulty → model mapping and the tier mix behind each mode (`decider`, `session-pool`); workflow pack contents (`workflow-packs`); any UI (`ui-connections-projects`, `ui-settings-library`); `config.toml` settings (`app-config`).
**Anti-goals:** settings that silently fall back on invalid input; a settings change that reaches into running sessions; domain code reading the environment or the DI container.

## Alternatives Considered

### Alternative A: Settings as columns of the project row, history as a JSON-snapshot table
- **Approach**: the project row holds the current settings; every accepted update appends a version row with the full settings snapshot and the changed field names.
- **Pros**: current settings are one read; history is complete and simple to show; validation works on one typed value.
- **Cons**: a snapshot repeats unchanged values (small: a handful of fields).
- **Why not chosen**: chosen (see Agreed Approach).

### Alternative B: Event-sourced settings
- **Approach**: settings are only a stream of change events; the current value is a fold.
- **Pros**: history for free.
- **Cons**: every read folds; the event catalog would need one event per field; nothing else in the store is event-sourced.
- **Why not chosen**: heavy for a few fields, and inconsistent with the store's design.

### Alternative C: Settings in `config.toml`
- **Approach**: keep app and project settings in the bootstrap config file.
- **Pros**: one place for all settings.
- **Cons**: D29 states `config.toml` holds bootstrap config read once at start; domain settings live in SQLite and changes apply without a restart.
- **Why not chosen**: contradicts D29.

## Agreed Approach

Alternative A, in a new package for this change's module slice, with the event and the composition-root wiring below. The domain model, validation and history rules are plain functions over values; persistence goes through repository ports with SQLite adapters and in-memory fakes; the composition root binds the SQLite adapters.

## Key Decisions

Settled by the issue (not reopened): the scope, defaults and acceptance criteria above.

Builder calls, confirmed at this gate:

1. **One generic event `project.settings-changed`** (payload: the new settings version and the names of the changed settings) added to the domain event catalog, emitted for every accepted project settings update, including mode changes. One event serves every reader (session pool, UI refresh) and avoids one event per field. Updates that change nothing are accepted, store no version and emit no event.
2. **Mode is read at session creation, never pushed.** Updating the settings only writes rows and records the event; nothing touches sessions, so a running session keeps the mode it was created with.
3. **Validation refuses the whole update** with every problem listed as a field path and a message (for example `settings.planGate`), returning a domain error instead of throwing; nothing is stored on refusal.
4. **History** for both project settings and app settings: each accepted update stores a new numbered version with its time, the full snapshot and the changed names; versions are listed newest first.
5. **App settings defaults**: projects root `<home>/ls_projects`, total sessions 8, concurrent shaping sessions 2 (20-agents.md › Concurrency). The home directory is supplied by the composition root. Changing the projects root affects projects added afterwards; existing clone paths do not move.
6. **Project identity**: one project per repository (forge host, owner, name); adding the same repository twice is refused. The clone path is `<projects root>/<owner>/<repo>` from the app settings at the time of adding, then stored. The integration branch is given when the project is added (the repository's default branch, read by the caller). Adding a project emits the existing `project.added` event and creates its settings at the defaults with version 1.
7. **References are opaque** where another change owns the target: the connection reference and the workflow pack reference are validated identifiers (default pack `agent-skills`), the orchestrator model is a `ModelRef`. This change does not check that they exist.
8. **Forge kind** of the repository is `github` or `gitea` (the two forges D12 names), next to the `RepoRef` host.

## Open Questions

None. The issue lists none, and the calls above are confirmed or corrected at this gate.
