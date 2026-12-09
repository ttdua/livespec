## Design Summary

**Intent.** Agent sessions need access to external systems a project cares about (Sentry, a database, a docs server) through MCP, without every user hand-installing those servers into every agent runtime, and without livespec ever holding their secrets. At the same time, the tools and MCP servers an agent runtime already brings (the user's `~/.pi/agent/mcp.json`, pi extensions) must stay visible and deniable, because a forge-writing MCP server would bypass "agents never push" (`30-platform.md` §2b).

**What this change delivers** (scope settled in issue #63):

- An **app-level library of MCP servers**: name, transport (stdio command with arguments, or URL), and the **names** of the environment variables the server needs. Values are read from the user's environment or the OS keychain only when a session (or a check) starts, and never reach the database.
- **Per-project opt-in**: a library server reaches no project until the project opts in; an opt-in can be limited to roles and phase kinds. This is the opposite default of shared skills (`skill-library` › Project skill settings: enabled by default), because MCP servers reach external systems.
- A **start check**: start the server with its resolved variables, list its tools, store the outcome and the tool list (names and descriptions, never variable values).
- A **runtime tool inventory per agent**: the MCP servers and extension tools an agent runtime reports, kept per agent, with servers whose name suggests a forge or git (`github`, `gitlab`, `gitea`, `forgejo`, `bitbucket`, `git`) flagged for review.
- A **deny list** per project, or per project and role, over that inventory.
- A **per-session plan** for `session-pool` (#42): the project MCP servers to pass in ACP `session/new` → `mcpServers` with their variables resolved, and the tool allowlist with denied runtime tools removed plus the names to exclude.
- **List reads for the UI** (`30-platform.md` §1b): one call returns every library server with the project's opt-in, roles, phases and last check; one call returns an agent's inventory with the project's denials and flags.

**Acceptance criteria** (from the issue): a secret value never reaches the database; a server not opted in is not passed to the session; a denied runtime tool is excluded from the allowlist.

**Goals.** Library CRUD, opt-in with limits, start check with tool listing, runtime inventory with forge/git flags, deny list, session plan, list reads, persistence, fakes and contract tests, composition-root wiring.

**Non-goals.** Settings UI and remote functions (`ui-settings-library` #64); creating sessions and calling `AgentSessionPort` (`session-pool` #42); discovering a runtime's own tools from the agent process (this change stores what is reported to it; the reporter arrives with the session pool or agent check); editing keychain entries from livespec.

**Anti-goals.** Any secret value in SQLite, logs, spans or error messages; a library server silently reaching a project that did not opt in; a denied tool still reachable through the allowlist.

**Existing requirements involved.**

- `domain-contracts` › Agent session lifecycle: `CreateSessionRequest.mcpServers` uses `McpServerSpec`, which today carries only `name`, `url` and `headers` (HTTP). Stdio servers are in scope, so **this change alters that specified contract**: `McpServerSpec` gains a stdio variant (command, arguments, environment). The only current callers pass `[]`.
- `pi-acp` › MCP servers from the client: already accepts stdio and HTTP servers and rejects SSE; the library therefore offers stdio and HTTP only.
- `pi-acp` › Per-session tools and skills: `_meta.piAcp.tools` / `excludeTools` with `mcp__<server>__*` patterns, which is how a denied runtime server or tool reaches pi.
- `skill-library` › Project skill settings / Skill set exclusions: the role and phase-kind limit semantics are reused (a phase limit excludes a session with no phase kind).
- `project-settings` › Project: opt-ins and denials are keyed by an existing project.
- `composition-root` › Composition root and `app-config`: environment values reach the library through the composition root, never through `process.env` read inside the package.

## Alternatives Considered

### Alternative A: Extend `@livespec/projects` with MCP settings
- **Approach**: Store the library and opt-ins as more fields of app settings and project settings (JSON in the settings rows).
- **Pros**: No new package; reuses settings versioning and history.
- **Cons**: Settings are validated as whole documents with version conflicts; check results and runtime inventories are machine-written and would bump settings versions and history on every check; the UI list read would parse JSON per project.
- **Why not chosen**: Mixes user-edited settings with machine-reported state and breaks the "one query per table" list read.

### Alternative B: Put it in `@livespec/mcp` (the livespec MCP server package)
- **Approach**: Add the library next to the tool registry.
- **Pros**: Everything "MCP" in one place.
- **Cons**: `@livespec/mcp` is the server livespec *exposes*; this library is about servers livespec *passes on*. Its root entry must stay free of storage and of the MCP SDK, while the check needs the SDK client.
- **Why not chosen**: Different responsibility and dependency rules.

### Alternative C: New package `@livespec/mcp-library` (chosen)
- **Approach**: A package shaped like `@livespec/skills`: pure domain, service, SQLite store with its own migration set, adapters (secret sources, MCP check client), fakes and contract suites.
- **Pros**: Follows an established pattern; clear ownership; independent migrations; easy to fake for `session-pool` and the UI.
- **Cons**: One more package and migration set.

## Agreed Approach

Alternative C, a new `@livespec/mcp-library` package mirroring `@livespec/skills`, plus a `domain-contracts` delta adding the stdio variant of `McpServerSpec`. It owns its tables, exposes the session plan and the list reads `session-pool` and `ui-settings-library` build on, and is wired in the composition root.

## Key Decisions

- **Opt-in, not opt-out**, per project; role and phase-kind limits behave as for shared skills.
- **Variable names only are stored.** Values are resolved at session start and at check time: the user's environment first, then the OS keychain (`Bun.secrets`); a missing variable fails the plan or the check and names the variable, never a value.
- **Transports**: stdio and HTTP only, matching `pi-acp`.
- **Runtime inventory is reported, not discovered here**: the library records what a reporter gives it per agent and keeps the latest report; discovery belongs to the session pool or the agent check.
- **Runtime tools are allowed by default**; a deny entry per project or per project and role removes the tool (or all tools of a denied runtime server) from the session's allowlist and lists it for exclusion.
- **Forge/git flag** by name tokens; a flag is advice for review, not an automatic denial.
- **Contract change** to `McpServerSpec` in `@livespec/contracts` (public API of that package): additive stdio variant; existing callers pass empty lists.

## Open Questions

None. The issue lists no open questions; the decisions above that the issue did not spell out (lookup order environment then keychain, inventory recorded rather than discovered, flag as advice only, the additive `McpServerSpec` change) are proposals for approval at this gate.
