## Design Summary

**Intent.** Worker sessions (Shaping agent, change main agent, scout, implementer, reviewer, verifier) reach livespec only through tools. This change delivers the livespec MCP server and the one tool registry behind it, so later changes (`mcp-tools-shaping` #39, `mcp-tools-change` #40, `session-pool` #42, `orchestrator`) only register tools and issue session tokens. Source: issue #38 and `30-platform.md` › 2 and › Shared read tools.

**What it does.**

- One MCP endpoint served by the app on loopback, over streamable HTTP. A worker sees the tools as `mcp__livespec__<name>`.
- Every MCP request carries a **session token**. The token binds the session to one project, one Shaping or change, one role and one task. A session only lists and calls the tools of its role.
- **Scope comes from the token, never from arguments.** A session cannot name another project, Shaping or change, so it cannot reach them.
- One **tool registry** in the application. Modules register a tool with a name, a description, a Valibot argument schema, the roles allowed, a state hook and a handler. The orchestrator will use the same registry in-process; worker sessions use it over MCP.
- Every call is validated against the argument schema, then against current state through the tool's state hook. A refusal tells the agent why, so it can correct itself.
- Registration refuses two kinds of tool. Both rules are checked at registration and are not left to review:
  - A tool with an answer, approval or outcome parameter. Only the user answers or approves (issue #38).
  - A tool with a scope parameter (project, Shaping, change or repository identifiers). This is how "bound to one project" is enforced.
- Four shared read tools for every role: `get_status`, `read_item`, `search_project` and `read_forge`. They work on the bound project only, and a reference into another project reads as missing.
- Every call, refused or not, is written to an audit log.

**Goals.** Each acceptance criterion of #38 holds:

- A token for one role cannot call another role's tool.
- A tool with an answer-like parameter cannot be registered.
- The read tools work against the fakes.

On top of these, a token for one project cannot read another project.

**Non-goals.**

- Role tools other than the four read tools; they come in #39 and #40.
- Spawning sessions and handing them tokens; that is `session-pool` (#42).
- The in-process orchestrator binding; that is `orchestrator`.
- Project MCP servers, which belong to `mcp-library`.

**Anti-goals.**

- Any tool that lets an agent answer for the user or pick a project.
- Coupling the MCP endpoint to the browser's cookie.
- An agent ever holding a forge token (D8).

**Existing requirements involved.**

- `app-daemon` › Access token: today every request except the health route needs the browser cookie, which would refuse every MCP client. **This change alters it.** `/mcp` is exempt from the browser token and authenticates by session token instead. Issue #90 (`daemon-open-access`) later drops the browser token entirely; that change is independent of this one.
- `app-daemon` › Host and Origin checks: kept unchanged for `/mcp`.
- `composition-root` › Composition root and › Request scope per HTTP request: the server and registry are bound in the composition root, and each MCP request runs in its own request scope.
- `domain-contracts` › ForgePort issues, ForgePort pull requests, Logger and Tracer ports and the in-memory fakes: `read_forge` and the audit use them.
- `references-search` › Fuzzy search and › Reference resolution: `search_project` and `read_item` use the `ReferenceSearch` service with a project id.
- `domain-contracts` has no port for the derived status of a Shaping or change. `change-lifecycle` and `shaping` own that status and are not merged yet, so this change declares a narrow status reader port with a fake.

## Alternatives Considered

### Alternative A: SDK `McpServer` high-level API
- **Approach**: register each tool with `McpServer.registerTool`, letting the SDK validate arguments.
- **Pros**: least code; the SDK builds `tools/list` and validation.
- **Cons**: the SDK validates with zod, so Valibot schemas would be validated twice or translated, contrary to "one Valibot schema per tool argument". Per-role filtering and the registry rules would live beside the SDK instead of in livespec's own registry. The orchestrator could not reuse it in-process.
- **Why not chosen**: the registry must be livespec's own, transport-free, and reusable in-process.

### Alternative B: Stateful MCP sessions (SDK session ids, long-lived transport per session)
- **Approach**: keep one transport per worker session keyed by `Mcp-Session-Id`, with server-to-client notifications.
- **Pros**: could push `tools/list_changed` notifications.
- **Cons**: holds state per session in memory, plus a second session identity beside the livespec token. Nothing in the design needs server-to-client messages: tool sets are fixed by role.
- **Why not chosen**: more state for no required behavior.

### Alternative C: Scope as tool arguments, checked against the token
- **Approach**: tools take `projectId` or `changeId`, and the server compares them with the binding.
- **Pros**: tools read naturally outside a session.
- **Cons**: one forgotten check leaks another project, and agents waste turns on ids they already have.
- **Why not chosen**: taking scope from the token removes that class of mistake at registration.

## Agreed Approach

livespec's own transport-free tool registry, served over MCP by a thin stateless adapter: a fresh SDK low-level server and web-standard streamable HTTP transport per request, at the app's `/mcp` endpoint. The session token resolves to a binding; the binding decides the tool list, and every handler receives it. Scope is never an argument. This is the approach the design already describes (`30-platform.md` › 2). Alternatives A–C each trade a design rule (Valibot schemas, one registry, one-project binding) for convenience.

## Key Decisions

- `/mcp` does not use the browser cookie. It authenticates with `Authorization: Bearer <session token>` and keeps the Host and Origin checks. A request with a missing, unknown or revoked token is refused before any tool runs.
- Session tokens are random, issued per session by the registry's token service, and revoked when the session ends. They do not survive a restart: `session-pool` issues new ones on resume.
- Scope (project, Shaping or change, task) and role come only from the token binding. Registration refuses scope parameters as well as answer, approval and outcome parameters.
- An unknown tool, or a tool outside the session's role, is refused with the same "not available" answer, so a session learns nothing about other roles' tools.
- Validation failures and state refusals come back as tool errors with a message the agent can act on. They are not transport errors.
- `read_forge` v1 reads issues with comments, pull requests and their checks. CI log text needs a port extension, which is left to a later change. The repository is the bound project's.
- `get_status` reads through a new narrow status port with an in-memory fake. `change-lifecycle` and `shaping` implement it later.
- The audit log records each call, with session, role, tool, outcome (ok, invalid, refused, error) and duration, in the app database. It records no argument values, so prompt or file contents are never stored there. Each call also gets a tracer span and a log line.
- Issue #90 (`daemon-open-access`) handles the browser side separately: no browser token, Host and Origin checks only, fixed port, `localhost` accepted. This change does not depend on it.

## Open Questions

- **For `session-pool` (#42):** the MCP binding keeps a session inside one project for livespec tools, but an agent's own `bash` and `read` can still reach files outside its worktree. Confining those (cwd, permission policy, pi `--tools`) is `session-pool`'s job. To be noted on #42.
- **For a later forge change:** CI run logs for `read_forge` need a `ForgePort` extension.
- **Ordering with #90:** if #90 merges first, the `/mcp` exemption in the `app-daemon` token requirement becomes moot, and that change removes it with the rest of the token requirement.
