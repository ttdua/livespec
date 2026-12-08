## 1. MCP package and tool registry

Blocked by: none

- [x] 1.1 Scaffold `packages/mcp` from `packages/sample` as `@livespec/mcp` (entries `.`, `./server`, `./testing`). Declare every dependency here: `@livespec/contracts`, `@livespec/references` and `@livespec/store` (`workspace:*`), plus `valibot` `1.6.0`, `@valibot/to-json-schema` `1.8.1`, `kysely` `0.29.9` and `@modelcontextprotocol/sdk` `1.32.2`, all exact. Later groups then never edit `package.json` or `bun.lock`. Add a repo guard test `tests/repo/mcp-guard.test.ts`: the root entry imports nothing from `kysely`, `bun:sqlite`, `@livespec/store` or `@modelcontextprotocol/sdk`. Add an entries test.
- [x] 1.2 `defineTool` and the tool types (`src/domain/tool.ts`): name, description, roles, Valibot object `args`, optional `check`, `run`, `ToolContext` with the binding.
- [x] 1.3 Forbidden-parameter check (`src/domain/parameter-rules.ts`): split keys into words; walk the JSON Schema recursively through properties, items, unions and additional properties; apply the decision words and the scope keys. Cover every "No decision parameters" and "No scope parameters" scenario.
- [x] 1.4 `createToolRegistry()` (`src/services/registry.ts`):
  - `register` throws `ToolRegistrationError` for the name pattern, duplicates, empty or unknown roles, non-object schemas, and forbidden parameters.
  - `list(role)` returns the tools sorted by name.
  - Tests cover the "Tool registration", "Registration checks" and "Role-scoped tool listing" scenarios.

## 2. Session tokens and call dispatch

Blocked by: 1

- [x] 2.1 `SessionBinding` and its validation (`src/domain/binding.ts`): the orchestrator role and an invalid task id are refused with `invalid-binding`.
- [x] 2.2 `createSessionTokens()` (`src/services/session-tokens.ts`):
  - a 32-byte base64url token, kept as its SHA-256 digest in a `Map`
  - `issue`, `resolve` and `revoke`; a re-issue replaces the session's previous token
  - tests for the "Session bindings" and "Session tokens" scenarios, including a token from a previous run
- [x] 2.3 `AuditLog` port, and in `./testing`: `RecordingAuditLog`, `recordingTracer` and `recordingLogger` (`src/testing/recording.ts`).
- [x] 2.4 `createToolCalls({ registry, audit, logger, tracer, clock })` (`src/services/tool-calls.ts`), using the pure pipeline `execute` (`src/services/execute.ts`):
  - missing arguments are treated as `{}`
  - results in order: `unavailable` → `invalid` → `refused` → `ok`/`failed`, and `error` when something throws (generic message, `error` log)
  - an `mcp.tool_call` span and a `debug` log entry per call
  - the audit record is written after each call, and an audit failure is only logged
  - tests for every "Call dispatch order", "Call results", "Tool call audit" and "Tool call tracing" scenario

## 3. Shared read tools

Blocked by: 2

- [ ] 3.1 The `StatusReader` port with its `SubjectStatus` type, the `ProjectForge` port (`forProject(projectId)` returns `{ forge, repo }` or an error), and `./testing` fakes: `InMemoryStatusReader` and `fakeProjectForge` over `InMemoryForge`.
- [ ] 3.2 `createSharedReadTools({ status, references, projectForge })` (`src/tools/shared-read.ts`):
  - `get_status`, `read_item`, `search_project` and `read_forge`, all with strict schemas and the project taken from the binding
  - tests through the dispatcher with fakes and a real `ReferenceSearch` on a test store with `referencesMigrations`
  - every "Shared read tools", "Status tool", "Item reading tool", "Project search tool" and "Forge reading tool" scenario is covered

## 4. Audit storage and MCP HTTP handler

Blocked by: 2

- [ ] 4.1 `mcpMigrations` (module `mcp`, migration `202612100000_mcp_create_tables`): table `mcp_tool_calls` with an index on `(session_id, called_at)`. Add `McpTables` and `createSqliteAuditLog(db)` in `./server`, with a test for the "SQLite audit log" scenario.
- [ ] 4.2 `createMcpHandler({ tokens, registry, calls, logger })` (`src/server/mcp-handler.ts`), split into `parseBearer`, `toCallToolResult` and `buildServer`:
  - a non-POST request gets 405 with `Allow: POST`
  - a missing or invalid bearer gets 401 with `WWW-Authenticate: Bearer`, without logging the token
  - each request gets a new SDK `Server` and a stateless JSON transport
  - the `tools/list` and `tools/call` mappings
- [ ] 4.3 Handler tests run a real SDK `Client` over an in-process fetch transport. Cover the "MCP endpoint authentication", "MCP endpoint" and "MCP call results" scenarios. The call mapping uses a local test tool, so this group does not depend on group 3.

## 5. Web wiring and daemon guard

Blocked by: 3, 4

- [ ] 5.1 Guard (`apps/web/src/lib/server/daemon/guard.ts`):
  - after the Host/Origin checks, exact path `/mcp` bypasses the cookie check
  - `tests/web/daemon/guard.test.ts` covers the two new Access token scenarios, and a test checks that `/mcp/x` still needs the cookie
- [ ] 5.2 Composition (MCP bindings in `bindMcp` in `wire-mcp.ts`, called from `wireApp`): add `McpTables` to `AppDatabase`, and add the tokens `ToolRegistryToken`, `SessionTokensToken`, `ToolCallsToken` and `McpHandlerToken`.
  - `wireApp` registers the shared read tools and binds the services. `AppAdapters` gains `statusReader?` and `projectForge?`, which default to adapters answering `unavailable`.
  - `composeApp` adds `mcpMigrations`.
- [ ] 5.3 Route `apps/web/src/routes/mcp/+server.ts`: `POST`, `GET` and `DELETE` delegate to `McpHandlerToken` from `event.locals.scope`. A route test calls `tools/list` and `search_project` with an issued token.
- [ ] 5.4 Update `tests/web/composition/wire.test.ts` and `compose.test.ts`:
  - the `mcp` migration is applied and the new tokens resolve
  - the shared tools are listed for `verifier`
  - unwired `get_status` and `read_forge` answer `unavailable`, with an audit row
- [ ] 5.5 Extend `tests/web/executable.test.ts`, which runs the compiled daemon through `guard()`:
  - an unauthenticated `POST /mcp` → 401 with `WWW-Authenticate: Bearer`, which proves the cookie gate was bypassed
  - a foreign `Origin` → 403

  Then run `bun run check`.
