## Why

Worker sessions (Shaping agent, change main agent and subagents) may act on livespec only through tools whose set depends on their role and whose calls are checked against current state. There is no tool surface yet, and `mcp-tools-shaping` (#39), `mcp-tools-change` (#40) and `session-pool` (#42) all wait for it. This change adds the livespec MCP server and the one tool registry they register into. Each worker session stays bound to a single project, Shaping or change, role and task.

## What Changes

- New package `@livespec/mcp`, containing:
  - a transport-free **tool registry**. Modules register tools with a Valibot argument schema, the roles allowed, a state hook and a handler. Registration refuses answer, approval and outcome parameters, and also scope parameters such as project, Shaping, change or repository ids.
  - **session tokens**, each bound to one project, one Shaping or change, one role and one task, and revoked when the session ends.
  - **call dispatch** that validates the arguments and then the state hook, and audits every call.
  - an MCP adapter on streamable HTTP. Each session lists only its role's tools, exposed as `mcp__livespec__<name>`.
- Four **shared read tools** for every role, always scoped to the bound project: `get_status`, `read_item`, `search_project` and `read_forge`. `get_status` reads through a new narrow status port with an in-memory fake.
- **Call audit log** in the app database, without argument values.
- `/mcp` endpoint in the web app. The composition root binds the registry, the token service and the audit log, and migrates the audit table.

**Access to `/mcp`**
- From: every request except `GET /_livespec/health` needs the browser token cookie, otherwise 401.
- To: `/mcp` is exempt from the browser token and authenticates with `Authorization: Bearer <session token>`. The Host and Origin checks still apply.
- Reason: MCP clients are agent runtimes, not the browser; the session token is what binds them to a role and a project.
- Impact: non-breaking for the browser. Issue #90 later drops the browser token entirely, independently of this change.

## Capabilities

### New Capabilities
- `mcp-server`: livespec tool registry and its registration rules, session tokens and bindings, role-scoped listing and calls over MCP, argument and state validation, shared read tools, and the call audit log.

### Modified Capabilities
- `app-daemon`: the Access token requirement exempts `/mcp` from the browser token.
- `composition-root`: the Composition root requirement also migrates the `mcp` audit table and binds the tool registry, the session token service, the audit log and the status reader.

## Impact

- New: `packages/mcp` (`@livespec/mcp`), the `apps/web` route `/mcp` (`+server.ts`) and the `mcp` migration (table `mcp_tool_calls`).
- Modified:
  - `apps/web/src/lib/server/daemon/guard.ts`: `/mcp` bypasses the cookie check.
  - `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`.
  - The tests under `tests/web/daemon` and `tests/web/composition`.
- New dependencies, pinned exactly:
  - `@modelcontextprotocol/sdk` `1.32.2`, server and web-standard transport only.
  - `@valibot/to-json-schema` `1.8.1`.
  - `valibot` `1.6.0` in `@livespec/mcp`; the version is already used by `@livespec/config`.
- Consumers: `mcp-tools-shaping`, `mcp-tools-change`, `session-pool` and `orchestrator` use the registry API and the token service.
