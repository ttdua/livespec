## Why

Agent sessions need project-specific MCP servers (Sentry, a database, docs) without each user installing them into every agent runtime, and without livespec storing their secrets. The tools and MCP servers a runtime already brings must also be visible and deniable, because a forge-writing server would bypass "agents never push". `session-pool` (#42) and `ui-settings-library` (#64) are blocked on this library.

## What Changes

- New package `@livespec/mcp-library` with its own `mcplibrary` migration set:
  - app-level library of MCP servers: name, stdio command and arguments or HTTP URL, environment variable **names** (values never stored);
  - per-project opt-in, optionally limited to roles and phase kinds (opt-in by default off, unlike shared skills);
  - start check: start the server with resolved variables, list its tools, store outcome and tool list;
  - variable values resolved from the user's environment, then the OS keychain (`Bun.secrets`), at session start and at check time;
  - runtime tool inventory per agent (reported MCP servers and extension tools), with forge/git-named servers flagged;
  - deny list per project, or per project and role;
  - per-session plan: project MCP servers for ACP `session/new` and the tool allowlist with denied runtime tools removed;
  - list reads for the UI: library servers with a project's opt-ins, roles, phases and last check in one call; an agent's inventory with the project's denials and flags in one call.
- Composition root migrates the `mcplibrary` tables and binds the library service with the environment/keychain secret source built from the process input's environment.

**McpServerSpec in `@livespec/contracts`**
- From: `{ name, url, headers? }` (HTTP only).
- To: a union of an HTTP variant (unchanged fields plus `transport: "http"`) and a stdio variant (`transport: "stdio"`, `command`, `args`, `env`).
- Reason: stdio servers are in scope and `pi-acp` already accepts them.
- Impact: breaking for the type shape only; every current caller passes `[]`.

## Capabilities

### New Capabilities
- `mcp-library`: app-level MCP server library, per-project opt-in with role and phase limits, secret resolution, start check and tool listing, runtime tool inventory with forge/git flags, deny lists, per-session plan and list reads.

### Modified Capabilities
- `domain-contracts`: Agent session lifecycle — the MCP servers of a session request may be stdio or HTTP servers.
- `composition-root`: Composition root — migrates the `mcplibrary` tables and binds the MCP library service.

## Impact

- New: `packages/mcp-library` (domain, service, SQLite store, adapters for the environment/keychain secret source and the MCP check client, fakes, contract suites).
- Changed: `packages/contracts/src/ports/agent-session/port.ts` (`McpServerSpec`) and the in-memory fake's tests; `apps/web/src/lib/server/composition/` (`compose.ts`, `wire.ts`, `tokens.ts`) and their tests.
- Dependencies: `@modelcontextprotocol/sdk@1.32.2` in the new package (same exact version as `@livespec/mcp`); `kysely@0.29.9` as in other packages.
- Unblocks `session-pool` (#42) and `ui-settings-library` (#64).
